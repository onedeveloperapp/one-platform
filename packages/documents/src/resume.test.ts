import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { decodePDFRawStream, PDFDocument, PDFName, PDFRawStream, PDFStream, StandardFonts } from "pdf-lib";
import sharp from "sharp";

import { pdfWithoutImages } from "./resume.ts";

/** A résumé of one page: a name written as text and a photo of four by four red pixels. */
async function resumeWithPhoto(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 400]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText("Juliana Reis", { x: 40, y: 340, size: 18, font });
  const photo = await sharp({ create: { width: 4, height: 4, channels: 3, background: { r: 255, g: 0, b: 0 } } }).png().toBuffer();
  const image = await doc.embedPng(photo);
  page.drawImage(image, { x: 300, y: 300, width: 80, height: 80 });
  return doc.save();
}

/** The images a PDF holds, by their width and height. */
async function imagesOf(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes);
  const sizes: string[] = [];
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (object instanceof PDFStream && object.dict.lookup(PDFName.of("Subtype")) === PDFName.of("Image")) {
      sizes.push(`${object.dict.lookup(PDFName.of("Width"))}x${object.dict.lookup(PDFName.of("Height"))}`);
    }
  }
  return sizes;
}

/** The decoded drawing of a PDF's first page. */
async function firstPageDrawing(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  const contents = doc.getPages()[0].node.Contents();
  const items = contents ? ("asArray" in contents ? contents.asArray() : [contents]) : [];
  return items
    .map((item) => doc.context.lookup(item))
    .map((stream) =>
      stream instanceof PDFRawStream
        ? new TextDecoder("latin1").decode(decodePDFRawStream(stream).decode())
        : stream instanceof PDFStream
          ? new TextDecoder("latin1").decode(stream.getContents())
          : "",
    )
    .join("\n");
}

describe("a résumé as ONE's AI receives it (0324)", () => {
  it("keeps the text where it was and blanks the photo", async () => {
    const original = await resumeWithPhoto();
    assert.deepEqual(await imagesOf(original), ["4x4"]);
    const blanked = await pdfWithoutImages(original);
    assert.equal(blanked.ok, true);
    if (!blanked.ok) return;
    assert.equal(blanked.images, 1);
    assert.deepEqual((await imagesOf(blanked.bytes)).filter((size) => size !== "1x1"), []);
    assert.equal(await firstPageDrawing(blanked.bytes), await firstPageDrawing(original));
    assert.equal((await PDFDocument.load(blanked.bytes)).getPageCount(), 1);
  });

  it("refuses a page that draws an image inline, and a file that is no PDF", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([200, 200]);
    const drawing = doc.context.stream("q 50 0 0 50 10 10 cm BI /W 1 /H 1 /CS /G /BPC 8 ID ÿ EI Q");
    page.node.set(PDFName.of("Contents"), doc.context.register(drawing));
    assert.deepEqual(await pdfWithoutImages(await doc.save()), { ok: false, code: "inline_images" });
    assert.deepEqual(await pdfWithoutImages(new TextEncoder().encode("não é um PDF")), { ok: false, code: "unreadable" });
  });
});
