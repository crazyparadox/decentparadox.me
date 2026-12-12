import { useEffect, useRef, type ReactNode } from 'react'

/* Writes the bio in three passes: notebook, pixel, blueprint. The pen is the sheet's. */

const NS = 'http://www.w3.org/2000/svg'
const EASE = 'cubic-bezier(0.2, 0.7, 0.2, 1)'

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

type Kind = 'line' | 'circle' | 'strike' | 'arrow' | 'doodle'

const shapes: Record<Kind, (w: number, h: number, pad: number, r: () => number) => string> = {
  circle(w, h, pad, r) {
    const cx = pad + w / 2, cy = pad + h / 2 + h * 0.04
    const pts: number[][] = []
    const n = 28, start = Math.PI * (0.95 + r() * 0.2)
    for (let i = 0; i <= n; i++) {
      const t = i / n
      const a = start + t * Math.PI * 2 * 1.35
      const grow = 1 + t * 0.06
      pts.push([
        cx + Math.cos(a) * (w / 2 + pad * 0.55) * grow * (1 + (r() - 0.5) * 0.05),
        cy + Math.sin(a) * (h / 2 + pad * 0.15) * grow * (1 + (r() - 0.5) * 0.08),
      ])
    }
    return through(pts)
  },
  line(w, h, pad, r) {
    const y = pad + h * 0.96
    const pts: number[][] = []
    for (let i = 0; i <= 5; i++) pts.push([pad - 2 + ((w + 4) * i) / 5, y + (r() - 0.5) * 3])
    for (let i = 5; i >= 1; i--) pts.push([pad - 2 + ((w + 4) * (i - 0.35)) / 5, y + 4 + (r() - 0.5) * 3])
    return through(pts)
  },
  strike(w, h, pad, r) {
    const y = pad + h * 0.55
    const pts: number[][] = []
    for (let i = 0; i <= 4; i++) pts.push([pad - 3 + ((w + 6) * i) / 4, y + (r() - 0.5) * 4])
    return through(pts)
  },
  arrow(w, h, _pad, r) {
    const y = h * 0.9
    const x1 = Math.max(8, w - 1)
    const shaft = through([[1, y + (r() - 0.5) * 1.4], [w * 0.45, y + 1.2], [x1, y]])
    const head = `M${(x1 - 7).toFixed(1)} ${(y - 4).toFixed(1)} L${x1.toFixed(1)} ${y.toFixed(1)} L${(x1 - 6).toFixed(1)} ${(y + 3.5).toFixed(1)}`
    return shaft + head
  },
  doodle(_w, _h, _pad, r) {
    const pts: number[][] = []
    for (let i = 0; i <= 16; i++) {
      const a = -0.6 + (i / 16) * Math.PI * 1.7
      pts.push([14 + Math.cos(a) * (9 + r() * 2), 14 + Math.sin(a) * (8 + r() * 2)])
    }
    return through(pts)
  },
}

const NOTES = {
  rockets: 'born and brought up near sriharikota, a barrier island in india known for its space centre.',
  sleeping: 'me, most weekends.',
  habit: 'starting a new project before finishing one.',
}

function tokens(text: string, keyAt: { n: number }) {
  const out: ReactNode[] = []
  for (const part of text.split(/(\s+)/)) {
    if (!part) continue
    if (!part.trim()) out.push(part)
    else out.push(<span key={keyAt.n++} className="ar-w">{part}</span>)
  }
  return out
}

function mark(text: string, kind: Kind, title?: string) {
  return (
    <span className="ar-mark" data-mark={kind} title={title}>
      <span className="ar-w">{text}</span>
    </span>
  )
}

