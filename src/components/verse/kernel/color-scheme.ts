/* System scheme. The sheet itself keys off data-theme, not this query. */
export const DARK_QUERY = "(prefers-color-scheme: dark)";
/* Forced dark. Paired with the site's data-theme selector, which the stylesheet cannot import. */
export const DARK_FORCED = '[data-theme="dark"]';
const SCHEME_EVENT = "z1:scheme";

export function prefersDark(): boolean {
  if (typeof window === "undefined") return false;
  // This site sets data-theme. The cream-blue sheet does not follow the system scheme on its own.
  return document.documentElement.dataset.theme === "dark";
}

/* Force dark or hand it back to the system. theme-color meta is a fixed value, so it follows the token and restores on release. */
export function forceDark(on: boolean) {
  const root = document.documentElement;
  if ((root.dataset.scheme === "dark") === on) return;
  if (on) root.dataset.scheme = "dark"; else delete root.dataset.scheme;
  /* Theme flag on the root: dark while forced, otherwise left to the page. */
  root.dataset.theme = on ? "dark" : "system";
  const bg = getComputedStyle(root).getPropertyValue("--bg").trim();
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((meta) => {
    if (on) { meta.dataset.systemColor ??= meta.content; meta.content = bg; }
    else if (meta.dataset.systemColor) { meta.content = meta.dataset.systemColor; delete meta.dataset.systemColor; }
  });
  window.dispatchEvent(new Event(SCHEME_EVENT));
}

/* Fires on system scheme changes and forced dark. Returns an unsubscribe. */
export function onSchemeChange(fn: () => void): () => void {
  const media = window.matchMedia(DARK_QUERY);
  media.addEventListener("change", fn);
  window.addEventListener(SCHEME_EVENT, fn);
  return () => {
    media.removeEventListener("change", fn);
    window.removeEventListener(SCHEME_EVENT, fn);
  };
}

/* Read a #rrggbb token on :root into 0..1 channels for a shader uniform. Other formats throw. */
export function tokenRgb(name: "--bg" | "--ink"): readonly [number, number, number] {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const hex = /^#([0-9a-f]{6})$/i.exec(raw)?.[1];
  if (!hex) throw new Error(`color token ${name} must be #rrggbb, got "${raw}"`);
  const n = Number.parseInt(hex, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}