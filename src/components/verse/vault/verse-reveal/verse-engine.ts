import {
  type Box, type Pose, seeded, tx, overprint, echo, ECHO_COLOR,
  noirCard, noirDouble, noirBurst, streetStencil, streetBurst, popPanel, popBurst,
  climaxImpact, climaxVerse, cellsHTML, type Plates,
} from "./verse-poses";
import { createHolo, HOLO, HOLO_KIND, type HoloPlates, type HoloRegion } from "./verse-holo";
import { createPortrait, portraitBeat, type PortraitPose, type PortraitSpec } from "./verse-portrait";
// Re-export the resting portrait css with the engine so the host does not load it alone.
export { portraitHomeCss } from "./verse-portrait";

export type Universe = "noir" | "street" | "pop";
export type VerseScript = {
  universe(word: HTMLElement): Universe;
  light(text: string): boolean;          // function words: echo and misregister only
  burst(text: string): boolean;          // stressed words: a 2-frame burst card after they land
  climax: string[];                      // last run of these words is the single climax
  /** Signature phrases. Hovering any word plays kind on the whole phrase. */
  motifs?: readonly { phrase: string; kind: MotifKind }[];
};
/** Phrase drawings: climax replays the hit, beam scans, foil is iridescent, cells are panels. */
export type MotifKind = "climax" | "beam" | "foil" | "cells";
export type VerseHandle = {
  /** Leave. After a blank it reloads, or stops if onExited is set. Ignored while already leaving. */
  leave(): void;
  freeze(spec: string): void; setSpeed(s: number): void; destroy(): void;
  /** Hover or tap a word: it glitches in its universe, then settles. */
  poke(el: Element): void;
  /** Hover the portrait: it tears into the next universe's palette, then back. */
  pokeFace(): void;
  /** Stop the frame clock while the section is off screen. */
  pause(): void;
  resume(): void;
};

const FPS = 24;
const REST = 92;            // where the 7 hold beats finish; the timeline then waits
const DECAY = 30;           // window in which words decay on leave
const SOLID = ["#1F3BFF", "#1A2F9A", "#9BB0FF"];   // exit flashes, in the site blues
const BLANK = 14;

type Word = { el: HTMLElement; text: string; universe: Universe; ink: string; visible: boolean };
type Target = Word[] | "text" | "revealed";
type Holo = { k: number; flags: number; kind: number };
type Sprite = { from: number; to: number; box: Target; hide: Word[] | "all"; weight: number; draw: (k: number, box: Box) => Pose; holo?: Holo };
export type VerseOptions = {
  holoHost?: HTMLElement; pxScale?: number; portrait?: { host: HTMLElement; spec: PortraitSpec };
  /** Mount already at rest: no entrance, only poke and leave. */
  startAtRest?: boolean;
  /** Second plate trio for visitor glitches. Every other hover uses it for overprint, spray and hologram. */
  altPlates?: HoloPlates;
  /** Called after leave and the blank. The engine stops instead of replaying, so the host can swap copy. */
  onExited?: () => void;
};

/* Computed rgb() color to a 0..1 triple for the shader ink. */
const rgb01 = (css: string): [number, number, number] => {
  const n = css.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0];
  return [n[0] / 255, n[1] / 255, n[2] / 255];
};

/* Hologram drawing used when a universe arrives. */
const ARRIVAL_KIND: Record<Universe, number> = { noir: HOLO_KIND.PRINT, street: HOLO_KIND.BEAM, pop: HOLO_KIND.SCREEN };

const once = (pose: (box: Box) => Pose) => { let v: Pose | undefined; return (_k: number, box: Box) => (v ??= pose(box)); };
const blank: Pose = { html: "", transform: "" };

