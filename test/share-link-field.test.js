import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { copyLinkToClipboard, hideShareLink, showShareLink } from "../src/ui/share-link-field.js";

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
    assert.match(source, /const copied = copyLinkToClipboard\(url\);\n  showShareLink\(elements\.shareUrl, await url\);/);
    assert.match(source, new RegExp(`function ${renderer}\\(\\) \\{\\n(?:  //.*\\n)*  hideShareLink\\(elements\\.shareUrl\\);`));
  }
});

test("copying a pending link starts the clipboard write at once, with writeText as the fallback", async () => {
  class Item {
    constructor(parts) {
      this.parts = parts;
    }
  }
  const written = [];
  // ClipboardItem with a pending link: write is called before the link is ready (Safari's rule).
  let resolveUrl;
  const pending = new Promise((resolve) => { resolveUrl = resolve; });
  const clipboard = {
    write: async ([item]) => written.push(await (await item.parts["text/plain"]).text()),
    writeText: async () => assert.fail("writeText not needed"),
  };
  const copying = copyLinkToClipboard(pending, clipboard, Item);
  resolveUrl("https://example.test/a#calc=2.x");
  assert.equal(await copying, true);
  assert.deepEqual(written, ["https://example.test/a#calc=2.x"]);
  // A browser that refuses the pending item falls back to writeText.
  const fallback = { write: async () => { throw new Error("no"); }, writeText: async (text) => written.push(text) };
  assert.equal(await copyLinkToClipboard(Promise.resolve("b"), fallback, Item), true);
  assert.equal(await copyLinkToClipboard("c", { writeText: async (text) => written.push(text) }, undefined), true);
  assert.deepEqual(written.slice(1), ["b", "c"]);
  // No clipboard at all.
  assert.equal(await copyLinkToClipboard("d", { writeText: async () => { throw new Error("denied"); } }, undefined), false);
  assert.equal(await copyLinkToClipboard("e", undefined, undefined), false);
});
