import { seeded } from "./verse-poses";

/* Palette: ground + four paints, dark to light (ink / navy / blue / cyan). */
type Palette = readonly [ground: string, ink: string, navy: string, blue: string, cyan: string];
export const PORTRAIT_PALETTE = {
  noir: ["#F3EEE2", "#10206E", "#1F3BFF", "#8AA0FF", "#FFFFFF"],
  street: ["#1F3BFF", "#0C1230", "#152A8C", "#9BB0FF", "#F3EEE2"],
  pop: ["#C9CAE8", "#1A1818", "#1A2F9A", "#1F3BFF", "#F7F4EC"],
} as const satisfies Record<string, Palette>;
export type PortraitUniverse = keyof typeof PORTRAIT_PALETTE;

/** One portrait glitch frame: palette (null = original), slice offsets, ghost split. */
export type PortraitPose = { palette: PortraitUniverse | null; slices: number[]; split: number; seed: number };
export type PortraitLayer = { draw(pose: PortraitPose | null): void; destroy(): void };

/** Frame schedule for one tear: open into the new palette, settle, hold, tear back.
 *  hold is frames spent in the new palette. A short hold flashes; a long one stays a second or two.
 *  Ghosts boil by a pixel every two frames, with a thin tear every 10, so the new palette reads.
 *  back=false leaves it there, so the next beat tears onward from this palette. */
export function portraitBeat(universe: PortraitUniverse, seed: number, hold = 2, back = true): { dur: number; pose: PortraitPose }[] {
  const r = seeded(seed);
  const slices = (n: number, amp: number) => Array.from({ length: n }, () => (r() - 0.5) * 2 * amp * (r() < 0.25 ? 0 : 1));
  const rest: { dur: number; pose: PortraitPose }[] = [];
  for (let h = 0; h < hold; h += 2) {
    const tear = hold > 2 && h > 0 && h % 10 === 0;
    rest.push({ dur: Math.min(2, hold - h), pose: { palette: universe, slices: tear ? slices(3, 5) : [0], split: tear ? 4 : 2 + (h / 2) % 2, seed: seed + 2 + h } });
  }
  return [
    { dur: 1, pose: { palette: universe, slices: slices(5, 18), split: 7, seed } },
    { dur: 1, pose: { palette: universe, slices: slices(3, 7), split: 4, seed: seed + 1 } },
    ...rest,
    ...(back ? [{ dur: 1, pose: { palette: null, slices: slices(4, 10), split: 5, seed: seed + 3 } }] : []),
  ];
}

/** Layered portrait: g[role=img], a ground rect, and paint layers keyed by fill. */
export type PortraitSpec = { clipId: string; ground: string; layers: readonly string[] };

/* ground -> palette[0], paint i -> palette[min(i,3)+1]. Copies and resting CSS share this. */
const swaps = (spec: PortraitSpec, palette: Palette): [from: string, to: string][] =>
  [[spec.ground, palette[0]], ...spec.layers.map((fill, i): [string, string] => [fill, palette[Math.min(i, 3) + 1]])];

/** Resting state: portraits inside scope show this universe's palette. CSS fill wins over the attribute. */
export function portraitHomeCss(scope: string, spec: PortraitSpec, universe: PortraitUniverse): string {
  return swaps(spec, PORTRAIT_PALETTE[universe]).map(([from, to]) => `${scope} [fill="${from}"] { fill: ${to}; }`).join("\n");
}

export function createPortrait(host: HTMLElement, spec: PortraitSpec): PortraitLayer | null {
  const CLIP_ID = spec.clipId;
  // The portrait svg. A selection chrome can wrap it, so find the group, and again at each tear.
  const findArt = () => host.querySelector('g[role="img"]')?.closest("svg") ?? null;
  let art = findArt();
  const original = host.firstElementChild as HTMLElement | null;
  if (!art || !original) return null;

  const layer = document.createElement("div");
  layer.className = "vs-portrait";
  layer.setAttribute("aria-hidden", "true");
  Object.assign(layer.style, { position: "absolute", inset: "0", pointerEvents: "none", overflow: "visible" });
  host.appendChild(layer);

  let n = 0;                         // per-frame id suffix so copies are not reused across frames
  let last: PortraitPose | null = null;

  /* Keep the paint only: ground, clip defs, and the portrait group. Drop editor chrome. */
  const paintOnly = () => {
    const copy = art!.cloneNode(true) as SVGSVGElement;
    let node: Element | null = copy.querySelector('g[role="img"]');
    while (node && node !== copy) {
      const keep = node;
      for (const sib of [...(keep.parentElement?.children ?? [])]) {
        if (sib === keep || sib.tagName === "defs" || (sib.tagName === "rect" && sib.getAttribute("fill") === spec.ground)) continue;
        sib.remove();
      }
      node = keep.parentElement;
    }
    return copy.outerHTML;
  };

  /* Copy the svg, recolor by layer, and rename the clip id. Read the live art at the start of each tear. */
  let source = "";
  const svgOf = (palette: Palette | null, mono?: string) => {
    const id = `${CLIP_ID}-vs${n++}`;
    let s = source.replaceAll(`id="${CLIP_ID}"`, `id="${id}"`).replaceAll(`#${CLIP_ID})`, `#${id})`);
    if (mono) return s.replace(/fill="[^"]*"/g, `fill="${mono}"`);
    if (!palette) return s;
    for (const [from, to] of swaps(spec, palette)) s = s.replaceAll(`fill="${from}"`, `fill="${to}"`);
    return s;
  };

  return {
    draw(pose) {
      if (pose === last) return;
      last = pose;
      if (!pose) { layer.innerHTML = ""; source = ""; original.style.removeProperty("opacity"); return; }
      if (!source) { art = findArt() ?? art; source = paintOnly(); }
      // Align the copy to the original in host coordinates (undo a css scale on the card).
      const hb = host.getBoundingClientRect(), ab = art!.getBoundingClientRect();
      const k = hb.width / (host.offsetWidth || 1);
      const box = `left:${(ab.left - hb.left) / k}px;top:${(ab.top - hb.top) / k}px;width:${ab.width / k}px;height:${ab.height / k}px`;
      const pal = pose.palette ? PORTRAIT_PALETTE[pose.palette] : null;
      const r = seeded(pose.seed * 31 + 7);
      const a = pose.split;
      // Ghosts sit underneath, split on the same axes as the type, using .vs-mul.
      let html = `<div class="vs-mul" style="position:absolute;${box};transform:translate(${-a}px,${-a * 0.4}px)">${svgOf(null, "#9BB0FF")}</div>`
        + `<div class="vs-mul" style="position:absolute;${box};transform:translate(${a}px,${a * 0.5}px)">${svgOf(null, "#1F3BFF")}</div>`;
      // Slices: horizontal bands, random heights, each shifted sideways.
      const cuts = [0, ...pose.slices.slice(1).map(() => r()).sort(), 1];
      pose.slices.forEach((dx, i) => {
        const y0 = cuts[i] * 100, y1 = cuts[i + 1] * 100;
        html += `<div style="position:absolute;${box};clip-path:inset(${y0.toFixed(1)}% 0 ${(100 - y1).toFixed(1)}% 0);transform:translateX(${dx.toFixed(1)}px)">${svgOf(pal)}</div>`;
      });
      layer.innerHTML = html;
      original.style.opacity = "0";
    },
    destroy() {
      layer.remove();
      original.style.removeProperty("opacity");
    },
  };
}