import type { PDFDocument, PDFPage } from "pdf-lib";

type PlannedPage = { sourceId: string | null; sourcePageIndex: number };

/** Copy a source in one pass so its embedded images and fonts are copied only once. */
export async function copyPdfPages(
  output: PDFDocument,
  plan: readonly PlannedPage[],
  load: (id: string) => Promise<PDFDocument>,
) {
  const positions = new Map<string, number[]>();
  for (const [position, item] of plan.entries()) {
    if (item.sourceId === null) continue; // The editor creates blank pages itself.
    const group = positions.get(item.sourceId) ?? [];
    group.push(position);
    positions.set(item.sourceId, group);
  }

  const copies = new Map<number, PDFPage>();
  for (const [id, group] of positions) {
    const source = await load(id);
    const batch: number[] = [];
    for (const position of group) {
      const index = plan[position]!.sourcePageIndex;
      if (!Number.isInteger(index) || index < 0 || index >= source.getPageCount()) throw new Error("A source page is missing.");
      // Widgets, popups and other annotations can refer back to their parent page.
      // Retain an independent object graph for each of these pages.
      if (source.getPage(index).node.Annots()?.size()) {
        const [copy] = await output.copyPages(source, [index]);
        copies.set(position, copy!);
      } else batch.push(position);
    }
    if (!batch.length) continue;
    const pages = await output.copyPages(source, batch.map((position) => plan[position]!.sourcePageIndex));
    pages.forEach((page, index) => copies.set(batch[index]!, page));
  }
  return copies;
}
