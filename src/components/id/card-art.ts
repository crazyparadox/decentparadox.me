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

// a block drawn the way the reference hologram draws them: the same outline repeated a little higher
// each time, so the block reads as a stack of thin printed lines
export function isoBlock(cx: number, cy: number, s: number, layers: number, gap = 3.2) {
  const rh = (y: number) => `M${f(cx)} ${f(y - s / 2)}L${f(cx + s)} ${f(y)}L${f(cx)} ${f(y + s / 2)}L${f(cx - s)} ${f(y)}Z`
  let p = ''
  for (let k = 0; k < layers; k++) p += rh(cy - k * gap)
  const top = cy - (layers - 1) * gap
  // the three upright edges you would see
  p += `M${f(cx - s)} ${f(cy)}V${f(top)}M${f(cx + s)} ${f(cy)}V${f(top)}M${f(cx)} ${f(cy + s / 2)}V${f(top + s / 2)}`
  return { lines: p, top: rh(top) }
}

// the logomark, extruded: n copies of its outline, each nudged up and to the right
export function extrudedMark(x: number, y: number, scale: number, rotate: number, n: number, step: number) {
  let back = ''
  for (let i = n - 1; i > 0; i--) {
    back += `<g transform="translate(${f(i * step)} ${f(-i * step)})" opacity="${f(0.35 + (0.5 * (n - i)) / n)}"><path d="${MARK_HOOK}"/><path d="${MARK_DOT}"/></g>`
  }
  return {
    transform: `translate(${x} ${y}) rotate(${rotate}) scale(${scale})`,
    back,
    face: `<path d="${MARK_HOOK}"/><path d="${MARK_DOT}"/>`,
  }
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

/* ---------- entry stamps ---------- */

export type Stamp = {
  shape: 'circle' | 'hex' | 'rect' | 'oval' | 'shield' | 'diamond' | 'ticket'
  top: string
  bottom?: string
  mid?: string
  glyph?: keyof typeof GLYPHS
  ink: string
  x: number
  y: number
  r: number // its turn on the page, in degrees
  size?: number
}

// small line drawings in a 24 x 24 box, drawn with the stamp's ink
const GLYPHS = {
  rocket: '<path d="M12 2c3 2.5 4.5 6 4.5 10.5L15 17H9l-1.5-4.5C7.5 8 9 4.5 12 2Z"/><circle cx="12" cy="9" r="1.8"/><path d="M8 13l-3 3 .5 3 2.5-2M16 13l3 3-.5 3-2.5-2M10.5 17.5 12 22l1.5-4.5"/>',
  flag: '<path d="M6 22V3M6 4h11l-2.5 4L17 12H6"/><path d="M9 7.5l1.5 1.5L13 6.5"/>',
  prompt: '<rect x="2.5" y="4" width="19" height="16" rx="2"/><path d="M6 9.5l3 2.5-3 2.5M11 15h6"/>',
  chat: '<path d="M4 5h16v10H10l-4 4v-4H4Z"/><path d="M8 9h8M8 12h5"/>',
  eye: '<path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="3.2"/><circle cx="12" cy="12" r="1" />',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/>',
  spark: '<path d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2Z"/>',
  people: '<circle cx="8" cy="8" r="3"/><circle cx="16.5" cy="9" r="2.5"/><path d="M2.5 20c.5-4 2.8-6 5.5-6s5 2 5.5 6M13.5 15.2c.9-.8 1.9-1.2 3-1.2 2.4 0 4.2 1.8 4.6 5"/>',
} as const

function ring(id: string, r: number, text: string, size: number, top: boolean) {
  // top arcs run left to right over the circle; bottom ones run left to right under it, so both read upright
  const d = top ? `M${-r} 0A${r} ${r} 0 0 1 ${r} 0` : `M${-r} 0A${r} ${r} 0 0 0 ${r} 0`
  return `<path id="${id}" d="${d}" fill="none" stroke="none"/><text class="idc-stamp__ring" font-size="${size}" text-anchor="middle"${top ? '' : ` dominant-baseline="hanging"`}><textPath href="#${id}" startOffset="50%">${text}</textPath></text>`
}

const glyph = (g: keyof typeof GLYPHS | undefined, x: number, y: number, s: number) =>
  g ? `<g transform="translate(${f(x - s / 2)} ${f(y - s / 2)}) scale(${f(s / 24)})" fill="none" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${GLYPHS[g]}</g>` : ''

export function stamp(st: Stamp, i: number) {
  const id = `idc-st${i}`
  const s = st.size ?? 1
  let body = ''
  switch (st.shape) {
    case 'circle':
      body = `<circle r="50" stroke-width="3.6"/><circle r="45.5" stroke-width="1.3"/><circle r="29" stroke-width="1.1" stroke-dasharray="2.2 2.2"/>
        ${ring(id + 't', 37, st.top, 10.5, true)}${st.bottom ? ring(id + 'b', 37, st.bottom, 7.4, false) : ''}
        <path d="M-47 0h4M43 0h4" stroke-width="1.4"/>
        ${glyph(st.glyph, 0, st.mid ? -6 : 0, 26)}${st.mid ? `<text class="idc-stamp__mid" y="17" font-size="7.6" text-anchor="middle">${st.mid}</text>` : ''}`
      break
    case 'hex': {
      const hex = (r: number) => Array.from({ length: 6 }, (_, k) => `${f(r * Math.cos((Math.PI / 3) * k))} ${f(r * Math.sin((Math.PI / 3) * k))}`).join(' L')
      body = `<path d="M${hex(50)}Z" stroke-width="3.6"/><path d="M${hex(44)}Z" stroke-width="1.3"/>
        ${glyph(st.glyph, 0, -16, 22)}
        <text class="idc-stamp__big" y="13" font-size="19" text-anchor="middle">${st.top}</text>
        ${st.bottom ? `<text class="idc-stamp__mid" y="28" font-size="6.2" text-anchor="middle">${st.bottom}</text>` : ''}`
      break
    }
    case 'rect':
      body = `<rect x="-58" y="-34" width="116" height="68" rx="5" stroke-width="3.6"/><rect x="-53" y="-29" width="106" height="58" rx="2.5" stroke-width="1.3"/>
        <text class="idc-stamp__mid" y="-15" font-size="7.4" text-anchor="middle">${st.mid ?? ''}</text>
        <text class="idc-stamp__big" y="9" font-size="23" text-anchor="middle">${st.top}</text>
        <path d="M-44 15h88" stroke-width="1.3"/>
        ${st.bottom ? `<text class="idc-stamp__mid" y="25" font-size="7" text-anchor="middle">${st.bottom}</text>` : ''}`
      break
    case 'oval':
      body = `<ellipse rx="58" ry="38" stroke-width="3.6"/><ellipse rx="52" ry="32.5" stroke-width="1.3" stroke-dasharray="3 1.6"/>
        ${glyph(st.glyph, -36, 0, 20)}
        <text class="idc-stamp__big" x="12" y="4" font-size="16" text-anchor="middle">${st.top}</text>
        ${st.bottom ? `<text class="idc-stamp__mid" x="12" y="17" font-size="6.6" text-anchor="middle">${st.bottom}</text>` : ''}`
      break
    case 'shield':
      body = `<path d="M-42 -46H42V4C42 30 22 44 0 54C-22 44-42 30-42 4Z" stroke-width="3.6"/><path d="M-36 -40H36V3C36 25 19 37 0 46C-19 37-36 25-36 3Z" stroke-width="1.3"/>
        <text class="idc-stamp__mid" y="-27" font-size="7.4" text-anchor="middle">${st.mid ?? ''}</text>
        ${glyph(st.glyph, 0, -6, 22)}
        <text class="idc-stamp__big" y="22" font-size="12" text-anchor="middle">${st.top}</text>
        ${st.bottom ? `<text class="idc-stamp__mid" y="33" font-size="6.6" text-anchor="middle">${st.bottom}</text>` : ''}`
      break
    case 'diamond':
      body = `<path d="M0 -56L56 0L0 56L-56 0Z" stroke-width="3.6"/><path d="M0 -49L49 0L0 49L-49 0Z" stroke-width="1.3"/>
        ${glyph(st.glyph, 0, -22, 18)}
        <text class="idc-stamp__big" y="7" font-size="24" text-anchor="middle">${st.top}</text>
        ${st.bottom ? `<text class="idc-stamp__mid" y="21" font-size="7" text-anchor="middle">${st.bottom}</text>` : ''}`
      break
    case 'ticket':
      // a rectangle with bitten corners, like a boarding-pass stub
      body = `<path d="M-50 -30h100a8 8 0 0 0 8 8v44a8 8 0 0 0-8 8h-100a8 8 0 0 0-8-8v-44a8 8 0 0 0 8-8Z" stroke-width="3.6"/>
        <path d="M-30 -30v60" stroke-width="1.3" stroke-dasharray="2 2"/>
        <g transform="translate(-44 0) rotate(-90)"><text class="idc-stamp__mid" font-size="7" text-anchor="middle" dominant-baseline="middle">${st.mid ?? ''}</text></g>
        <text class="idc-stamp__big" x="12" y="3" font-size="19" text-anchor="middle">${st.top}</text>
        ${st.bottom ? `<text class="idc-stamp__mid" x="12" y="17" font-size="7" text-anchor="middle">${st.bottom}</text>` : ''}`
      break
  }
  return `<g class="idc-stamp" transform="translate(${st.x} ${st.y}) rotate(${st.r}) scale(${s})" stroke="${st.ink}" fill="none" color="${st.ink}" filter="url(#idc-ink-${i % 3})">${body}</g>`
}