function Copy() {
  const keyAt = { n: 0 }
  const words = (text: string) => tokens(text, keyAt)
  return (
    <>
      <p data-world="note">
        <span className="ar-margin" aria-hidden="true" />
        {words('grew up watching ')}
        {mark('rockets', 'line', NOTES.rockets)}
        {words(', so ')}
        <span className="ar-w ar-fix">ofc</span>
        {words(' i got curious about engineering.')}
      </p>
      <p data-world="term">
        <span className="ar-caret" aria-hidden="true" />
        {words("couldn't build rockets tho, so i started with computers. did cs + ai, and spent most weekends on ctfs, graphic designing, or ")}
        {mark('sleeping', 'circle', NOTES.sleeping)}
        {words('.')}
      </p>
      <p data-world="print">
        {words("now i do the same thing but with a salary. rn i'm trying to decorate my ")}
        {mark('room', 'arrow')}
        {words(' and break a ')}
        <span className="ar-climax" data-mark="circle" title={NOTES.habit}>bad habit.</span>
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
    const caret = el.querySelector<HTMLElement>('.ar-caret')
    let cancel = false
    let running = false
    let raf = 0
    let elapsed = 0
    let last = 0
    let cursor = 0
    let settled = false
    const jobs: { t: number; run: () => void }[] = []

    const ink = (node: Element, kind: Kind, animate: boolean) => {
      const host = node as HTMLElement
      host.querySelector(':scope > svg.dp-scribble')?.remove()
      const w = host.offsetWidth || 28
      const h = host.offsetHeight || 18
      const pad = kind === 'doodle' ? 2 : Math.max(6, Math.round(h * 0.18))
      const seed = [...(host.textContent || kind)].reduce((a, c) => a + c.charCodeAt(0), kind.length * 97)
      const svg = document.createElementNS(NS, 'svg')
      svg.setAttribute('class', 'dp-scribble')
      svg.setAttribute('aria-hidden', 'true')
      const bw = kind === 'doodle' ? 28 : w + pad * 2
      const bh = kind === 'doodle' ? 28 : h + pad * 2
      svg.setAttribute('width', `${bw}`)
      svg.setAttribute('height', `${bh}`)
      if (kind !== 'doodle') {
        svg.style.left = `${-pad}px`
        svg.style.top = `${kind === 'arrow' ? 0 : -pad}px`
      }
      const path = document.createElementNS(NS, 'path')
      path.setAttribute('d', shapes[kind](kind === 'doodle' ? 28 : w, kind === 'doodle' ? 28 : h, pad, rng(seed)))
      svg.append(path)
      host.append(svg)
      if (!animate) return
      const len = Math.ceil(path.getTotalLength()) + 2
      path.style.strokeDasharray = `${len}`
      path.style.strokeDashoffset = `${len}`
      const ms = Math.min(520, 180 + len * 0.7)
      requestAnimationFrame(() => {
        path.style.transition = `stroke-dashoffset ${ms}ms ${EASE}`
        path.style.strokeDashoffset = '0'
      })
    }

    const show = (word: HTMLElement) => {
      word.classList.add('is-on')
      const pen = word.closest<HTMLElement>('[data-mark]')
      if (pen && pen.dataset.mark) ink(pen, pen.dataset.mark as Kind, true)
      if (word.classList.contains('ar-fix')) {
        ink(word, 'strike', true)
        window.setTimeout(() => { if (!cancel) word.classList.add('is-clean') }, 720)
      }
      if (caret && word.closest('[data-world="term"]')) word.after(caret)
    }

    const quake = (pass: string) => {
      el.dataset.pass = pass
      el.classList.remove('is-quake', 'is-tear')
      void el.offsetWidth
      el.classList.add('is-quake')
      if (pass === 'term') el.classList.add('is-tear')
    }

    const arm = () => {
      if (cancel || settled) return
      const note = [...el.querySelectorAll<HTMLElement>('[data-world="note"] .ar-w')]
      const term = [...el.querySelectorAll<HTMLElement>('[data-world="term"] .ar-w')]
      const print = [...el.querySelectorAll<HTMLElement>('[data-world="print"] .ar-w')]
      const climax = el.querySelector<HTMLElement>('.ar-climax')
      const margin = el.querySelector<HTMLElement>('.ar-margin')
      let t = 60
      const at = (ms: number, run: () => void) => jobs.push({ t: ms, run })
      at(0, () => { el.dataset.pass = 'note'; if (margin) ink(margin, 'doodle', true) })
      for (const word of note) {
        const when = t
        at(when, () => show(word))
        const breathe = word.classList.contains('ar-fix') ? 760 : /[.]$/.test(word.textContent || '') ? 200 : /[,]$/.test(word.textContent || '') ? 90 : 0
        t += (word.classList.contains('ar-fix') ? 70 : 108) + breathe
      }
      at(t, () => quake('term'))
      t += 320
      for (const word of term) {
        at(t, () => show(word))
        t += /[.]$/.test(word.textContent || '') ? 150 : 54
      }
      at(t, () => quake('print'))
      t += 300
      for (const word of print) {
        at(t, () => show(word))
        t += /[.]$/.test(word.textContent || '') ? 160 : 76
      }
      t += 240
      at(t, () => {
        climax?.classList.add('is-on')
        if (climax) ink(climax, 'circle', true)
      })
      t += 620
      at(t, () => {
        el.dataset.pass = 'rest'
        el.classList.remove('is-quake', 'is-tear')
        settled = true
        running = false
      })
    }

    const step = (now: number) => {
      if (!running || cancel) return
      elapsed += now - last
      last = now
      while (cursor < jobs.length && jobs[cursor].t <= elapsed) jobs[cursor++].run()
      if (cursor < jobs.length && running) raf = requestAnimationFrame(step)
    }
    const play = () => {
      if (settled || cancel) return
      if (!jobs.length) arm()
      running = true
      last = performance.now()
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(step)
    }
    const pause = () => {
      running = false
      cancelAnimationFrame(raf)
    }

    const paintStill = () => {
      el.dataset.pass = 'static'
      el.querySelectorAll('.ar-w').forEach((word) => word.classList.add('is-on'))
      el.querySelector('.ar-climax')?.classList.add('is-on')
      el.querySelectorAll<HTMLElement>('[data-mark]').forEach((node) => ink(node, node.dataset.mark as Kind, false))
      const margin = el.querySelector<HTMLElement>('.ar-margin')
      if (margin) ink(margin, 'doodle', false)
      settled = true
    }

    let io: IntersectionObserver | undefined
    const ready = () => {
      if (cancel) return
      if (reduce) { paintStill(); return }
      io = new IntersectionObserver(([entry]) => {
        if (!entry) return
        if (entry.isIntersecting) play()
        else pause()
      }, { threshold: 0.2 })
      io.observe(el)
    }

    document.fonts.ready.then(() => requestAnimationFrame(ready))

    const onHover = (event: PointerEvent) => {
      if (el.dataset.pass !== 'rest') return
      const word = (event.target as HTMLElement).closest?.('.ar-w, .ar-climax') as HTMLElement | null
      if (!word || word.classList.contains('is-glitch')) return
      word.classList.add('is-glitch')
      window.setTimeout(() => word.classList.remove('is-glitch'), 240)
    }
    el.addEventListener('pointerover', onHover)

    return () => {
      cancel = true
      running = false
      cancelAnimationFrame(raf)
      io?.disconnect()
      el.removeEventListener('pointerover', onHover)
    }
  }, [])

  return (
    <div ref={root} className="ar">
      <Copy />
      <p className="ar-notes">
        rockets, {NOTES.rockets} sleeping, {NOTES.sleeping} a bad habit, {NOTES.habit}
      </p>
      <noscript>
        <style>{'.ar .ar-w,.ar .ar-climax{opacity:1!important}'}</style>
      </noscript>
    </div>
  )
}
