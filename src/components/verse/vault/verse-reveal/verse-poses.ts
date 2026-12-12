/* Types. */
export type Box = { W: number; H: number };
export type Pose = { html: string; transform: string };
export type Rand = () => number;

/* Colors, retinted to the site's cream and blue. */
const C = "#5C7CFF";                 // light blue plate, where print cyan was
const M = "#1A2F9A";                 // deep blue plate, where print magenta was
const RED = "#1F3BFF";               // site blue, where the pop red was
const YEL = "#C9CAE8";               // pale blue panel, where the pop yellow was
const BLUE = "#10206E";              // deep blue, the third panel
const GRAY = "#8A93C9";              // blue-grey offset, where the noir grey was
const INK_BLUE = "#1F3BFF";
const OUTLINE = "#1A1818";           // comic outline, the site ink, not flipped by theme
const PAPER = "var(--card)";
const DOT: Record<string, string> = { [RED]: "#10206E", [YEL]: "#1F3BFF", [BLUE]: "#9BB0FF" };
/** A plate pair for overprint, spray and splatter. Defaults to the two blues. The host can pass another pair. */
export type Plates = readonly [c: string, m: string];
const PRINT: Plates = [C, M];

/* Basics. */
export function seeded(seed: number): Rand {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const span = (r: Rand, a: number, b: number) => a + r() * (b - a);
const px = (n: number) => n.toFixed(1);
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
type Pt = [number, number];
const P = (q: Pt[]) => q.map(([x, y]) => `${px(x)},${px(y)}`).join(" ");
const clipPoly = (q: Pt[]) => `clip-path:polygon(${q.map(([x, y]) => `${px(x)}px ${px(y)}px`).join(",")})`;

export const tx = (text: string, style: string, cls = "") =>
  `<span class="tx${cls ? " " + cls : ""}" style="${style}">${esc(text)}</span>`;
const svg = ({ W, H }: Box, body: string) => `<svg width="${px(W)}" height="${px(H)}">${body}</svg>`;
const strokeText = (fill: string, stroke: string, w: number) =>
  `color:${fill};-webkit-text-stroke:${w}px ${stroke};paint-order:stroke`;

function inside(x: number, y: number, poly: Pt[]) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/* Halftone: a 45 degree grid, radius graded from the top-left. */
function halftone(poly: Pt[], color: string, cell = 5, start = 0.25) {
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
  const proj = (x: number, y: number) => (x + y) * Math.SQRT1_2;
  const ps = poly.map(([x, y]) => proj(x, y));
  const pmin = Math.min(...ps), pmax = Math.max(...ps);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const R = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 2 + cell;
  let dots = "";
  for (let u = -R; u <= R; u += cell) {
    for (let v = -R; v <= R; v += cell) {
      const x = cx + (u - v) * Math.SQRT1_2, y = cy + (u + v) * Math.SQRT1_2;
      if (!inside(x, y, poly)) continue;
      const t = Math.max(0, ((proj(x, y) - pmin) / (pmax - pmin) - start) / (1 - start));
      const rad = t * cell * 0.5;
      if (rad > 0.35) dots += `<circle cx="${px(x)}" cy="${px(y)}" r="${px(rad)}"/>`;
    }
  }
  return `<g fill="${color}">${dots}</g>`;
}

/* 45 degree hatching, thin to thick. */
function hatch(x0: number, x1: number, top: number, bot: number, clipId: string) {
  const h = bot - top;
  let l = "";
  for (let k = x0; k <= x1 + h; k += 4) {
    const t = (k - x0) / (x1 + h - x0);
    l += `<line x1="${px(k)}" y1="${px(top)}" x2="${px(k - h)}" y2="${px(bot)}" stroke-width="${px(0.3 + t * 2.2)}"/>`;
  }
  return `<g stroke="${INK_BLUE}" opacity="0.85" clip-path="url(#${clipId})">${l}</g>`;
}

/* A wobbly pen stroke, matching the site's hand-drawn scribble marks. */
function scribble(w: number, h: number, r: Rand, kind: "circle" | "underline", stroke: string) {
  const pts: Pt[] = [];
  if (kind === "underline") {
    const y = h * 1.08;
    for (let i = 0; i <= 5; i++) pts.push([-6 + ((w + 12) * i) / 5, y + (r() - 0.5) * 5]);
    for (let i = 5; i >= 1; i--) pts.push([-6 + ((w + 12) * (i - 0.4)) / 5, y + 5 + (r() - 0.5) * 4]);
  } else {
    const cx = w / 2, cy = h * 0.48, n = 28, start = Math.PI * (0.9 + r() * 0.25);
    for (let i = 0; i <= n; i++) {
      const t = i / n, a = start + t * Math.PI * 2 * 1.38, grow = 1 + t * 0.08;
      const rx = (w / 2 + h * 0.55) * grow * (1 + (r() - 0.5) * 0.06);
      const ry = h * 0.95 * grow * (1 + (r() - 0.5) * 0.1);
      pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
    }
  }
  let d = `M${px(pts[0][0])} ${px(pts[0][1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[i], c = pts[i + 1], e = pts[Math.min(pts.length - 1, i + 2)];
    d += ` C${px(b[0] + (c[0] - a[0]) / 6)} ${px(b[1] + (c[1] - a[1]) / 6)},${px(c[0] - (e[0] - b[0]) / 6)} ${px(c[1] - (e[1] - b[1]) / 6)},${px(c[0])} ${px(c[1])}`;
  }
  return `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`;
}

/* Shared poses. */
/** Overprint: two plates split on fixed axes, then the ink on top. */
export const overprint = (text: string, a: number, ink: string, [c, m]: Plates = PRINT): Pose => ({
  html: tx(text, `color:${c};translate:${px(-a)}px ${px(-a * 0.35)}px`, "vs-mul")
    + tx(text, `color:${m};translate:${px(a)}px ${px(a * 0.35)}px`, "vs-mul")
    + tx(text, `color:${ink}`),
  transform: "",
});

/** Echo: hollow outlines standing in for motion blur. */
export const echo = (text: string, color: string, ink: string): Pose => ({
  html: [15, 9, 4].map((d) => tx(text, `color:transparent;-webkit-text-stroke:1px ${color};translate:${-d}px 0`)).join("")
    + tx(text, `color:${ink}`),
  transform: "",
});

/* First universe: blue ink on paper. */
/** Card: blue ink on the left, hatched paper on the right, cut on a slant. Type reverses out of the ink. */
export const noirCard = (r: Rand, text: string, uid: string, ink: string) => (box: Box): Pose => {
  const { W, H } = box;
  const pad = H * 0.22, top = H * 0.02, bot = H * 1.02, L = -pad, R = W + pad;
  const cut = W * span(r, 0.35, 0.55), sl = H * 0.5;
  const dark: Pt[] = [[L, top], [cut + sl / 2, top], [cut - sl / 2, bot], [L, bot]];
  const lite: Pt[] = [[cut + sl / 2, top], [R, top], [R, bot], [cut - sl / 2, bot]];
  const rect: Pt[] = [[L, top], [R, top], [R, bot], [L, bot]];
  const body = `<defs><clipPath id="nc${uid}"><polygon points="${P(lite)}"/></clipPath>
    <filter id="pg${uid}"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch"/>
    <feColorMatrix values="0 0 0 0 0.12 0 0 0 0 0.18 0 0 0 0 0.5 0 0 0 0.45 0"/></filter></defs>
    <polygon points="${P(rect.map(([x, y]) => [x + 4, y + 4] as Pt))}" fill="${OUTLINE}"/>
    <polygon points="${P(rect)}" fill="${PAPER}"/>
    <polygon points="${P(rect)}" filter="url(#pg${uid})"/>${hatch(cut - sl, R, top, bot, `nc${uid}`)}
    <polygon points="${P(dark)}" fill="${INK_BLUE}"/>
    <polygon points="${P(rect)}" fill="none" stroke="${OUTLINE}" stroke-width="2"/>`;
  return {
    html: svg(box, body) + tx(text, `color:#fff;${clipPoly(dark)}`) + tx(text, `color:${ink};${clipPoly(lite)}`),
    transform: `rotate(${px(span(r, -3.5, -2))}deg)`,
  };
};

