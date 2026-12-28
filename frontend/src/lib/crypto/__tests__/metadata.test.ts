import { describe, it, expect } from "vitest";
import { PDFDocument } from "pdf-lib";
import JSZip from "jszip";
import { inspectMetadataBytes, scrubMetadataBytes } from "../metadata";

describe("Deep metadata inspector & scrubber", () => {
  it("inspects and scrubs identifying metadata from PDF documents", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([200, 200]);
    doc.setTitle("Secret Salary Plan");
    doc.setAuthor("Alice Smith");
    doc.setSubject("HR Internal");
    doc.setKeywords(["confidential", "2026"]);
    doc.setCreator("Microsoft Word");
    doc.setProducer("Custom PDF Engine");
    const dirtyBytes = await doc.save();

    const before = await inspectMetadataBytes(dirtyBytes, "plan.pdf", "application/pdf");
    expect(before.kind).toBe("pdf");
    expect(before.fields.some((f) => f.key === "Author" && f.value === "Alice Smith")).toBe(true);
    expect(before.fields.some((f) => f.key === "Title" && f.value === "Secret Salary Plan")).toBe(
      true
    );

    const scrubbed = await scrubMetadataBytes(dirtyBytes, "plan.pdf", "application/pdf");
    expect(scrubbed.cleanFilename).toBe("clean-plan.pdf");
    expect(scrubbed.afterFields.some((f) => f.key === "Author")).toBe(false);
    expect(scrubbed.afterFields.some((f) => f.key === "Title")).toBe(false);
    expect(scrubbed.afterFields.some((f) => f.key === "Keywords")).toBe(false);
  });

  it("inspects and scrubs identifying XML metadata from Office DOCX files", async () => {
    const zip = new JSZip();
    zip.file(
      "docProps/core.xml",
      `<?xml version="1.0" encoding="UTF-8"?>
       <cp:coreProperties>
         <dc:title>Board Memo</dc:title>
         <dc:creator>Bob Jones</dc:creator>
         <cp:lastModifiedBy>Carol Admin</cp:lastModifiedBy>
       </cp:coreProperties>`
    );
    zip.file(
      "docProps/app.xml",
      `<?xml version="1.0" encoding="UTF-8"?>
       <Properties>
         <Company>Acme Corp</Company>
         <Manager>VP Finance</Manager>
       </Properties>`
    );
    zip.file("word/document.xml", "<document>Body stays intact</document>");
    const dirtyDocx = await zip.generateAsync({ type: "uint8array" });

    const before = await inspectMetadataBytes(dirtyDocx, "memo.docx", "");
    expect(before.kind).toBe("office");
    expect(before.fields.some((f) => f.key === "dc:creator" && f.value === "Bob Jones")).toBe(true);
    expect(before.fields.some((f) => f.key === "Company" && f.value === "Acme Corp")).toBe(true);

    const scrubbed = await scrubMetadataBytes(dirtyDocx, "memo.docx", "");
    expect(scrubbed.afterFields).toHaveLength(0);

    // Body content must remain untouched!
    const cleanZip = await JSZip.loadAsync(scrubbed.cleanBytes);
    const body = await cleanZip.file("word/document.xml")?.async("string");
    expect(body).toContain("Body stays intact");
  });
});
