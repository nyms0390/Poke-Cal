import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { hideShareLink, showShareLink } from "../src/ui/share-link-field.js";

test("the share link field shows the copied link and clears when hidden", () => {
  const input = { hidden: true, value: "" };
  showShareLink(input, "https://example.test/battle.html#calc=abc");
  assert.deepEqual(input, { hidden: false, value: "https://example.test/battle.html#calc=abc" });
  hideShareLink(input);
  assert.deepEqual(input, { hidden: true, value: "" });
});

test("Battle and My teams show the share link and hide it once the calc or team changes", () => {
  for (const [page, controller, field, renderer] of [
    ["battle.html", "battle-page.js", "battle-share-url", "renderDamage"],
    ["my-teams.html", "my-teams-page.js", "my-teams-share-url", "render"],
  ]) {
    const html = readFileSync(new URL(`../${page}`, import.meta.url), "utf8");
    const source = readFileSync(new URL(`../src/ui/${controller}`, import.meta.url), "utf8");
    assert.match(html, new RegExp(`<input id="${field}" class="share-link-field" type="url" readonly hidden`));
    assert.match(source, /showShareLink\(elements\.shareUrl, url\);/);
    assert.match(source, new RegExp(`function ${renderer}\\(\\) \\{\\n(?:  //.*\\n)*  hideShareLink\\(elements\\.shareUrl\\);`));
  }
});