/** Double print: a blue-grey plate, offset. */
export const noirDouble = (text: string, a: number, ink: string): Pose => ({
  html: tx(text, `color:${GRAY};translate:${px(a)}px ${px(a * 0.5)}px`, "vs-mul") + tx(text, `color:${ink}`),
  transform: "",
});

/** Burst card: blue ink, white type, and a hand-drawn scribble. */
export const noirBurst = (text: string) => (box: Box): Pose => {
  const { W, H } = box;
  const pad = H * 0.5, top = -H * 0.25, bot = H * 1.25;
  const rect: Pt[] = [[-pad, top], [W + pad, top], [W + pad, bot], [-pad, bot]];
  const loop = scribble(W, H, seeded(Math.round(W * 13 + H)), "circle", "#F3EEE2");
  return {
    html: svg(box, `<polygon points="${P(rect)}" fill="${INK_BLUE}"/>${loop}`) + tx(text, strokeText("#fff", OUTLINE, 3)),
    transform: "rotate(-3deg) scale(1.15)",
  };
};

/* Second universe: street stencil in blue. */
function splatter(r: Rand, { W, H }: Box, color: string, n = 46) {
  const cx = W * span(r, 0.25, 0.75), cy = H * 0.55;
  let d = "";
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2, k = r() ** 2.2;
    const rad = r() < 0.12 ? span(r, 2, 4) : span(r, 0.5, 1.6);
    d += `<circle cx="${px(cx + Math.cos(a) * k * W * 0.75)}" cy="${px(cy + Math.sin(a) * k * H * 0.9)}" r="${px(rad)}"/>`;
  }
  return `<g fill="${color}" class="vs-mul">${d}</g>`;
}

