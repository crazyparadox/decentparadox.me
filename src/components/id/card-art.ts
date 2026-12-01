// Drawing helpers for the ID card (IdCard.astro). Everything here returns SVG markup in the card's own
// 856 x 540 drawing, which is the ID-1 card size (85.6 x 54 mm) at ten units to the millimetre.
// Nothing is random: every pattern is worked out from fixed numbers, so the card is the same on every build.
import { MARK_DOT, MARK_HOOK } from '../sheet/mark-paths'

export const W = 856
export const H = 540

const f = (n: number) => Math.round(n * 100) / 100

/* ---------- security printing ---------- */

// guilloche rosette: an epitrochoid (a small wheel rolling around a large one), as on banknotes
export function rosette(cx: number, cy: number, R: number, r: number, d: number, turn = 0, steps = 1400) {
  const k = (R + r) / r
  let p = ''
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2
    const x = (R + r) * Math.cos(t) - d * Math.cos(k * t)
    const y = (R + r) * Math.sin(t) - d * Math.sin(k * t)
    const c = Math.cos(turn), s = Math.sin(turn)
    p += `${i ? 'L' : 'M'}${f(cx + x * c - y * s)} ${f(cy + x * s + y * c)}`
  }
  return p + 'Z'
}

// a bundle of sine lines, the wavy band printed under the text on cards and notes
export function waves(x0: number, x1: number, y0: number, lines: number, gap: number, amp: number, len: number) {
  let out = ''
  for (let j = 0; j < lines; j++) {
    let p = ''
    for (let x = x0; x <= x1; x += 4) {
      const y = y0 + j * gap + amp * Math.sin(x / len + j * 0.38) + (amp / 3) * Math.sin(x / (len * 0.37) - j * 0.2)
      p += `${x === x0 ? 'M' : 'L'}${f(x)} ${f(y)}`
    }
    out += `<path d="${p}"/>`
  }
  return out
}

export const markPaths = `<path d="${MARK_HOOK}"/><path d="${MARK_DOT}"/>`

/* ---------- machine readable zone (ICAO 9303, TD1: three lines of thirty) ---------- */

const value = (c: string) => (c === '<' ? 0 : /\d/.test(c) ? +c : c.charCodeAt(0) - 55)
export const check = (s: string) => String([...s].reduce((sum, c, i) => sum + value(c) * [7, 3, 1][i % 3], 0) % 10)
const pad = (s: string, n: number) => (s + '<'.repeat(n)).slice(0, n)

export function mrz(o: { doc: string; nation: string; surname: string; given: string; expiry: string }) {
  const doc = pad(o.doc, 9)
  const l1 = `I<${o.nation}${doc}${check(doc)}${'<'.repeat(15)}`
  // birth date and sex are left as filler: the card does not say them
  const birth = '<<<<<<'
  const head = `${birth}${check(birth)}<${o.expiry}${check(o.expiry)}${o.nation}${'<'.repeat(11)}`
  const composite = check(l1.slice(5, 30) + head.slice(0, 7) + head.slice(8, 15) + head.slice(18, 29))
  const l2 = head + composite
  const l3 = pad(`${o.surname}<<${o.given}`.replace(/ /g, '<'), 30)
  return [l1, l2, l3]
}

/* ---------- fibres, perforation, chip ---------- */

// a small seeded random source, so the fibres land in the same places on every build
export function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// security fibres: short coloured threads set into the card stock
export function fibres(n: number, seed: number) {
  const r = rng(seed)
  const inks = ['#ff5fa8', '#2fc3e6', '#f2c230', '#8a76ff']
  return Array.from({ length: n }, () => {
    const x = 20 + r() * (W - 40), y = 20 + r() * (H - 40)
    const a = r() * Math.PI * 2, len = 8 + r() * 16, bend = (r() - 0.5) * 10
    const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len
    const cx = (x + x2) / 2 - Math.sin(a) * bend, cy = (y + y2) / 2 + Math.cos(a) * bend
    return { d: `M${f(x)} ${f(y)}Q${f(cx)} ${f(cy)} ${f(x2)} ${f(y2)}`, ink: inks[Math.floor(r() * inks.length)] }
  })
}

