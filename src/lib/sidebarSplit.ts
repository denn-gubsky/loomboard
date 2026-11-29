/** The left rail's menu height, set by the splitter above the chat list. */

/** Never shorter than one menu row, so the menu cannot vanish under the list. */
export const MIN_NAV_HEIGHT = 36;
/** How far one arrow key moves the splitter. */
export const NAV_HEIGHT_STEP = 24;

const KEY = "loomboard.sidebarNavHeight";

/** The menu height a drag or key lands on: within one row and the menu's own
 *  full height. Null means the full height, so a menu that gains a view later
 *  is not cut short by a height saved before it. Pure. */
export function clampNavHeight(height: number, full: number): number | null {
  if (height >= full) return null;
  return Math.max(Math.min(MIN_NAV_HEIGHT, full), Math.round(height));
}

export function loadNavHeight(): number | null {
  try {
    const n = Number(localStorage.getItem(KEY));
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

export function saveNavHeight(height: number | null): void {
  try {
    if (height === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, String(height));
  } catch {
    // storage unavailable — the split just won't persist.
  }
}