/** Stencil: vertical bridges slice the word, plus an offset plate and splatter. Colors come from plates. */
export const streetStencil = (r: Rand, text: string, ink: string, [c, m]: Plates = PRINT) => (box: Box): Pose => {
  const { W } = box;
  const b = span(r, 6, 9), gap = 1.6;
  let slices = "";
  for (let x = 0; x < W; x += b + gap) {
    slices += tx(text, `color:${ink};clip-path:inset(-20% ${px(Math.max(0, W - x - b))}px -20% ${px(x)}px)`);
  }
  return {
    html: svg(box, splatter(r, box, m)) + tx(text, `color:${c};translate:2px 1px`, "vs-mul") + slices,
    transform: `rotate(${px(span(r, -2, 2))}deg)`,
  };
};

/** Burst card: a torn blue card, splatter, white type. Colors come from plates. */
export const streetBurst = (r: Rand, text: string, [c, m]: Plates = PRINT) => (box: Box): Pose => {
  const { W, H } = box;
  const pad = H * 0.35, top = -H * 0.08, bot = H * 1.08;
  const n = Math.max(6, Math.round((W + pad * 2) / 7));
  const edge = (x0: number, x1: number, y: number): Pt[] =>
    Array.from({ length: n + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / n, y + span(r, -2.5, 2.5)] as Pt);
  const poly = [...edge(-pad, W + pad, top), ...edge(W + pad, -pad, bot)];
  const body = `<polygon points="${P(poly.map(([x, y]) => [x + 4, y + 4] as Pt))}" fill="${OUTLINE}"/>
    <polygon points="${P(poly)}" fill="${m}"/>${splatter(r, box, c, 30)}
    ${scribble(W, H, seeded(901), "circle", "#F3EEE2")}
    <polygon points="${P(poly)}" fill="none" stroke="${OUTLINE}" stroke-width="2"/>`;
  return { html: svg(box, body) + tx(text, strokeText("#fff", OUTLINE, 3)), transform: "rotate(2.5deg) scale(1.15)" };
};

