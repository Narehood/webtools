import { memo, useId, type ClipboardEvent, type KeyboardEvent } from "react";

function outputBlocks(value: string) {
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

function selectAll(event: KeyboardEvent<HTMLDivElement>) {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
    event.preventDefault();
    window.getSelection()?.selectAllChildren(event.currentTarget);
  }
}

function copySelection(event: ClipboardEvent<HTMLDivElement>) {
  const selection = window.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return;
  const range = selection.getRangeAt(0);
  if (!event.currentTarget.contains(range.commonAncestorContainer)) return;
  // A DOM range preserves the literal newlines without adding breaks between blocks.
  event.clipboardData.setData("text/plain", range.toString());
  event.preventDefault();
}

export const OutputText = memo(function OutputText({ value, className }: { value: string; className?: string }) {
  const labelId = useId();
  if (value.length <= 20_000) {
    return (
      <label className="field">
        <span>Output</span>
        <textarea className={className} readOnly value={value} spellCheck={false} />
      </label>
    );
  }
  // Let the browser skip layout for blocks outside the visible portion of a large result.
  return (
    <div className="field">
      <span id={labelId}>Output</span>
      <div
        className={`read-only-output ${className ?? ""}`}
        role="textbox"
        aria-labelledby={labelId}
        aria-readonly="true"
        aria-multiline="true"
        tabIndex={0}
        onKeyDown={selectAll}
        onCopy={copySelection}
      >
        {outputBlocks(value).map(({ text, lines }, index) => (
          <div key={index} style={{ containIntrinsicBlockSize: `auto ${lines * 1.55}em` }}>{text}</div>
        ))}
      </div>
    </div>
  );
});
