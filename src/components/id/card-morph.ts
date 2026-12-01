// Drawing helpers for the ID card's "morph" skin (IdCard.astro, skin="morph"): a black card with a magenta
// halftone sky, vines hanging into it, pinwheel sparks and
// a spiky star. Same 856 x 540 space as card-art.ts; nothing is random, so every build draws the same card.
import { H, W, rng } from './card-art'

const f = (n: number) => Math.round(n * 100) / 100

// halftone: one row of dots per band, each row its own dot size, shrinking to nothing by `fadeTo`. Drawn as
// a mask (white dots) so any fill can show through it. Rows alternate half a step, like a screened print.
export function halftoneRows(pitch: number, rmax: number, fadeTo: number) {
  const rows: { y: number; r: number; shift: number }[] = []
  for (let y = 0, i = 0; y < fadeTo; y += pitch, i++) {
    const t = 1 - y / fadeTo
    const r = rmax * Math.pow(t, 1.15)
    if (r < 0.3) break
    rows.push({ y, r: f(r), shift: i % 2 ? pitch / 2 : 0 })
  }
  return rows
}

// a leaf: a pointed oval, base at the origin, pointing along +x
const LEAF = 'M0 0Q5 -6.5 13 -1.2Q6 5.5 0 0Z'
// a heart-shaped leaf, for variety
const HEART = 'M0 0Q3 -8 9 -6Q13 -4 11 1Q8 6 0 0Z'

// vines: stems that hang from the top edge and sway, with leaves set alternately along them and a curl at
// the end. Returns one filled path (leaves) and one stroked path (stems).
export function vines(count: number, seed: number, minLen = 150, maxLen = 320) {
  const r = rng(seed)
  let stems = ''
  let leaves = ''
  for (let k = 0; k < count; k++) {
    const x0 = (W / count) * (k + 0.5) + (r() - 0.5) * 40
    const len = minLen + r() * (maxLen - minLen)
    const amp = 10 + r() * 22
    const freq = 1.4 + r() * 1.6
    const phase = r() * Math.PI * 2
    const at = (t: number): [number, number] => [x0 + amp * Math.sin(t * freq * Math.PI + phase), -8 + t * len]
    let p = ''
    for (let s = 0; s <= 60; s++) {
      const [x, y] = at(s / 60)
      p += `${s ? 'L' : 'M'}${f(x)} ${f(y)}`
    }
    // the curl at the tip
    const [ex, ey] = at(1)
    const cr = 5 + r() * 5
    const dir = r() > 0.5 ? 1 : -1
    p += `Q${f(ex + dir * cr * 1.6)} ${f(ey + cr * 0.6)} ${f(ex + dir * cr)} ${f(ey - cr * 0.8)}Q${f(ex)} ${f(ey - cr)} ${f(ex + dir * cr * 0.4)} ${f(ey - cr * 0.2)}`
    stems += `<path d="${p}"/>`
    // leaves, alternating sides, a little bigger towards the top
    const n = Math.floor(len / 24)
    for (let i = 1; i < n; i++) {
      const t = i / n
      const [x, y] = at(t)
      const [x2, y2] = at(t + 0.01)
      const tangent = (Math.atan2(y2 - y, x2 - x) * 180) / Math.PI
      const side = i % 2 ? 1 : -1
      const angle = tangent + side * (55 + r() * 30)
      const scale = (2.2 - t * 0.7) * (0.8 + r() * 0.5)
      leaves += `<path d="${r() > 0.7 ? HEART : LEAF}" transform="translate(${f(x)} ${f(y)}) rotate(${f(angle)}) scale(${f(scale)})"/>`
      if (r() > 0.82) leaves += `<circle cx="${f(x + side * 7)}" cy="${f(y + 4)}" r="${f(2 + r() * 1.6)}"/>`
    }
  }
  return { stems, leaves }
}

// a pinwheel spark: four blades, each swept a little round, like the throwing stars on the poster
export function spark(cx: number, cy: number, size: number) {
  let d = ''
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2
    const o: [number, number] = [cx + Math.cos(a) * size, cy + Math.sin(a) * size]
    const n: [number, number] = [cx + Math.cos(a + 0.6) * size * 0.28, cy + Math.sin(a + 0.6) * size * 0.28]
    const m: [number, number] = [cx + Math.cos(a - 0.35) * size * 0.2, cy + Math.sin(a - 0.35) * size * 0.2]
    d += `M${f(cx)} ${f(cy)}L${f(m[0])} ${f(m[1])}L${f(o[0])} ${f(o[1])}L${f(n[0])} ${f(n[1])}Z`
  }
  return d
}

// a spiky star: n long points with short ones between, centred on the origin
export function spikyStar(n: number, outer: number, inner: number, mid: number) {
  let d = ''
  for (let i = 0; i < n * 2; i++) {
    const a = (i * Math.PI) / n - Math.PI / 2
    const rr = i % 2 ? inner : i % 4 === 0 ? outer : mid
    d += `${i ? 'L' : 'M'}${f(Math.cos(a) * rr)} ${f(Math.sin(a) * rr)}`
  }
  return d + 'Z'
}

/* ---------- the lattice along the bottom ---------- */

