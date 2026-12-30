import assert from "node:assert/strict";
import test from "node:test";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream, type PDFPage } from "pdf-lib";
import { blankPage, duplicateEditorPage, exportEditorPdf, readEditorPdf } from "../src/lib/pdfEditor.ts";
import { buildPdf } from "../src/lib/pdfTools.ts";
import { sharedPdf } from "./fixtures/sharedPdf.ts";

function streams(page: PDFPage) {
  const contents = page.node.Contents();
  assert.ok(contents);
  const entries = contents instanceof PDFArray ? contents.asArray() : [contents];
  return entries.map((ref) => {
    const stream = page.doc.context.lookup(ref, PDFRawStream);
    return Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1");
  }).join("");
}

function fontRef(page: PDFPage) {
  const font = page.node.Resources()!.lookup(PDFName.Font, PDFDict).get(PDFName.of("F0"));
  assert.ok(font);
  return font.toString();
}

test("selected PDF pages keep their order and share resources only within a source", async () => {
  const sources = await Promise.all(["A", "B"].map(async (id) => ({ id, name: id, bytes: await sharedPdf(id), pageCount: 2 })));
  const plan = ["A", "B", "B", "A"].map((sourceId, i) => ({
    id: String(i), sourceId, sourcePageIndex: i === 0 ? 1 : 0, rotation: i === 0 ? 90 : 0, selected: i !== 1,
  }));
  const output = await PDFDocument.load(await buildPdf(sources, plan, true));
  const pages = output.getPages();
  assert.deepEqual(pages.map((p) => streams(p).match(/\((\w+)\)/)?.[1]), ["A1", "B0", "A0"]);
  assert.deepEqual(pages.map((p) => p.getRotation().angle), [180, 0, 0]);
  assert.equal(fontRef(pages[0]!), fontRef(pages[2]!));
  assert.notEqual(fontRef(pages[0]!), fontRef(pages[1]!));
});

for (const [index, kind] of ["an array", "a single stream"].entries()) {
  test(`markup stays on its own copy when Contents is ${kind}`, async () => {
    const { source, pages } = await readEditorPdf(await sharedPdf("A"), "a.pdf");
    const first = pages[index]!;
    const duplicate = duplicateEditorPage(first);
    first.markups.push({
      id: "label", kind: "text", text: "ONLY_FIRST", x: 10, y: 20, width: 200, height: 60,
      color: "#111111", strokeWidth: 1, fontSize: 12, paths: [],
    });
    const output = await PDFDocument.load(await exportEditorPdf([source], { pages: [first, blankPage(), duplicate], forms: {} }));
    const [marked, blank, clean] = output.getPages();
    assert.equal(blank!.getWidth(), 612);
    const text = Buffer.from("ONLY_FIRST").toString("hex").toUpperCase();
    const original = `(A${index})`;
    const editedContent = streams(marked!);
    const untouchedContent = streams(clean!);
    assert.ok(editedContent.includes(original) && editedContent.includes(text));
    assert.ok(untouchedContent.includes(original) && !untouchedContent.includes(text));
    assert.equal(clean!.node.Contents() instanceof PDFArray, index === 0);
    assert.equal(fontRef(marked!), fontRef(clean!));
    assert.equal(clean!.node.Resources()!.lookup(PDFName.Font, PDFDict).keys().length, 1);
    assert.deepEqual(clean!.getCropBox(), { x: 10, y: 20, width: 340, height: 440 });
  });
}

test("duplicate annotated pages keep independent annotation dictionaries", async () => {
  const { source, pages } = await readEditorPdf(await sharedPdf("A", true), "notes.pdf");
  const output = await PDFDocument.load(await exportEditorPdf([source], { pages: [pages[0]!, duplicateEditorPage(pages[0]!)], forms: {} }));
  const notes = output.getPages().map((page) => page.node.Annots()!.lookup(0, PDFDict));
  assert.notEqual(notes[0], notes[1]);
  assert.deepEqual(notes.map((note) => note.get(PDFName.Contents)?.toString()), ["(Note)", "(Note)"]);
});