/* Third universe: pop panels in blue. */
/** Up to two shards, cut the same way. The first carries halftone. noRed keeps the light and deep blues. */
export const popPanel = (r: Rand, text: string, noRed = false) => (box: Box): Pose => {
  const { W, H } = box;
  const top = H * 0.02, bot = H * 1.02, pad = H * 0.2, sl = -H * 0.38;
  const two = W > H * 1.3, cut = W * span(r, 0.42, 0.6);
  const j = () => span(r, -1, 1) * H * 0.04;
  const quads: Pt[][] = two
    ? [[[-pad, top + j()], [cut + sl / 2, top + j()], [cut - sl / 2, bot + j()], [-pad, bot + j()]],
       [[cut + sl / 2, top + j()], [W + pad, top + j()], [W + pad, bot + j()], [cut - sl / 2, bot + j()]]]
    : [[[-pad, top + j()], [W + pad, top + j()], [W + pad, bot + j()], [-pad, bot + j()]]];
  const pal = noRed ? [YEL, BLUE] : [RED, YEL, BLUE];
  const colors = [pal.splice(Math.floor(r() * pal.length), 1)[0], pal[Math.floor(r() * pal.length)]];
  const hull: Pt[] = [quads[0][0], quads[quads.length - 1][1], quads[quads.length - 1][2], quads[0][3]];
  let body = `<polygon points="${P(hull.map(([x, y]) => [x + 4, y + 4] as Pt))}" fill="${OUTLINE}"/>`;
  quads.forEach((q, i) => {
    body += `<polygon points="${P(q)}" fill="${colors[i]}"/>`;
    if (i === 0) body += halftone(q, DOT[colors[i]], 4.6);
  });
  if (two) body += `<polygon points="${P([[cut + sl / 2 - 5, top - 3], [cut + sl / 2 + 2, top - 3], [cut - sl / 2 - 1, bot + 3]])}" fill="${OUTLINE}"/>`;
  body += `<polygon points="${P(hull)}" fill="none" stroke="${OUTLINE}" stroke-width="2.2"/>`;
  let html = svg(box, body);
  quads.forEach((q, i) => {
    html += tx(text, `${colors[i] === YEL ? `color:${OUTLINE}` : strokeText("#fff", OUTLINE, 2.4)};${clipPoly(q)}`);
  });
  return { html, transform: `rotate(${px(span(r, -5, -3))}deg)` };
};

/** Burst card: a light-blue burst, blue halftone, and a hard offset. */
export const popBurst = (r: Rand, text: string) => (box: Box): Pose => {
  const { W, H } = box;
  const cx = W / 2, cy = H * 0.52, rx = W / 2 + H * 0.7, ry = H * 1.05, n = 13;
  const star: Pt[] = Array.from({ length: n * 2 }, (_, i) => {
    const a = (i / (n * 2)) * Math.PI * 2 - Math.PI / 2;
    const k = i % 2 ? span(r, 0.7, 0.78) : span(r, 1, 1.15);
    return [cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k];
  });
  const body = `<polygon points="${P(star.map(([x, y]) => [x + 5, y + 5] as Pt))}" fill="${OUTLINE}"/>
    <polygon points="${P(star)}" fill="${YEL}"/>${halftone(star, RED, 5, 0.35)}
    ${scribble(W, H, seeded(1201), "underline", INK_BLUE)}
    <polygon points="${P(star)}" fill="none" stroke="${OUTLINE}" stroke-width="2.4"/>`;
  return { html: svg(box, body) + tx(text, strokeText(OUTLINE, "#fff", 3)), transform: "rotate(-4deg) scale(1.25)" };
};

/* Climax: an impact card in the site's pale blue. */
export const climaxImpact = (r: Rand, text: string) => {
  const rays = Array.from({ length: 34 }, (_, i) => ({
    a: (i / 34) * Math.PI * 2 + span(r, -0.04, 0.04), l: span(r, 0.8, 1.2), w: span(r, 1.2, 2.4),
  }));
  return (k: number) => (box: Box): Pose => {
    const { W, H } = box;
    const padX = H * 0.45, top = -H * 0.15, bot = H * 1.15;
    const cx = W / 2, cy = H / 2, rx = W / 2 + padX + H * 0.5, ry = H * 1.2, reach = k ? 1.3 : 1;
    let ray = "";
    for (const s of rays) {
      const ux = Math.cos(s.a), uy = Math.sin(s.a);
      const ix = cx + ux * rx, iy = cy + uy * ry;
      const ox = cx + ux * rx * (1 + 0.55 * s.l * reach), oy = cy + uy * ry * (1 + 0.55 * s.l * reach);
      ray += `<polygon points="${P([[ix, iy], [ox - uy * s.w, oy + ux * s.w], [ox + uy * s.w, oy - ux * s.w]])}"/>`;
    }
    const rect: Pt[] = [[-padX, top], [W + padX, top], [W + padX, bot], [-padX, bot]];
    const body = `<g fill="${OUTLINE}">${ray}</g>
      <polygon points="${P(rect.map(([x, y]) => [x + 5, y + 5] as Pt))}" fill="${OUTLINE}"/>
      <polygon points="${P(rect)}" fill="var(--yellow)"/>${halftone(rect, "#1F3BFF", 5, 0.4)}
      ${scribble(W, H, seeded(2026), "circle", INK_BLUE)}
      <polygon points="${P(rect)}" fill="none" stroke="${OUTLINE}" stroke-width="2.5"/>`;
    return {
      html: svg(box, body) + tx(text, strokeText("var(--ink-on-yellow)", "#fff", 3)),
      transform: `rotate(-2.5deg) scale(${k ? 1.35 : 1.6})`,
    };
  };
};

