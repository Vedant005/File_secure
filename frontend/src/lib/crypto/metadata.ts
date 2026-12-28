import { stripImageExif } from "./exif";

export interface MetadataField {
  key: string;
  value: string;
}

export interface InspectResult {
  kind: "image" | "pdf" | "office" | "unsupported";
  fields: MetadataField[];
  cleanNote: string;
}

export interface ScrubResult {
  cleanBytes: Uint8Array;
  cleanFilename: string;
  mime: string;
  beforeFields: MetadataField[];
  afterFields: MetadataField[];
}

function detectFileKind(name: string, mime: string): InspectResult["kind"] {
  const lower = name.toLowerCase();
  if (
    mime === "image/jpeg" ||
    mime === "image/png" ||
    mime === "image/webp" ||
    /\.(jpe?g|png|webp)$/.test(lower)
  ) {
    return "image";
  }
  if (mime === "application/pdf" || lower.endsWith(".pdf")) {
    return "pdf";
  }
  if (/\.(docx|xlsx|pptx)$/.test(lower)) {
    return "office";
  }
  return "unsupported";
}

function scanJpegSegments(bytes: Uint8Array): MetadataField[] {
  const fields: MetadataField[] = [];
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return fields;

  let offset = 2;
  let exifFound = false;
  let xmpFound = false;
  let iptcFound = false;
  let commentFound = false;

  while (offset + 4 < bytes.length) {
    if (bytes[offset] !== 0xff) break;
    const marker = bytes[offset + 1];
    if (marker === 0xda || marker === 0xd9) break; // SOS / EOI
    const segLen = (bytes[offset + 2] << 8) | bytes[offset + 3];
    if (segLen < 2 || offset + 2 + segLen > bytes.length) break;

    const segStart = offset + 4;
    const segHeader = new TextDecoder("ascii", { fatal: false }).decode(
      bytes.subarray(segStart, Math.min(segStart + 29, offset + 2 + segLen))
    );

    if (marker === 0xe1 && segHeader.startsWith("Exif")) exifFound = true;
    if (marker === 0xe1 && segHeader.includes("ns.adobe.com/xap")) xmpFound = true;
    if (marker === 0xed) iptcFound = true;
    if (marker === 0xfe) commentFound = true;

    offset += 2 + segLen;
  }

  if (exifFound) fields.push({ key: "EXIF / GPS Segment (APP1)", value: "Present" });
  if (xmpFound) fields.push({ key: "XMP Metadata (APP1)", value: "Present" });
  if (iptcFound) fields.push({ key: "IPTC / Photoshop Data (APP13)", value: "Present" });
  if (commentFound) fields.push({ key: "JPEG Comment (COM)", value: "Present" });
  return fields;
}

function scanPngChunks(bytes: Uint8Array): MetadataField[] {
  const fields: MetadataField[] = [];
  if (bytes.length < 8) return fields;
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!sig.every((b, i) => bytes[i] === b)) return fields;

  let offset = 8;
  const dec = new TextDecoder("ascii");
  const foundTypes = new Set<string>();
  while (offset + 8 <= bytes.length) {
    const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 4);
    const len = view.getUint32(0, false);
    const type = dec.decode(bytes.subarray(offset + 4, offset + 8));
    if (["tEXt", "iTXt", "zTXt", "eXIf", "tIME"].includes(type)) {
      foundTypes.add(type);
    }
    offset += 12 + len;
    if (type === "IEND") break;
  }
  for (const t of foundTypes) {
    fields.push({ key: `PNG ${t} chunk`, value: "Present" });
  }
  return fields;
}

const OFFICE_CORE_TAGS = [
  "dc:title",
  "dc:subject",
  "dc:creator",
  "dc:description",
  "cp:keywords",
  "cp:lastModifiedBy",
  "cp:category",
  "dcterms:created",
  "dcterms:modified",
];

const OFFICE_APP_TAGS = ["Company", "Manager", "Application", "AppVersion"];

function extractXmlTags(xml: string, tags: string[]): MetadataField[] {
  const fields: MetadataField[] = [];
  for (const tag of tags) {
    const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)</${escaped}>`, "i");
    const match = xml.match(re);
    const val = match?.[1]?.trim();
    if (val) fields.push({ key: tag, value: val });
  }
  return fields;
}

function scrubXmlTags(xml: string, tags: string[]): string {
  let out = xml;
  for (const tag of tags) {
    const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(<${escaped}(?:\\s[^>]*)?>)[\\s\\S]*?(</${escaped}>)`, "gi");
    out = out.replace(re, "$1$2");
  }
  return out;
}

async function inspectPdfBytes(bytes: Uint8Array): Promise<MetadataField[]> {
  const { PDFDocument, PDFName } = await import("pdf-lib");
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const fields: MetadataField[] = [];
  const push = (key: string, val: string | Date | undefined) => {
    if (!val) return;
    const str = val instanceof Date ? val.toISOString() : val.trim();
    if (str) fields.push({ key, value: str });
  };
  push("Title", doc.getTitle());
  push("Author", doc.getAuthor());
  push("Subject", doc.getSubject());
  push("Keywords", doc.getKeywords());
  push("Creator", doc.getCreator());
  push("Producer", doc.getProducer());
  push("CreationDate", doc.getCreationDate());
  push("ModDate", doc.getModificationDate());
  if (doc.catalog.has(PDFName.of("Metadata"))) {
    fields.push({ key: "XMP Metadata Stream", value: "Present" });
  }
  return fields;
}

