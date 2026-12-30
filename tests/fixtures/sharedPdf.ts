import { PDFDocument, PDFName, PDFString, StandardFonts, degrees } from "pdf-lib";

// Deliberately share one indirect resource dictionary across all pages.
export async function sharedPdf(label: string, annotated = false) {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  const resources = document.context.register(document.context.obj({ Font: { F0: font.ref } }));
  for (let index = 0; index < 2; index++) {
    const page = document.addPage([360, 480]);
    page.setCropBox(10, 20, 340, 440);
    page.setRotation(degrees(index * 90));
    const content = document.context.flateStream(`BT /F0 18 Tf 30 380 Td (${label}${index}) Tj ET\n`);
    const ref = document.context.register(content);
    page.node.set(PDFName.Contents, index === 0 ? document.context.obj([ref]) : ref);
    page.node.set(PDFName.Resources, resources);
    if (annotated && !index) {
      const note = document.context.obj({ Type: "Annot", Subtype: "Text", Rect: [30, 300, 50, 320], Contents: PDFString.of("Note"), P: page.ref });
      page.node.addAnnot(document.context.register(note));
    }
  }
  return document.save();
}