/** Three universes echoing down a diagonal, smaller as they recede. */
export const climaxVerse = (text: string, ink: string) => ({ H }: Box): Pose => {
  const step = (k: number, inner: string) =>
    `<div class="vs-cam" style="transform:translate(${px(-k * H * 1.3)}px,${px(-k * H * 0.6)}px) scale(${px(1 - k * 0.06)})">${inner}</div>`;
  return {
    html: step(3, noirDouble(text, 2, ink).html)
      + step(2, tx(text, `color:${M}`))
      + step(1, tx(text, `color:transparent;-webkit-text-stroke:1.2px ${BLUE}`))
      + step(0, overprint(text, 3, ink).html),
    transform: "scale(1.3)",
  };
};

/* Panel glitch: several cameras. */
type Cell = { x: number; y: number; w: number; h: number };
export type CellOpts = { off?: number; plate?: number; invert?: number; pop?: number; empty?: number; zoomP?: number; zoomMax?: number };

/** Split like a comic page: keep halving the largest cell on its long side. */
function genCells(r: Rand, W: number, H: number, n: number): Cell[] {
  const cells: Cell[] = [{ x: 0, y: 0, w: W, h: H }];
  while (cells.length < n) {
    cells.sort((a, b) => b.w * b.h - a.w * a.h);
    const c = cells.shift()!, t = span(r, 0.3, 0.7);
    if (c.w / W >= c.h / H) cells.push({ ...c, w: c.w * t }, { ...c, x: c.x + c.w * t, w: c.w * (1 - t) });
    else cells.push({ ...c, h: c.h * t }, { ...c, y: c.y + c.h * t, h: c.h * (1 - t) });
  }
  return cells;
}

/**
 *  Each cell is another universe's rendering:
 *  invert = blue ink card, plate = one plate, pop = pale panel, ink = this universe.
 *  .vs-tape-* paints only the words. Cells keep a 1.5px gutter. content is the same text as HTML.
 */
export function cellsHTML(r: Rand, { W, H }: Box, n: number, o: CellOpts, content: string, ink: string) {
  let html = "";
  for (const c of genCells(r, W, H, n)) {
    const roll = r();
    const e = o.empty ?? 0, inv = e + (o.invert ?? 0), pl = inv + (o.plate ?? 0), pp = pl + (o.pop ?? 0);
    if (roll < e) continue;
    const mode = roll < inv ? "invert" : roll < pl ? "plate" : roll < pp ? "pop" : "ink";
    const z = r() < (o.zoomP ?? 0) ? span(r, 1.3, o.zoomMax ?? 2) : 1;
    const dx = span(r, -1, 1) * (o.off ?? 0), dy = span(r, -1, 1) * (o.off ?? 0) * 0.25;
    const g = 1.5;
    const clip = `clip-path:inset(${px(c.y + g)}px ${px(W - c.x - c.w + g)}px ${px(H - c.y - c.h + g)}px ${px(c.x + g)}px)`;
    const color = mode === "invert" ? "#fff" : mode === "plate" ? (r() < 0.5 ? C : M) : mode === "pop" ? OUTLINE : ink;
    // Tape sits on the words only, so an empty cell stays empty.
    const tape = mode === "invert" ? " vs-tape-invert" : mode === "pop" ? " vs-tape-pop" : "";
    html += `<div class="vs-cell" style="${clip}"><div class="vs-cam${tape}" style="color:${color};transform-origin:${px(c.x + c.w / 2)}px ${px(c.y + c.h / 2)}px;transform:translate(${px(dx)}px,${px(dy)}px) scale(${z.toFixed(2)})">${content}</div></div>`;
  }
  return html;
}

/** Universe to echo stroke color. */
export const ECHO_COLOR = { noir: GRAY, street: M, pop: BLUE } as const;