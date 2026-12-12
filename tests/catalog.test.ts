import assert from "node:assert/strict";
import test from "node:test";
import { tools } from "../src/data/tools.ts";
import { catalogTools } from "../src/lib/catalog.ts";

test("the library sorts by name without reordering tool registrations", () => {
  const before = tools.map(t => t.slug);
  const names = tools.map(t => t.name).sort((a, b) => a.localeCompare(b, "en"));
  assert.deepEqual(catalogTools({ query: "" }).map(t => t.name), names);
  assert.deepEqual(tools.map(t => t.slug), before);
});

test("search handles slugs, word order, and prioritizes names over descriptions", () => {
  assert.equal(catalogTools({ query: "  HOURS    billable " })[0].slug, "billable-hours");
  assert.equal(catalogTools({ query: "pdf-editor" })[0].slug, "pdf-editor");
  assert.equal(catalogTools({ query: "JSON", slugs: ["diff", "json"] })[0].slug, "json");
  assert.equal(catalogTools({ query: "date", slugs: ["iban", "date-calculator"] })[0].slug, "date-calculator");
  assert.equal(catalogTools({ query: "clockwork-no-result" }).length, 0);
});

test("saved tools keep their order, skip missing slugs, and respect both filters", () => {
  const slugs = ["units", "old-tool", "pdf", "domain-health", "billable-hours"];
  assert.deepEqual(catalogTools({ slugs, query: "", localOnly: true }).map(t => t.slug), ["units", "pdf", "billable-hours"]);
  assert.deepEqual(catalogTools({ slugs, query: "hours", localOnly: true }).map(t => t.slug), ["billable-hours"]);
  assert.deepEqual(catalogTools({ slugs: [], query: "" }), []);
  assert.deepEqual(catalogTools({ query: "", localOnly: true }).map(t => t.slug).sort(),
    tools.filter(t => t.local).map(t => t.slug).sort());
});