async function scrubPdfBytes(bytes: Uint8Array): Promise<Uint8Array> {
  const { PDFDocument, PDFName } = await import("pdf-lib");
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  doc.setTitle("");
  doc.setAuthor("");
  doc.setSubject("");
  doc.setKeywords([]);
  doc.setCreator("");
  doc.setProducer("");
  // Remove XMP Metadata stream if present
  doc.catalog.delete(PDFName.of("Metadata"));
  // Also clear raw Info dictionary date keys
  const infoRef = doc.context.trailerInfo.Info;
  if (infoRef) {
    const infoDict = doc.context.lookup(infoRef);
    if (infoDict && typeof (infoDict as unknown as { delete?: (k: unknown) => void }).delete === "function") {
      const dict = infoDict as unknown as { delete: (k: unknown) => void };
      dict.delete(PDFName.of("CreationDate"));
      dict.delete(PDFName.of("ModDate"));
      dict.delete(PDFName.of("Author"));
      dict.delete(PDFName.of("Creator"));
      dict.delete(PDFName.of("Producer"));
      dict.delete(PDFName.of("Title"));
      dict.delete(PDFName.of("Subject"));
      dict.delete(PDFName.of("Keywords"));
    }
  }
  return doc.save({ updateFieldAppearances: false });
}

async function inspectOfficeBytes(bytes: Uint8Array): Promise<MetadataField[]> {
  const { default: JSZip } = await import("jszip");
  const zip = await JSZip.loadAsync(bytes);
  const fields: MetadataField[] = [];
  const coreXml = await zip.file("docProps/core.xml")?.async("string");
  if (coreXml) fields.push(...extractXmlTags(coreXml, OFFICE_CORE_TAGS));
  const appXml = await zip.file("docProps/app.xml")?.async("string");
  if (appXml) fields.push(...extractXmlTags(appXml, OFFICE_APP_TAGS));
  return fields;
}

async function scrubOfficeBytes(bytes: Uint8Array): Promise<Uint8Array> {
  const { default: JSZip } = await import("jszip");
  const zip = await JSZip.loadAsync(bytes);
  const coreFile = zip.file("docProps/core.xml");
  if (coreFile) {
    const xml = await coreFile.async("string");
    zip.file("docProps/core.xml", scrubXmlTags(xml, OFFICE_CORE_TAGS));
  }
  const appFile = zip.file("docProps/app.xml");
  if (appFile) {
    const xml = await appFile.async("string");
    zip.file("docProps/app.xml", scrubXmlTags(xml, OFFICE_APP_TAGS));
  }
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

export async function inspectMetadataBytes(
  bytes: Uint8Array,
  filename: string,
  mime: string
): Promise<InspectResult> {
  const kind = detectFileKind(filename, mime);
  if (kind === "image") {
    const fields =
      mime === "image/png" || filename.toLowerCase().endsWith(".png")
        ? scanPngChunks(bytes)
        : scanJpegSegments(bytes);
    return {
      kind,
      fields,
      cleanNote: "Canvas re-encode strips all EXIF, GPS, XMP, IPTC, and text chunks.",
    };
  }
  if (kind === "pdf") {
    const fields = await inspectPdfBytes(bytes);
    return {
      kind,
      fields,
      cleanNote: "Clears PDF Info dictionary entries and removes the XMP Metadata stream.",
    };
  }
  if (kind === "office") {
    const fields = await inspectOfficeBytes(bytes);
    return {
      kind,
      fields,
      cleanNote: "Blanks author, company, timestamps, and app metadata in docProps XML.",
    };
  }
  return {
    kind: "unsupported",
    fields: [],
    cleanNote: "Supported formats: JPEG, PNG, WebP, PDF, DOCX, XLSX, PPTX.",
  };
}

export async function scrubMetadataBytes(
  bytes: Uint8Array,
  filename: string,
  mime: string,
  fileObj?: File
): Promise<ScrubResult> {
  const kind = detectFileKind(filename, mime);
  const before = await inspectMetadataBytes(bytes, filename, mime);

  if (kind === "image") {
    const sourceFile =
      fileObj ??
      new File(
        [(() => { const c = new Uint8Array(bytes.byteLength); c.set(bytes); return c; })()],
        filename,
        { type: mime }
      );
    const cleanBytes = await stripImageExif(sourceFile);
    const after = await inspectMetadataBytes(cleanBytes, filename, mime);
    return {
      cleanBytes,
      cleanFilename: `clean-${filename}`,
      mime: mime || "image/png",
      beforeFields: before.fields,
      afterFields: after.fields,
    };
  }

  if (kind === "pdf") {
    const cleanBytes = await scrubPdfBytes(bytes);
    const after = await inspectMetadataBytes(cleanBytes, filename, mime);
    return {
      cleanBytes,
      cleanFilename: `clean-${filename}`,
      mime: "application/pdf",
      beforeFields: before.fields,
      afterFields: after.fields,
    };
  }

  if (kind === "office") {
    const cleanBytes = await scrubOfficeBytes(bytes);
    const after = await inspectMetadataBytes(cleanBytes, filename, mime);
    return {
      cleanBytes,
      cleanFilename: `clean-${filename}`,
      mime: mime || "application/octet-stream",
      beforeFields: before.fields,
      afterFields: after.fields,
    };
  }

  throw new Error("Unsupported file format for metadata scrubbing.");
}
