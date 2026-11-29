import assert from "node:assert/strict";
import test from "node:test";
import { editorialShortlist } from "../src/editorial-shortlist.mjs";

test("editorial shortlist retains corroborating sources and leaves changed tolls separate", () => {
  const articles = [
    { id: "1", url: "https://example.org/1", title: "Storm floods coastal towns and forces 400 people to evacuate", description: "Long description" },
    { id: "2", url: "https://example.org/2", title: "Storm floods coastal towns, forces 400 people to evacuate" },
    { id: "3", url: "https://example.org/3", title: "Storm floods coastal towns, forces 900 people to evacuate" },
  ];
  const result = editorialShortlist({ asOfUtc: "2026-11-29T08:00:00Z", articles: [...articles, articles[0]] });
  assert.deepEqual(result.groups.map(({ lead, coverage }) => [lead.id, ...coverage.map(({ id }) => id)]), [["1", "2"], ["3"]]);
  assert.equal(result.articleCount, 4);
  assert.equal(result.groups[0].coverage[0].url, articles[1].url);
  assert.equal(result.groups[0].lead.description, undefined);
});
