// Pure scroll math for the Speed axis box (no DOM), so the page can open on the player's own
// tier and bring it back after they scroll away.

// Where the box should scroll so the row sits in the middle of the space under the sticky
// header, clamped to the box's scroll range. Positions are in the box's scroll coordinates.
export function centeredScrollTop({ rowTop, rowHeight, viewHeight, headerHeight = 0, scrollHeight }) {
  const visible = Math.max(0, viewHeight - headerHeight);
  const target = rowTop - headerHeight - (visible - rowHeight) / 2;
  return Math.max(0, Math.min(Math.round(target), Math.max(0, scrollHeight - viewHeight)));
}
