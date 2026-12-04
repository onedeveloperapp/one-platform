import { strFromU8, unzipSync } from "fflate";

/** The most of a résumé's text handed to a reading. */
const MOST_TEXT = 30_000;

/** The text of a Word document, its paragraphs one per line; images and everything else stay out. */
export function docxText(bytes: Uint8Array): string | null {
  try {
    const files = unzipSync(bytes, { filter: (file) => file.name === "word/document.xml" });
    const xml = files["word/document.xml"];
    if (!xml) return null;
    const text = strFromU8(xml)
      .replace(/<w:tab\/>/g, " ")
      .replace(/<\/w:p>/g, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, "&")
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    return text ? text.slice(0, MOST_TEXT) : null;
  } catch {
    return null;
  }
}