type Pt = [number, number]
type Seg = [Pt, Pt, Pt] // a cubic: control 1, control 2, end

// a closed Catmull-Rom curve through the points, as cubic path data
function closedCurve(p: Pt[]) {
  const n = p.length
  let d = `M${f(p[0][0])} ${f(p[0][1])}`
  for (let i = 0; i < n; i++) {
    const p0 = p[(i - 1 + n) % n], p1 = p[i], p2 = p[(i + 1) % n], p3 = p[(i + 2) % n]
    d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`
  }
  return d + 'Z'
}

// an organic hole: a wobbly, slightly flattened loop, like the voids in bone or coral
function blob(cx: number, cy: number, R: number, r: () => number) {
  const a = r() * 6.28, b = r() * 6.28
  const pts: Pt[] = []
  for (let k = 0; k < 9; k++) {
    const t = (k / 9) * Math.PI * 2
    const rr = R * (1 + 0.16 * Math.sin(2 * t + a) + 0.09 * Math.sin(3 * t + b))
    pts.push([cx + Math.cos(t) * rr, cy + Math.sin(t) * rr * 0.78])
  }
  return pts
}

// the lattice: one mass along the bottom edge, symmetric about `axis`. Its top edge dips into scallops between
// small hooked thorns, and rises at the outer ends into tall horns that curl back towards the centre. Rounded
// holes are punched through it (drawn with evenodd), so it reads as an organic outline, not a solid band.
// `top(u)` is the edge's height at distance u from the axis.
export function lattice(axis: number, seed: number) {
  const r = rng(seed)
  const top = (u: number) => (u < 90 ? 470 + (u / 90) * 18 : u < 330 ? 488 : 488 - ((u - 330) / 130) * 10)
  const segs: Seg[] = []
  let cur: Pt = [axis, top(0)]
  const line = (to: Pt) => { segs.push([cur, to, to]); cur = to }
  const scallop = (to: Pt) => {
    const mx = (cur[0] + to[0]) / 2, my = Math.max(cur[1], to[1]) + 7
    segs.push([[cur[0] + (mx - cur[0]) * 0.6, my], [to[0] - (to[0] - mx) * 0.6, my], to]); cur = to
  }
  const thorn = (w: number, h: number, lean: number) => {
    const foot = cur
    const tip: Pt = [foot[0] + w / 2 - lean, foot[1] - h]
    const end: Pt = [foot[0] + w, top(foot[0] + w - axis)]
    segs.push([[foot[0] + w * 0.15, foot[1] - h * 0.55], [tip[0] - w * 0.1, tip[1] + h * 0.3], tip])
    segs.push([[tip[0] + w * 0.12, tip[1] + h * 0.42], [end[0] - w * 0.05, end[1] - h * 0.3], end])
    cur = end
  }
  // thorns along the edge (distance from the axis, width, height); the last two are the horns
  const THORNS: [number, number, number][] = [[34, 16, 14], [96, 18, 20], [158, 16, 15], [214, 20, 24], [276, 16, 16], [334, 22, 30], [386, 26, 52], [430, 40, 112]]
  for (const [u, w, h] of THORNS) {
    scallop([axis + u, top(u)])
    thorn(w, h, h * 0.42)
  }
  line([axis + 480, top(480)])
  // left half: the same segments mirrored and walked backwards
  const m = (p: Pt): Pt => [2 * axis - p[0], p[1]]
  const starts = [[axis, top(0)] as Pt, ...segs.map((s) => s[2])]
  let d = `M${f(m(cur)[0])} ${f(m(cur)[1])}`
  for (let i = segs.length - 1; i >= 0; i--) {
    const [c1, c2] = segs[i]
    const [a, b, c] = [m(c2), m(c1), m(starts[i])]
    d += `C${f(a[0])} ${f(a[1])} ${f(b[0])} ${f(b[1])} ${f(c[0])} ${f(c[1])}`
  }
  for (const [c1, c2, p] of segs) d += `C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(p[0])} ${f(p[1])}`
  d += `L${f(cur[0])} ${H + 10}L${f(m(cur)[0])} ${H + 10}Z`
  // holes: a row of big ones under the edge and smaller ones between and below them, mirrored, one on the axis
  // the holes are most of it: big voids under the edge with thin struts between, smaller ones tucked below
  // and between them, mirrored, with one on the axis
  const holes: string[] = [closedCurve(blob(axis, 512, 19, r))]
  const HOLES: [number, number, number][] = [
    [44, 514, 18], [90, 516, 20], [140, 518, 18], [190, 517, 21], [242, 518, 18], [292, 517, 20], [342, 514, 19], [394, 508, 17], [446, 500, 15],
    [22, 538, 8], [66, 540, 9], [115, 541, 9], [165, 541, 9], [216, 541, 9], [267, 541, 9], [317, 540, 9], [368, 538, 9], [420, 532, 8],
    [430, 452, 7], [440, 420, 5],
  ]
  for (const [u, y, R] of HOLES) {
    const pts = blob(axis + u, y + (r() - 0.5) * 3, R * (0.94 + r() * 0.12), r)
    holes.push(closedCurve(pts), closedCurve(pts.map(m).reverse()))
  }
  return { outline: d, holes: holes.join('') }
}
