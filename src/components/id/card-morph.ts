// Drawing helpers for the ID card's "morph" skin (IdCard.astro, skin="morph"): a black card with a magenta
// halftone sky, pinwheel sparks and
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
