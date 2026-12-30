import { memo, useId, type ClipboardEvent, type KeyboardEvent } from "react";
import { outputBlocks } from "../lib/outputText";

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

export const OutputText = memo(function OutputText({ value, wrap = true }: { value: string; wrap?: boolean }) {
  const labelId = useId();
  const className = wrap ? undefined : "utility-output";
  const blocks = outputBlocks(value);
  if (!blocks) {
    return (
      <label className="field">
        <span>Output</span>
        <textarea className={className} readOnly value={value} spellCheck={false} />
      </label>
    );
  }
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
        {blocks.map(({ text, lines }, index) => (
          <div key={index} style={wrap ? undefined : { containIntrinsicBlockSize: `auto ${lines}lh` }}>
            {text}
          </div>
        ))}
      </div>
    </div>
  );
});
