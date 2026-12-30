import test from "node:test";
import assert from "node:assert/strict";
import { convertList } from "../src/lib/textUtilities.ts";

test("natural list sorting compares numbers and preserves the order of equivalent items", () => {
  const options = { separator: "newline", join: "newline", sort: "true" };
  const lines = ["file10", "file02", "file2", "file002", "file1"];
  assert.equal(convertList(lines.join("\r\n"), options), "file1\nfile02\nfile2\nfile002\nfile10");
  const mixed = [...lines, "é", "e\u0301", "É", "中文10", "中文2", "٢", "2", "02", "😀10", "😀2"];
  const expected = [...mixed].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  assert.equal(convertList(mixed.join("\n"), options), expected.join("\n"));
  assert.equal(convertList(mixed.join("\n"), { ...options, reverse: "true" }), expected.reverse().join("\n"));
});
