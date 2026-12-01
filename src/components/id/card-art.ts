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

export const markPaths = `<path d="${MARK_HOOK}"/><path d="${MARK_DOT}"/>`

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

/* ---------- the pattern ---------- */

type P = [number, number]
// stacked bands: `lines` parallel lines that follow one route with rounded turns, the way a ribbon of
// traces runs through the gaps of a board. The route is drawn as a centreline (straight runs, quadratic
// corners of radius r), then every line is that centreline pushed sideways along its normal.
export function band(route: P[], r: number, lines: number, gap: number) {
  const pts: P[] = []
  const push = (p: P) => pts.push(p)
  const lerp = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
  const unit = (a: P, b: P): P => { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l] }
  let from = route[0]
  for (let i = 1; i < route.length; i++) {
    const v = route[i]
    const last = i === route.length - 1
    const dIn = unit(route[i - 1], v)
    const a: P = last ? v : [v[0] - dIn[0] * r, v[1] - dIn[1] * r]
    const run = Math.hypot(a[0] - from[0], a[1] - from[1])
    const n = Math.max(1, Math.ceil(run / 4))
    for (let k = 0; k < n; k++) push(lerp(from, a, k / n))
    if (last) { push(v); break }
    const dOut = unit(v, route[i + 1])
    const b: P = [v[0] + dOut[0] * r, v[1] + dOut[1] * r]
    for (let k = 0; k < 24; k++) {
      const t = k / 24
      push([(1 - t) ** 2 * a[0] + 2 * (1 - t) * t * v[0] + t * t * b[0], (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * v[1] + t * t * b[1]])
    }
    from = b
  }
  let out = ''
  for (let j = 0; j < lines; j++) {
    const off = (j - (lines - 1) / 2) * gap
    let p = ''
    for (let i = 0; i < pts.length; i++) {
      const [ax, ay] = pts[Math.max(0, i - 1)]
      const [bx, by] = pts[Math.min(pts.length - 1, i + 1)]
      const l = Math.hypot(bx - ax, by - ay) || 1
      const x = pts[i][0] - ((by - ay) / l) * off
      const y = pts[i][1] + ((bx - ax) / l) * off
      p += `${i ? 'L' : 'M'}${f(x)} ${f(y)}`
    }
    out += `<path d="${p}"/>`
  }
  return out
}
