// The read-only field that shows a share link after "Copy link" (docs/DECISIONS.md "Share
// links"), so the link can be seen, checked and copied by hand when the clipboard is refused.
// The page hides it again once what it links to changes, so a stale link is never on show.

export function showShareLink(input, url) {
  if (!input) return;
  input.value = url;
  input.hidden = false;
}

export function hideShareLink(input) {
  if (!input || input.hidden) return;
  input.hidden = true;
  input.value = "";
}

// Selects the whole link on focus or tap, ready for Copy.
export function attachShareLinkField(input) {
  if (!input) return;
  input.addEventListener("focus", () => input.select());
  input.addEventListener("click", () => input.select());
}

/**
 * Copies a link that is still being built (`urlPromise`) to the clipboard. Safari only lets a
 * click write the clipboard while the click is being handled, so where the browser has
 * ClipboardItem the write starts at once with the pending link; otherwise, or if that write is
 * refused, the finished link goes through writeText. Resolves to whether the link was copied.
 */
export async function copyLinkToClipboard(urlPromise, clipboard = globalThis.navigator?.clipboard, Item = globalThis.ClipboardItem) {
  const pending = Promise.resolve(urlPromise);
  if (typeof Item === "function" && typeof clipboard?.write === "function") {
    try {
      await clipboard.write([new Item({ "text/plain": pending.then((url) => new Blob([url], { type: "text/plain" })) })]);
      return true;
    } catch {
      // Fall through to writeText (an older browser refuses a pending item).
    }
  }
  try {
    await clipboard.writeText(await pending);
    return true;
  } catch {
    return false;
  }
}
