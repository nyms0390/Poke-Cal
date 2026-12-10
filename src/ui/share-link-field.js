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
