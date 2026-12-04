import { decodePDFRawStream, PDFDocument, PDFName, PDFRawStream, PDFStream } from "pdf-lib";

/**
 * A résumé as ONE's AI may receive it (migration 0324, the rules of the selection: LGPD, arts. 11 and 20, and Lei nº
 * 9.029/1995): its text and its layout, never its photo. Every image of the PDF (an image XObject, its soft mask
 * included) is replaced by one white pixel, so the pages keep their text where it was and the picture of the person
 * is gone; an image drawn inline in a page's own content (rare in a résumé) is no XObject to replace, so such a file
 * is refused and the caller does not send it. Pure over the bytes; the original file is never changed.
 */
export type BlankedPdf =
  | { ok: true; bytes: Uint8Array; images: number }
  | { ok: false; code: "unreadable" | "encrypted" | "inline_images" };

/** Whether a page's content draws an image inline (`BI ... ID ... EI`), which no XObject holds. */
function drawsInline(content: Uint8Array): boolean {
  const text = new TextDecoder("latin1").decode(content);
  return /(^|\s)BI\s[\s\S]*?\sID\s/.test(text);
}

export async function pdfWithoutImages(bytes: Uint8Array): Promise<BlankedPdf> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (error) {
    return { ok: false, code: /encrypt/i.test(String(error)) ? "encrypted" : "unreadable" };
  }
  const white = doc.context.stream(new Uint8Array([255]), {
    Type: "XObject",
    Subtype: "Image",
    Width: 1,
    Height: 1,
    ColorSpace: "DeviceGray",
    BitsPerComponent: 8,
  });
  const imageName = PDFName.of("Image");
  const subtypeName = PDFName.of("Subtype");
  let images = 0;
  for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFStream)) continue;
    if (object.dict.lookup(subtypeName) !== imageName) continue;
    doc.context.assign(ref, white);
    images += 1;
  }
  for (const page of doc.getPages()) {
    const contents = page.node.Contents();
    const streams = contents ? ("asArray" in contents ? contents.asArray() : [contents]) : [];
    for (const item of streams) {
      const stream = doc.context.lookup(item);
      if (!(stream instanceof PDFStream)) continue;
      let content: Uint8Array;
      try {
        content = stream instanceof PDFRawStream ? decodePDFRawStream(stream).decode() : stream.getContents();
      } catch {
        return { ok: false, code: "unreadable" };
      }
      if (drawsInline(content)) return { ok: false, code: "inline_images" };
    }
  }
  return { ok: true, bytes: await doc.save({ useObjectStreams: false }), images };
}
