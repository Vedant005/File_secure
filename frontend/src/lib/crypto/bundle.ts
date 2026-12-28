export interface BundleEntry {
  name: string;
  size: number;
}

export interface FileWithPath {
  file: File;
  relativePath: string;
}

export async function packFilesToZip(
  items: FileWithPath[],
  onProgress?: (percent: number) => void
): Promise<{ bytes: Uint8Array; files: BundleEntry[] }> {
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  const files: BundleEntry[] = [];

  for (const item of items) {
    const buf = await item.file.arrayBuffer();
    const safePath = item.relativePath.replace(/^\/+/, "") || item.file.name;
    zip.file(safePath, buf);
    files.push({ name: safePath, size: item.file.size });
  }

  const bytes = await zip.generateAsync(
    { type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 6 } },
    (meta) => onProgress?.(Math.round(meta.percent))
  );

  return { bytes, files };
}

export async function extractFileFromZip(
  zipBytes: Uint8Array,
  entryName: string
): Promise<Uint8Array> {
  const { default: JSZip } = await import("jszip");
  const zip = await JSZip.loadAsync(zipBytes);
  const entry = zip.file(entryName);
  if (!entry) throw new Error(`File not found in bundle: ${entryName}`);
  return entry.async("uint8array");
}

export async function listZipEntries(zipBytes: Uint8Array): Promise<BundleEntry[]> {
  const { default: JSZip } = await import("jszip");
  const zip = await JSZip.loadAsync(zipBytes);
  const entries: BundleEntry[] = [];
  zip.forEach((relativePath, file) => {
    if (!file.dir) {
      const size = (file as unknown as { _data?: { uncompressedSize?: number } })._data
        ?.uncompressedSize ?? 0;
      entries.push({ name: relativePath, size });
    }
  });
  return entries;
}