// laser perforation: the card number punched through as a 5 x 7 dot font
const DOTS: Record<string, string[]> = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
}
export function perforation(text: string, pitch: number) {
  const holes: { x: number; y: number }[] = []
  ;[...text].forEach((ch, k) =>
    (DOTS[ch] || []).forEach((row, y) => [...row].forEach((on, x) => on === '1' && holes.push({ x: (k * 6 + x) * pitch, y: y * pitch }))),
  )
  return holes
}

// an eight-contact chip, drawn at the origin, w x h
export function chip(w: number, h: number) {
  const cx = w / 2, c1 = w * 0.33, c2 = w * 0.67
  return `<rect width="${w}" height="${h}" rx="8" fill="url(#idc-gold)" stroke="#a07c2c" stroke-width="1"/>
    <g fill="none" stroke="#8a6a24" stroke-width="1.1" stroke-linecap="round" opacity="0.85">
      <path d="M${f(c1)} 0V${h}M${f(c2)} 0V${h}"/>
      <path d="M0 ${f(h * 0.33)}H${f(c1)}M0 ${f(h * 0.67)}H${f(c1)}M${f(c2)} ${f(h * 0.33)}H${w}M${f(c2)} ${f(h * 0.67)}H${w}"/>
      <rect x="${f(c1 + 5)}" y="${f(h * 0.2)}" width="${f(c2 - c1 - 10)}" height="${f(h * 0.6)}" rx="5"/>
      <path d="M${f(cx)} 0V${f(h * 0.2)}M${f(cx)} ${f(h * 0.8)}V${h}"/>
    </g>
    <rect x="1.5" y="1.5" width="${w - 3}" height="${f(h * 0.45)}" rx="7" fill="#fff" opacity="0.18"/>`
}

/* ---------- ribbons ---------- */

type P = [number, number]
// a twisting ribbon along a cubic curve: n lines spread across its width, the width swinging through
// zero as it twists, so the bundle pinches and flips like printed ribbon guilloche
export function ribbon(p0: P, c1: P, c2: P, p3: P, n: number, width: number, twists: number, steps = 90) {
  const at = (t: number, i: 0 | 1) => {
    const u = 1 - t
    return u * u * u * p0[i] + 3 * u * u * t * c1[i] + 3 * u * t * t * c2[i] + t * t * t * p3[i]
  }
  const tan = (t: number, i: 0 | 1) => {
    const u = 1 - t
    return 3 * u * u * (c1[i] - p0[i]) + 6 * u * t * (c2[i] - c1[i]) + 3 * t * t * (p3[i] - c2[i])
  }
  let d = ''
  for (let j = 0; j < n; j++) {
    const k = j / (n - 1) - 0.5
    for (let s = 0; s <= steps; s++) {
      const t = s / steps
      const tx = tan(t, 0), ty = tan(t, 1), len = Math.hypot(tx, ty) || 1
      const w = width * Math.cos(Math.PI * twists * t) * (0.55 + 0.45 * Math.sin(Math.PI * t))
      d += `${s ? 'L' : 'M'}${f(at(t, 0) - (ty / len) * k * w)} ${f(at(t, 1) + (tx / len) * k * w)}`
    }
  }
  return d
}

/* ---------- extruded shapes ---------- */

// the outline of a shape centred on (cx, cy), for the stacked-line blocks
type Outline = (cx: number, cy: number) => string
export const SHAPES = {
  // flat ellipse: a cylinder once stacked
  disc: (rx: number, ry: number): Outline => (cx, cy) =>
    `M${f(cx - rx)} ${f(cy)}A${rx} ${ry} 0 1 0 ${f(cx + rx)} ${f(cy)}A${rx} ${ry} 0 1 0 ${f(cx - rx)} ${f(cy)}Z`,
  // ring: an ellipse with a hole, filled even-odd
  ring: (rx: number, ry: number, t: number): Outline => (cx, cy) =>
    SHAPES.disc(rx, ry)(cx, cy) + SHAPES.disc(rx * t, ry * t)(cx, cy),
}

// stack an outline: the same shape repeated a little higher each time, the top one solid
export function extrude(shape: Outline, cx: number, cy: number, layers: number, gap = 3) {
  let lines = ''
  for (let k = 0; k < layers - 1; k++) lines += shape(cx, cy - k * gap)
  return { lines, top: shape(cx, cy - (layers - 1) * gap) }
}