export function mountVerse(text: HTMLElement, overlay: HTMLElement, script: VerseScript, opts: VerseOptions = {}): VerseHandle {
  const words: Word[] = [...text.querySelectorAll<HTMLElement>(".token-stream-word")].map((el) => ({
    el, text: el.textContent ?? "", universe: script.universe(el), ink: getComputedStyle(el).color, visible: false,
  }));
  const fontWeight = getComputedStyle(words[0]?.el ?? text).fontWeight;
  // Visual lines, measured once at mount.
  const rows: Word[][] = [];
  for (const w of words) {
    const row = rows.at(-1);
    if (row && Math.abs(row[0].el.offsetTop - w.el.offsetTop) < 2) row.push(w); else rows.push([w]);
  }
  /* Signature phrases, matched on the word sequence. A word belongs to one group. */
  type Motif = { ws: Word[]; kind: MotifKind };
  const motifOf = new Map<Word, Motif>();
  for (const m of script.motifs ?? []) {
    const toks = m.phrase.split(" ");
    for (let i = 0; i + toks.length <= words.length; i++) {
      if (!toks.every((t, k) => words[i + k].text === t)) continue;
      const g: Motif = { ws: words.slice(i, i + toks.length), kind: m.kind };
      g.ws.forEach((w) => motifOf.set(w, g));
    }
  }
  // A phrase can wrap: split it on visual lines and draw each segment.
  const segments = (ws: Word[]) => rows.map((row) => row.filter((w) => ws.includes(w))).filter((s) => s.length > 0);
  const holo = opts.holoHost ? createHolo(opts.holoHost, words.map((w) => w.el), opts.pxScale ?? 1, opts.altPlates) : null;
  const portrait = opts.portrait ? createPortrait(opts.portrait.host, opts.portrait.spec) : null;

  let T = 0, endAt = Infinity, holdFrom = 0, restAt = 0, exitAt = Infinity, climaxAt = 0;
  let leaving = false, scanRow: Word[] = [];
  let arrivals: number[] = [];
  let actions = new Map<number, (() => void)[]>();
  let sprites: Sprite[] = [];
  type Face = { from: number; to: number; pose: PortraitPose };
  let faces: Face[] = [];
  /* Two clocks: T is the planned timeline, P is only visitor glitches.
   *  While someone plays, T holds on the frame before leave and P keeps going, so a hover can finish.
   *  add/addHolo/addFace write into layer: the timeline, or the visitor group during a poke. */
  let P = 0;
  let pokes: Sprite[] = [];
  let pokeFaces: Face[] = [];
  let layer = { sprites, faces };
  /* Portrait glitch: poses from frame f, restoring when the schedule ends. */
  const addFace = (f: number, beat: { dur: number; pose: PortraitPose }[]) => {
    for (const b of beat) { layer.faces.push({ from: f, to: f + b.dur, pose: b.pose }); f += b.dur; }
  };
  const at = (f: number, fn: () => void) => { const list = actions.get(f) ?? []; list.push(fn); actions.set(f, list); };
  const add = (from: number, dur: number, box: Target, hide: Sprite["hide"], draw: Sprite["draw"], weight = Number(fontWeight)) =>
    layer.sprites.push({ from, to: from + dur, box, hide, draw, weight });
  /* Hologram sprite: GPU when the layer exists, otherwise the fallback pose. */
  const addHolo = (from: number, dur: number, box: Word[], k: number, flags: number, fallback: (box: Box) => Pose, kind: number = HOLO_KIND.PRINT) =>
    layer.sprites.push({ from, to: from + dur, box, hide: box, weight: Number(fontWeight), draw: holo ? () => blank : once(fallback), holo: holo ? { k, flags, kind } : undefined });

  /* A copy of the text for panel glitches. Unrevealed words stay clear. Ids are stripped. */
  const clone = (all: boolean) => {
    const copy = text.cloneNode(true) as HTMLElement;
    copy.querySelectorAll<HTMLElement>(".token-stream-word").forEach((el, i) => {
      el.style.opacity = all || words[i].visible ? "1" : "0";
    });
    copy.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
    // Drop overlay layers if the host nested them in the text, so a copy does not recurse.
    copy.querySelectorAll("[data-verse-layer]").forEach((el) => el.remove());
    return copy.innerHTML;
  };

  /* A universe's entrance card. Also used for hold flashes, the exit, and hovers. A phrase shares one card. */
  const cardOf = (ws: Word | Word[], i: number, plates?: Plates) => {
    const g = Array.isArray(ws) ? ws : [ws];
    const w = g[0], t = g.map((x) => x.text).join(" ");
    const r = seeded(i * 7919 + 13);
    return w.universe === "noir" ? noirCard(r, t, String(i), w.ink)
      : w.universe === "street" ? streetStencil(r, t, w.ink, plates) : popPanel(r, t, !!plates);
  };
  const settleOf = (w: Word, a: number, plates?: Plates) => () =>
    (w.universe === "noir" ? noirDouble(w.text, a, w.ink) : overprint(w.text, a, w.ink, plates));
  const echoOf = (w: Word, plates?: Plates) => () =>
    echo(w.text, plates && w.universe !== "noir" ? plates[1] : ECHO_COLOR[w.universe], w.ink);
  const burstOf = (w: Word, i: number, plates?: Plates) => {
    const r = seeded(i * 7919 + 13);
    return w.universe === "noir" ? noirBurst(w.text) : w.universe === "street" ? streetBurst(r, w.text, plates) : popBurst(r, w.text);
  };

  /* Entrance, by universe. Content words play the full run; function words only echo and misregister.
   *  The hologram is rare: only the first content word of a new universe arrives that way.
   *  The rest use that universe's overprint. A full pass shows the hologram five times, each composed differently:
   *  street arrival BEAM, pop arrival SCREEN, a hold PRINT of a line, the climax PRINT, and the exit DRIP. */
  function entry(w: Word, f: number, i: number, arrival: boolean): number {
    const light = script.light(w.text);
    const settle = (a: number) => settleOf(w, a);
    const echoPose = echoOf(w);
    at(f, () => { w.visible = true; });
    if (light) {
      add(f, 1, [w], [w], once(echoPose)); f += 1;
      add(f, 2, [w], [w], once(settle(3))); f += 2;
    } else {
      add(f, 2, [w], [w], once(cardOf(w, i))); f += 2;
      add(f, 1, [w], [w], once(echoPose)); f += 1;
      if (arrival) [1, 0.55, 0.2].forEach((k, j) => addHolo(f + j, 1, [w], k, 0, settle(5), ARRIVAL_KIND[w.universe]));
      else add(f, 2, [w], [w], once(settle(5)));
      f += arrival ? 3 : 2;
      add(f, 2, [w], [w], once(settle(2))); f += 2;
    }
    if (script.burst(w.text)) { add(f, 2, [w], [w], once(burstOf(w, i)), 700); f += 2; }
    return f;
  }

  /* Quake: before a new universe, the text already written splits into panels for 2 frames. */
  /* The portrait follows the three universes. It opens in the first palette, tears into the second for 1.5s,
   *  then the third for 1s, tearing back each time. The climax cycles all three in single frames. */
  const FACE_HOLDS = [36, 24];
  function quake(f: number, seed: number, universe: Universe, nth: number) {
    addFace(f, portraitBeat(universe, seed, FACE_HOLDS[nth] ?? 2));
    let content = "";
    at(f, () => { content = clone(false); });
    add(f, 2, "revealed", "all", (k, box) => ({
      html: cellsHTML(seeded(seed + k), box, 5, { off: 10, plate: 0.3, zoomP: 0.25, zoomMax: 1.4 }, content, words[0].ink),
      transform: "",
    }));
  }

  /* Hold: 7 beats, gaps tightening from 16 frames toward 8.
   *  Each beat is a different target: word, phrase, portrait, line, burst word, line, then the whole paragraph. */
  function holdBeats() {
    const h = holdFrom, row = (u: number) => rows[Math.min(Math.floor(rows.length * u), rows.length - 1)];
    const phrase = (ws: Word[]) => ws.map((w) => w.text).join(" ");
    const bursts = words.map((w, i) => [w, i] as const).filter(([w]) => script.burst(w.text));
    // 1. the first burst word flashes its universe card
    if (bursts[0]) add(h + 14, 3, [bursts[0][0]], [bursts[0][0]], once(cardOf(bursts[0][0], bursts[0][1])));
    // 2. two or three content words on one line share a card for 4 frames
    const mid = row(0.5), content = mid.filter((w) => !script.light(w.text));
    const s0 = mid.indexOf(content[Math.floor(content.length / 3)] ?? mid[0]);
    const group = mid.slice(s0, s0 + 3);
    add(h + 30, 4, group, group, once(cardOf(group, 4000)));
    // 3. the portrait visits the third universe for 1 second
    addFace(h + 38, portraitBeat("pop", 300, 24));
    // 4. one line is scanned in again
    const beam = row(0.3);
    [1, 0.7, 0.4, 0.15].forEach((k, j) => addHolo(h + 46 + j, 1, beam, k, 0, () => overprint(phrase(beam), 4, beam[0].ink), HOLO_KIND.BEAM));
    // 5. the last burst word gets a halftone shadow
    const lb = bursts.at(-1);
    if (lb) [1, 0.6, 0.3].forEach((k, j) => addHolo(h + 62 + j, 1, [lb[0]], k, 0, settleOf(lb[0], 4), HOLO_KIND.SCREEN));
    // 6. a whole line as a misregistered hologram, with foil
    const scan = row(0.7);
    addHolo(h + 74, 4, scan, 0.85, HOLO.GHOST | HOLO.SCAN | HOLO.CROSS | HOLO.FOIL, () => overprint(phrase(scan), 4, scan[0].ink));
    // 7. the paragraph splits into panels for 2 frames, then the exit
    let snap = "";
    at(h + 86, () => { snap = clone(true); });
    add(h + 86, 2, "text", "all", (k, box) => ({
      html: cellsHTML(seeded(777 + k), box, 6, { off: 8, plate: 0.12, zoomP: 0.2, zoomMax: 1.3 }, snap, words[0].ink),
      transform: "",
    }));
  }

  /* Climax: impact, then the three universes echoing, a panel frame, then 4 frames of focus. */
  function climax(ws: Word[], f: number): number {
    at(f, () => ws.forEach((w) => { w.visible = true; }));
    climaxFace(f + 3);
    return climaxBody(ws, f);
  }
  /* During the focus beat the portrait passes through all three palettes and tears back. */
  function climaxFace(f: number) {
    const faceUs: Universe[] = ["noir", "street", "pop", "street"];
    addFace(f, [...faceUs.map((u, k) => ({ dur: 1, pose: { palette: u, slices: [0, (k % 2 ? 1 : -1) * (12 - k * 3), 0], split: 6 - k, seed: 500 + k } })),
      { dur: 1, pose: { palette: null, slices: [6, -9, 3, 0], split: 4, seed: 510 } }]);
  }
  /* Climax picture, shared by the timeline and a hover replay. alt is the visitor's second plate set. */
  function climaxBody(ws: Word[], f: number, alt?: HoloPlates): number {
    const phrase = ws.map((w) => w.text).join(" "), ink = ws[0].ink;
    const impact = climaxImpact(seeded(2026), phrase);
    const plates: Plates | undefined = alt && [alt[0], alt[1]];
    add(f, 3, ws, "all", () => blank);
    add(f, 1, ws, ws, once(impact(0)), 700);
    add(f + 1, 1, ws, ws, once(impact(1)), 700);
    add(f + 2, 1, ws, ws, once(climaxVerse(phrase, ink)));
    add(f + 3, 1, ws, ws, once((box) => ({
      html: cellsHTML(seeded(31), box, 5, { off: 10, plate: 0.25, invert: 0.2, pop: 0.2, zoomP: 0.4, zoomMax: 1.8 }, tx(phrase, "color:inherit"), ink),
      transform: "",
    })));
    [[1.3, 6], [0.85, 3], [0.5, 1.5], [0.22, 0.6]].forEach(([hk, a], k) =>
      addHolo(f + 4 + k, 1, ws, hk, HOLO.GHOST | HOLO.SCAN | HOLO.CROSS | HOLO.FOIL | HOLO.DOTS | HOLO.ONES | (alt ? HOLO.PLATES : 0),
        () => overprint(phrase, a, ink, plates)));
    return f + 8;
  }

  /* Visitor drawing for a signature phrase. Segments start together. Returns the last frame. */
  function motif(g: Motif, f: number, alt?: HoloPlates): number {
    const plates: Plates | undefined = alt && [alt[0], alt[1]];
    const flag = alt ? HOLO.PLATES : 0;
    let end = f;
    if (g.kind === "climax") climaxFace(f + 3);
    for (const ws of segments(g.ws)) {
      const text = ws.map((w) => w.text).join(" "), ink = ws[0].ink;
      const settle = (a: number) => () => overprint(text, a, ink, plates);
      let e = f;
      if (g.kind === "climax") e = climaxBody(ws, f, alt);
      else if (g.kind === "beam") {
        [1, 0.7, 0.4, 0.15].forEach((k, j) => addHolo(f + j, 1, ws, k, flag, settle(4), HOLO_KIND.BEAM));
        e = f + 4;
      } else if (g.kind === "foil") {
        [1, 0.85, 0.6, 0.3].forEach((k, j) => addHolo(f + j, 1, ws, k, HOLO.GHOST | HOLO.SCAN | HOLO.CROSS | HOLO.FOIL | flag, settle(4)));
        e = f + 4;
      } else {
        add(f, 3, ws, ws, (k, box) => ({
          html: cellsHTML(seeded(900 + k), box, 5, { off: 8, plate: 0.3, invert: 0.2, pop: 0.2, zoomP: 0.35, zoomMax: 1.7 }, tx(text, "color:inherit"), ink),
          transform: "",
        }));
        e = f + 3;
      }
      add(e, 1, ws, ws, once(settle(3)));
      end = Math.max(end, e + 1);
    }
    return end;
  }

  /* Exit. First the climax line melts for 3 frames,
   *  then words vanish in a shuffled order, biased toward the end. Each may flash a card, a solid drift, or one misregister.
   *  About 20% of content words leave with a neighbor. The layout stays put. Slow, fast, slow. */
  function exit(f0: number): number {
    if (scanRow.every((w) => w.visible)) {
      [0.5, 0.9, 1.4].forEach((k, i) =>
        addHolo(f0 + i, 1, scanRow, k, HOLO.ONES, () => overprint(scanRow.map((w) => w.text).join(" "), 3 + i * 2, scanRow[0].ink), HOLO_KIND.DRIP));
      f0 += 3;
    }
    const r = seeded(4242);
    const groups: Word[][] = [];
    for (const row of rows) {
      for (const w of row) {
        if (!w.visible) continue;      // a click mid-entrance only decays words already shown
        const g = groups.at(-1);
        const pair = g && row.includes(g[0]) && g.at(-1) === row[row.indexOf(w) - 1] && g.length < 3 && !script.light(w.text) && r() < 0.2;
        if (pair) g.push(w); else groups.push([w]);
      }
    }
    const order = groups.map((g, gi) => ({ g, key: r() * 0.7 + (1 - gi / groups.length) * 0.3 })).sort((a, b) => a.key - b.key);
    order.forEach(({ g }, rank) => {
      const u = rank / Math.max(1, order.length - 1);
      const v = f0 + Math.round(DECAY * (0.5 - 0.5 * Math.cos(Math.PI * u)));
      const light = g.every((w) => script.light(w.text));
      const text = g.map((w) => w.text).join(" "), ink = g[0].ink;
      const p = r();
      let flash = 0;
      if (!light && p < 0.45) { flash = 2; add(v, 2, g, g, once(cardOf(g, 5000 + rank))); }
      else if (!light && p < 0.65) {
        flash = 2;
        const c = SOLID[Math.floor(r() * SOLID.length)], dx = (r() - 0.3) * 8, dy = -1 - r() * 3;
        add(v, 2, g, g, (k) => ({ html: tx(text, `color:${c}`), transform: `translate(${(dx * (k + 1)).toFixed(1)}px,${(dy * (k + 1)).toFixed(1)}px)` }));
      } else if (p < 0.85) { flash = 1; add(v, 1, g, g, once(() => overprint(text, 3, ink))); }
      at(v + flash, () => g.forEach((w) => { w.visible = false; }));
    });
    return f0 + DECAY + 3;
  }

  /* Click: leave from the next frame. Unplayed timeline is dropped. After the blank it reloads. */
  function leave() {
    if (leaving) return;
    leaving = true;
    const f0 = T + 1;
    sprites.forEach((x) => { x.to = Math.min(x.to, f0); });
    faces.forEach((x) => { x.to = Math.min(x.to, f0); });
    for (const k of [...actions.keys()]) if (k >= f0) actions.delete(k);
    exitAt = f0;
    endAt = exit(f0) + BLANK;
    // Mid-exit the portrait tears back to the opening palette and holds, matching the reload.
    const opening = words[0]?.universe;
    const fa = f0 + DECAY / 2;
    if (opening) addFace(fa, portraitBeat(opening, 700, endAt - fa - 2, false));
  }

  /* Visitor layer: a hovered word glitches in its universe, then settles. Every third glitch is a hologram. */
  let pokeN = 0, faceN = 0;
  const lastPoke = new Map<Word, number>();
  const FACE_CYCLE: Universe[] = ["street", "pop", "noir"];
  function asVisitor(fn: () => void) {
    pokes = pokes.filter((x) => x.to > P);
    pokeFaces = pokeFaces.filter((x) => x.to > P);
    layer = { sprites: pokes, faces: pokeFaces };
    fn();
    layer = { sprites, faces };
  }
  function poke(el: Element) {
    const i = words.findIndex((w) => w.el === el);
    const w = words[i];
    if (!w || !w.visible || leaving) return;
    const g = motifOf.get(w);
    if (g) {
      // A signature phrase plays as a group, and will not retrigger until it finishes.
      if (g.ws.some((x) => (lastPoke.get(x) ?? -99) > P - 10)) return;
      const alt = opts.altPlates && pokeN++ % 2 === 1 ? opts.altPlates : undefined;
      asVisitor(() => {
        const end = motif(g, P + 1, alt);
        g.ws.forEach((x) => lastPoke.set(x, end));
      });
      return;
    }
    if ((lastPoke.get(w) ?? -99) > P - 10) return;     // the same word will not retrigger within 10 frames
    lastPoke.set(w, P);
    const n = pokeN++;
    // Every other hover uses the host's second plates. The hologram is every third, so both sets reach it.
    const alt = opts.altPlates && n % 2 === 1 ? opts.altPlates : undefined;
    const plates: Plates | undefined = alt && [alt[0], alt[1]];
    asVisitor(() => {
      let f = P + 1;
      if (script.burst(w.text)) { add(f, 2, [w], [w], once(burstOf(w, i, plates)), 700); f += 2; }
      else if (holo && n % 3 === 2) {
        const flags = (w.universe === "noir" ? HOLO.GHOST | HOLO.SCAN | HOLO.CROSS : 0) | (alt ? HOLO.PLATES : 0);
        [1, 0.6, 0.3].forEach((k, j) => addHolo(f + j, 1, [w], k, flags, settleOf(w, 4, plates), ARRIVAL_KIND[w.universe]));
        f += 3;
      } else if (script.light(w.text)) { add(f, 1, [w], [w], once(echoOf(w, plates))); f += 1; }
      else { add(f, 2, [w], [w], once(cardOf(w, i + 31 * n, plates))); f += 2; }
      add(f, 1, [w], [w], once(settleOf(w, 4, plates)));
      add(f + 1, 1, [w], [w], once(settleOf(w, 2, plates)));
    });
  }
  function pokeFace() {
    if (pokeFaces.some((x) => x.to > P)) return;     // the last tear has not come back yet
    const u = FACE_CYCLE[faceN++ % FACE_CYCLE.length];
    asVisitor(() => addFace(P + 1, portraitBeat(u, 800 + faceN, 10)));
  }

  /* Plan the timeline. */
  function play() {
    T = 0;
    leaving = false;
    exitAt = endAt = Infinity;
    actions = new Map();
    sprites = [];
    faces = [];
    layer = { sprites, faces };
    words.forEach((w) => { w.visible = false; });
    // Climax: the last occurrence of the phrase.
    const n = script.climax.length;
    let ci = -1;
    for (let i = words.length - n; i >= 0 && ci < 0; i--) {
      if (script.climax.every((t, k) => words[i + k].text === t)) ci = i;
    }
    let f = 4;
    let pendingArrival = false;
    const quakes: number[] = [];
    arrivals = [];
    words.forEach((w, i) => {
      if (ci >= 0 && i > ci && i < ci + n) return;
      if (i === ci) {
        f += 6;
        climaxAt = f;
        f = climax(words.slice(ci, ci + n), f);
        return;
      }
      const arrives = i > 0 && w.universe !== words[i - 1].universe;
      if (arrives) { f += 6; quakes.push(f); quake(f, 100 + i, w.universe, quakes.length - 1); f += 3; pendingArrival = true; }
      const arrival = pendingArrival && !script.light(w.text);
      if (arrival) { pendingArrival = false; arrivals.push(f + 3); }
      const landed = entry(w, f, i, arrival);
      f += script.light(w.text) ? 1 : 2;
      if (script.burst(w.text)) f = Math.max(f, landed - 1);
      if (/[.,]$/.test(w.text)) f += 2;
    });
    // Opening universe: the portrait tears into it with the first word and holds until the first quake.
    const opening = words[0]?.universe;
    if (opening && quakes.length && quakes[0] > 4) addFace(1, portraitBeat(opening, 90, quakes[0] - 1 - 2, false));
    holdFrom = f + 12;
    restAt = holdFrom + REST;
    holdBeats();
    scanRow = (ci >= 0 && rows.find((row) => row.includes(words[ci]))) || rows[rows.length - 1];
  }

  /* Render: rebuild the sprite layer each frame. */
  function boxOf(target: Target) {
    if (target === "text") return { x: 0, y: 0, W: text.offsetWidth, H: text.offsetHeight };
    if (target === "revealed") {
      const last = words.filter((w) => w.visible).at(-1);
      return { x: 0, y: 0, W: text.offsetWidth, H: last ? last.el.offsetTop + last.el.offsetHeight + 4 : 0 };
    }
    const a = target[0].el, b = target[target.length - 1].el;
    // A phrase that wraps has a negative left-to-right span. Use the union box.
    if (b.offsetTop > a.offsetTop + 2) {
      let x0 = Infinity, y0 = Infinity, x1 = 0, y1 = 0;
      for (const w of target) {
        const el = w.el;
        x0 = Math.min(x0, el.offsetLeft);
        y0 = Math.min(y0, el.offsetTop);
        x1 = Math.max(x1, el.offsetLeft + el.offsetWidth);
        y1 = Math.max(y1, el.offsetTop + el.offsetHeight);
      }
      return { x: x0, y: y0, W: Math.max(0, x1 - x0), H: Math.max(0, y1 - y0) };
    }
    return { x: a.offsetLeft, y: a.offsetTop, W: Math.max(0, b.offsetLeft + b.offsetWidth - a.offsetLeft), H: a.offsetHeight };
  }

  function render() {
    const covered = new Set<Word>();
    const regions: HoloRegion[] = [];
    let all = false;
    let html = "";
    for (const [list, now] of [[sprites, T], [pokes, P]] as const) for (const s of list) {
      if (now < s.from || now >= s.to) continue;
      const { x, y, W, H } = boxOf(s.box);
      if (s.holo && Array.isArray(s.box)) {
        regions.push({ x, y, w: W, h: H, k: s.holo.k, seed: words.indexOf(s.box[0]) * 0.618, flags: s.holo.flags, kind: s.holo.kind, ink: rgb01(s.box[0].ink) });
      }
      const out = s.draw(now - s.from, { W, H });
      if (s.hide === "all") all = true; else s.hide.forEach((w) => covered.add(w));
      if (!out.html) continue;
      html += `<div class="vs-sp" style="left:${x}px;top:${y}px;width:${W.toFixed(1)}px;height:${H}px;line-height:${H}px;font-weight:${s.weight};transform:${out.transform}">${out.html}</div>`;
    }
    overlay.innerHTML = html;
    holo?.draw(regions, P);     // noise follows P, so a visitor hologram still moves while the timeline holds
    const live = (list: Face[], now: number) => list.find((x) => now >= x.from && now < x.to)?.pose;
    portrait?.draw(live(pokeFaces, P) ?? live(faces, T) ?? null);
    for (const w of words) {
      const on = w.visible && !all && !covered.has(w) ? "1" : "0";
      if (w.el.style.opacity !== on) w.el.style.opacity = on;
    }
  }

  const resting = () => !leaving && T >= restAt;
  let halted = false;     // handed to the host: both clocks stop
  function tick() {
    if (halted) return;
    P++;
    // At rest the timeline does not advance and does not leave. Redraw only while a visitor glitch is playing.
    if (resting()) {
      if (pokes.some((x) => x.to >= P) || pokeFaces.some((x) => x.to >= P)) render();
      return;
    }
    T++;
    actions.get(T)?.forEach((fn) => fn());
    render();
    if (T < endAt) return;
    if (!opts.onExited) return play();
    halted = true;
    opts.onExited();
  }

  /* Drive: rAF accumulates whole frames. Slow motion only changes the clock scale. */
  let speed = 1, acc = 0, last = performance.now(), raf = 0, running = false;
  const frame = (now: number) => {
    acc = Math.min(acc + ((now - last) / (1000 / FPS)) * speed, 3);
    last = now;
    while (acc >= 1 && running) { acc -= 1; tick(); }
    if (running) raf = requestAnimationFrame(frame);     // destroy may already have run inside the callback
  };
  const start = () => {
    if (running) return;
    running = true;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  };

  play();
  if (opts.startAtRest) {
    T = restAt;
    words.forEach((w) => { w.visible = true; });
  }
  render();
  start();

  return {
    leave,
    poke,
    pokeFace,
    pause() {
      cancelAnimationFrame(raf);
      running = false;
    },
    resume() {
      if (halted) return;
      start();
    },
    /** Freeze on a frame number, or a/b/c/h plus n for the first arrival hologram, the second, the climax, or n frames into the hold.
     *  An e prefix simulates a click at rest, then n frames into the exit. */
    freeze(spec: string) {
      cancelAnimationFrame(raf);
      running = false;
      play();
      const n = Number(spec.slice(1));
      if (spec[0] === "e") {
        while (!resting()) tick();
        leave();
      }
      const anchor = ({ a: arrivals[0], b: arrivals[1], c: climaxAt, h: holdFrom, e: exitAt } as Record<string, number | undefined>)[spec[0]];
      const target = anchor === undefined ? Number(spec) : anchor + n;
      while (T < target && !resting()) tick();
      render();
    },
    setSpeed(s: number) { speed = s; },
    destroy() {
      cancelAnimationFrame(raf);
      running = false;
      overlay.innerHTML = "";
      holo?.destroy();
      portrait?.destroy();
      words.forEach((w) => w.el.style.removeProperty("opacity"));
    },
  };
}