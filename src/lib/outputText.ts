/** Small results keep a native textarea. Larger ones split at whole line
 * boundaries so the text of any selection survives copying across blocks. */
export function outputBlocks(value: string) {
  if (value.length <= 20_000) return null;
  const blocks = [];
  let start = 0;
  let lines = 0;
  for (let end = value.indexOf("\n"); end !== -1; end = value.indexOf("\n", end + 1)) {
    if (++lines === 200) {
      blocks.push({ text: value.slice(start, end + 1), lines });
      start = end + 1;
      lines = 0;
    }
  }
  if (start < value.length) blocks.push({ text: value.slice(start), lines: lines + 1 });
  return blocks;
}
