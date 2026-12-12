import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'

/* Same pen as the sheet scribbles: a seeded wobble, drawn with a dash offset. */

const NS = 'http://www.w3.org/2000/svg'
const EASE = 'cubic-bezier(0.3, 0.6, 0.2, 1)'

const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const through = (p: number[][]) => {
  let d = `M${p[0][0].toFixed(1)} ${p[0][1].toFixed(1)}`
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], e = p[Math.min(p.length - 1, i + 2)]
    d += ` C${(b[0] + (c[0] - a[0]) / 6).toFixed(1)} ${(b[1] + (c[1] - a[1]) / 6).toFixed(1)}, ${(c[0] - (e[0] - b[0]) / 6).toFixed(1)} ${(c[1] - (e[1] - b[1]) / 6).toFixed(1)}, ${c[0].toFixed(1)} ${c[1].toFixed(1)}`
  }
  return d
}

const shapes = {
  circle(w: number, h: number, pad: number, r: () => number) {
    const cx = pad + w / 2, cy = pad + h / 2 + h * 0.04
    const pts: number[][] = []
    const n = 30, start = Math.PI * (0.95 + r() * 0.2)
    for (let i = 0; i <= n; i++) {
      const t = i / n
      const a = start + t * Math.PI * 2 * 1.42
      const grow = 1 + t * 0.07
      const rx = (w / 2 + pad * 0.72) * grow * (1 + (r() - 0.5) * 0.05)
      const ry = (h / 2 + pad * 0.1) * grow * (1 + (r() - 0.5) * 0.1)
      pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry])
    }
    return through(pts)
  },
  underline(w: number, h: number, pad: number, r: () => number) {
    const y = pad + h * 0.98, pts: number[][] = []
    for (let i = 0; i <= 5; i++) pts.push([pad - 4 + ((w + 8) * i) / 5, y + (r() - 0.5) * 4])
    for (let i = 5; i >= 1; i--) pts.push([pad - 4 + ((w + 8) * (i - 0.4)) / 5, y + 5 + (r() - 0.5) * 4])
    return through(pts)
  },
}

const NOTES = {
  rockets: 'born and brought up near sriharikota, a barrier island in india known for its space centre.',
  sleeping: 'me, most weekends.',
  habit: 'starting a new project before finishing one.',
}

function words(text: string, start: number) {
  const nodes: ReactNode[] = []
  let i = start
  for (const part of text.split(/(\s+)/)) {
    if (!part) continue
    if (!part.trim()) {
      nodes.push(part)
      continue
    }
    nodes.push(
      <span key={i} className="ar-w" style={{ '--i': i } as CSSProperties}>
        {part}
      </span>,
    )
    i++
  }
  return { nodes, next: i }
}

function Copy() {
  let n = 0
  const take = (text: string) => {
    const bit = words(text, n)
    n = bit.next
    return bit.nodes
  }
  const marked = (text: string, kind: 'underline' | 'circle', title: string, hand = false) => {
    const bit = words(text, n)
    const last = bit.next - 1
    n = bit.next
    return (
      <span className={hand ? 'ar-mark ar-hand' : 'ar-mark'} data-mark={kind} data-i={last} title={title}>
        {bit.nodes}
      </span>
    )
  }

  return (
    <>
      <p className="dp-body">
        {take('grew up watching ')}
        {marked('rockets', 'underline', NOTES.rockets)}
        {take(', so ofc i got curious about engineering.')}
      </p>
      <p className="dp-body">
        {take("couldn't build rockets tho, so i started with computers. did cs + ai, and spent most weekends on ctfs, graphic designing, or ")}
        {marked('sleeping', 'circle', NOTES.sleeping)}
        {take('.')}
      </p>
      <p className="dp-body">
        {take("now i do the same thing but with a salary. rn i'm trying to decorate my room and break a ")}
        {marked('bad habit.', 'circle', NOTES.habit, true)}
      </p>
    </>
  )
}

export default function AboutReveal() {
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = root.current
    if (!el) return
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    let cancel = false
    let settled = false
    let played = false
    let width = 0
    let io: IntersectionObserver | undefined
    let timer = 0

    const draw = (animate: boolean) => {
      el.querySelectorAll<HTMLElement>('[data-mark]').forEach((mark) => {
        const kind = mark.dataset.mark === 'circle' ? 'circle' : 'underline'
        mark.querySelector(':scope > svg.dp-scribble')?.remove()
        const w = mark.offsetWidth
        const h = mark.offsetHeight
        if (!w || !h) return
        const pad = Math.max(8, Math.round(h * 0.22))
        const seed = [...(mark.textContent || kind)].reduce((a, c) => a + c.charCodeAt(0), kind.length * 97)
        const svg = document.createElementNS(NS, 'svg')
        svg.setAttribute('class', 'dp-scribble')
        svg.setAttribute('aria-hidden', 'true')
        svg.setAttribute('width', `${w + pad * 2}`)
        svg.setAttribute('height', `${h + pad * 2}`)
        svg.style.left = `${-pad}px`
        svg.style.top = `${-pad}px`
        const path = document.createElementNS(NS, 'path')
        path.setAttribute('d', shapes[kind](w, h, pad, rng(seed)))
        svg.append(path)
        mark.append(svg)
        if (!animate) return
        const len = Math.ceil(path.getTotalLength()) + 2
        path.style.strokeDasharray = `${len}`
        path.style.strokeDashoffset = `${len}`
        const index = Number(mark.dataset.i || 0)
        const ms = Math.min(640, 260 + path.getTotalLength() * 0.85)
        path.dataset.ms = String(Math.round(ms))
        path.dataset.delay = String(index * 32 + 240)
      })
    }

    const play = () => {
      if (played || cancel) return
      played = true
      el.dataset.ready = 'play'
      el.querySelectorAll<SVGPathElement>('.dp-scribble path').forEach((path) => {
        path.style.transition = `stroke-dashoffset ${path.dataset.ms}ms ${EASE} ${path.dataset.delay}ms`
        path.style.strokeDashoffset = '0'
      })
    }

    const settle = () => {
      if (cancel) return
      draw(!reduce)
      settled = true
      width = el.clientWidth
      if (reduce) {
        el.dataset.ready = 'static'
        played = true
        return
      }
      io = new IntersectionObserver(
        ([entry]) => {
          if (!entry?.isIntersecting) return
          io?.disconnect()
          play()
        },
        { threshold: 0.3 },
      )
      io.observe(el)
    }

    document.fonts.ready.then(() => requestAnimationFrame(settle))

    const ro = new ResizeObserver(() => {
      if (!settled) return
      const next = el.clientWidth
      if (Math.abs(next - width) < 8) return
      width = next
      clearTimeout(timer)
      timer = window.setTimeout(() => {
        if (cancel) return
        // A real measure change only. Redrawing mid-pass would finish the strokes early.
        draw(!played && !reduce)
        if (!played || reduce) return
        el.querySelectorAll<SVGPathElement>('.dp-scribble path').forEach((path) => {
          path.style.transition = 'none'
          path.style.strokeDashoffset = '0'
        })
      }, 160)
    })
    ro.observe(el)

    return () => {
      cancel = true
      clearTimeout(timer)
      io?.disconnect()
      ro.disconnect()
    }
  }, [])

  return (
    <div ref={root} className="ar">
      <Copy />
      <p className="ar-notes">
        rockets, {NOTES.rockets} sleeping, {NOTES.sleeping} a bad habit, {NOTES.habit}
      </p>
      <noscript>
        <style>{'.ar .ar-w{opacity:1!important;filter:none!important}'}</style>
      </noscript>
    </div>
  )
}
