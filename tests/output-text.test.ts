import assert from "node:assert/strict";
import test from "node:test";
import { outputBlocks } from "../src/lib/outputText.ts";

test("the textarea threshold keeps a long single token intact", () => {
  const limit = "x".repeat(20_000);
  assert.equal(outputBlocks(limit), null);
  const large = limit + "!";
  assert.deepEqual(outputBlocks(large), [{ text: large, lines: 1 }]);
});

test("output blocks preserve exact text and line breaks at 200-line boundaries", () => {
  const block = ("é👋" + "x".repeat(100) + "\r\n").repeat(200);
  const tail = "\n  final line";
  assert.deepEqual(outputBlocks(block), [{ text: block, lines: 200 }]);
  assert.deepEqual(outputBlocks(block + block + tail), [
    { text: block, lines: 200 },
    { text: block, lines: 200 },
    { text: tail, lines: 2 },
  ]);
});
