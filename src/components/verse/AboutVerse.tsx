import { useEffect, useRef, useState } from 'react'
import { clampedDpr } from './kernel/gl/gl-utils'
import { tokenizeWords } from './vault/token-stream/TokenStream'
import {
  mountVerse,
  type VerseHandle,
  type VerseScript,
} from './vault/verse-reveal/verse-engine'
import type { PortraitSpec } from './vault/verse-reveal/verse-portrait'
import { VERSE_CSS } from './vault/verse-reveal/verse-css'

/* Function words only echo. Stressed words are the ones the old about tips marked. */
const LIGHT = new Set([
  'a', 'an', 'and', 'at', 'by', 'for', 'from', 'in', 'is', 'it', 'its', 'of',
  'on', 'one', 'the', 'to', 'with', 'so', 'or', 'my', 'but', 'did', 'rn', 'i', 'most',
])
const BURSTS = new Set(['rockets,', 'ctfs,', 'designing,', 'sleeping.', 'room'])
const strip = (t: string) => t.toLowerCase().replace(/[.,:’']$/, '')

const SCRIPT: VerseScript = {
  universe: (el) =>
    el.closest('.vr-street') ? 'street' : el.closest('.vr-pop') ? 'pop' : 'noir',
  light: (t) => LIGHT.has(strip(t)),
  burst: (t) => BURSTS.has(t.toLowerCase()),
  climax: ['bad', 'habit.'],
  motifs: [{ phrase: 'bad habit.', kind: 'climax' }],
}

/* Second plate set, still in the blue family, for every other hover. */
const ALT_PLATES = ['#10206E', '#7C9BFF', '#E4E7FF'] as const

const PORTRAIT: PortraitSpec = {
  clipId: 'bat-clip',
  ground: '#F3EEE2',
  layers: ['#1A1818', '#3A3A3C', '#8E8E93', '#F7F6F4'],
}

const NOTES = {
  rockets:
    'born and brought up near sriharikota, a barrier island in india known for its space centre.',
  sleeping: 'me, most weekends.',
  habit: 'starting a new project before finishing one.',
}

const WORDS = tokenizeWords(
  <>
    <p className="vr-noir">
      grew up watching{' '}
      <span className="vr-ink" title={NOTES.rockets}>
        rockets,
      </span>{' '}
      so ofc i got curious about engineering.
    </p>
    <p className="vr-street">
      couldn't build rockets tho, so i started with computers. did cs + ai, and
      spent most weekends on <span className="vr-ink">ctfs,</span> graphic{' '}
      <span className="vr-ink">designing,</span> or{' '}
      <span className="vr-ink" title={NOTES.sleeping}>
        sleeping.
      </span>
    </p>
    <p className="vr-pop">
      now i do the same thing but with a salary. rn i'm trying to decorate my{' '}
      <span className="vr-ink">room</span> and break a{' '}
      <span className="vr-ink vr-climax" title={NOTES.habit}>
        bad habit.
      </span>
    </p>
  </>,
)

let portraitSvg: Promise<string> | null = null
function loadPortrait() {
  portraitSvg ??= fetch('/static/images/character/bat-portrait.svg').then((res) => {
    if (!res.ok) throw new Error('portrait')
    return res.text()
  })
  return portraitSvg
}

export default function AboutVerse() {
  const root = useRef<HTMLDivElement>(null)
  const text = useRef<HTMLDivElement>(null)
  const overlay = useRef<HTMLDivElement>(null)
  const holo = useRef<HTMLDivElement>(null)
  const face = useRef<HTMLDivElement>(null)
  const handle = useRef<VerseHandle | null>(null)
  const [bucket, setBucket] = useState(0)

  useEffect(() => {
    const el = root.current
    if (!el) return
    // Remount only when the column actually changes measure. The portrait
    // swap and subpixel jitter must not restart a pass that is already running.
    let locked = 0
    const observer = new ResizeObserver(([entry]) => {
      const w = entry.contentRect.width
      if (w < 40) return
      if (locked && Math.abs(w - locked) < 80) return
      locked = w
      setBucket(Math.round(w))
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const t = text.current
    const ov = overlay.current
    const host = face.current
    if (!bucket || !t || !ov || !host) return
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    let cancelled = false
    let io: IntersectionObserver | undefined

    const arm = (verse: VerseHandle) => {
      const sync = () => {
        const onScreen = !document.hidden
        if (!onScreen) {
          verse.pause()
          return
        }
        verse.resume()
      }
      io = new IntersectionObserver(
        ([entry]) => {
          if (!entry?.isIntersecting || document.hidden) verse.pause()
          else verse.resume()
        },
        { threshold: 0.08 },
      )
      if (root.current) io.observe(root.current)
      document.addEventListener('visibilitychange', sync)
      return () => document.removeEventListener('visibilitychange', sync)
    }

    let dropVis: (() => void) | undefined
    document.fonts.ready.then(() => loadPortrait()).then(async (svg) => {
      if (cancelled) return
      host.innerHTML = svg
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(null))),
      )
      if (cancelled) return
      if (reduce) {
        t.dataset.verse = 'done'
        return
      }
      const verse = mountVerse(t, ov, SCRIPT, {
        holoHost: holo.current ?? undefined,
        pxScale: clampedDpr(),
        altPlates: ALT_PLATES,
        portrait: { host, spec: PORTRAIT },
      })
      handle.current = verse
      t.dataset.verse = 'running'
      dropVis = arm(verse)
    }).catch(() => {
      if (!cancelled) t.dataset.verse = 'done'
    })

    return () => {
      cancelled = true
      io?.disconnect()
      dropVis?.()
      handle.current?.destroy()
      handle.current = null
    }
  }, [bucket])

  return (
    <div
      ref={root}
      className="vr-root"
      onClick={(event) => {
        if ((event.target as HTMLElement).closest('.vr-portrait')) return
        handle.current?.leave()
      }}
      onPointerOver={(event) => {
        const word = (event.target as HTMLElement).closest('.token-stream-word')
        if (word) handle.current?.poke(word)
      }}
    >
      <style>{VERSE_CSS}</style>
      <div
        ref={face}
        className="vr-portrait"
        onPointerEnter={() => handle.current?.pokeFace()}
      >
        <img src="/static/images/character/bat-portrait.svg" alt="" />
      </div>
      <div className="vr-copy">
        <div ref={text} className="vs-text">
          {WORDS}
        </div>
        <div ref={overlay} className="vs-ov" aria-hidden="true" />
        <div ref={holo} className="vs-holo-host" aria-hidden="true" />
      </div>
      <p className="vr-notes">
        rockets, {NOTES.rockets} sleeping, {NOTES.sleeping} a bad habit,{' '}
        {NOTES.habit}
      </p>
    </div>
  )
}
