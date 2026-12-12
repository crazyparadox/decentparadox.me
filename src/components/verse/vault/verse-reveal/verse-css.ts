import { DARK_FORCED } from "../../kernel/color-scheme";

/* Dark theme: overprint uses screen. Invert tape flips to light paper and dark type.
   The sheet keys dark off data-theme, not the system scheme. */
const DARK_RULES: [string, string][] = [
  [".vs-mul", "mix-blend-mode: screen;"],
  [".vs-cell .vs-tape-invert :is(.token-stream-word, .tx)", "background: #ece7df; color: #1a1818 !important;"],
];
const dark = (scope: string) => DARK_RULES.map(([sel, decl]) => `${scope}${sel} { ${decl} }`).join("\n");

export const VERSE_CSS = `
.vs-text[data-verse="pending"] .token-stream-word { opacity: 0; }
.vs-ov { position: absolute; inset: 0; pointer-events: none; font-size: var(--fs-body); }
.vs-ov * { pointer-events: none !important; }
.vs-holo-host { position: absolute; inset: 0; pointer-events: none; }
.vs-sp { position: absolute; }
.vs-sp .tx { position: absolute; left: 0; top: 0; white-space: pre; }
.vs-sp svg { position: absolute; left: 0; top: 0; overflow: visible; }
.vs-cell, .vs-cam { position: absolute; inset: 0; }
.vs-cell .vs-cam * { color: inherit !important; }
.vs-tape-invert :is(.token-stream-word, .tx) { background: #1f3bff; color: #fff; }
.vs-tape-pop :is(.token-stream-word, .tx) { background: #c9cae8; color: #1a1818; }
.vs-mul { mix-blend-mode: multiply; }
${dark(`${DARK_FORCED} `)}
@media (prefers-reduced-motion: reduce) { .vs-text .token-stream-word { opacity: 1 !important; } }
`;