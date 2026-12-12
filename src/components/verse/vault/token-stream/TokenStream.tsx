import {
  Children, cloneElement, Fragment, isValidElement, useCallback, useEffect, useImperativeHandle, useRef, useState,
  type HTMLAttributes, type ReactNode, type Ref,
} from "react";

type TokenStreamProps = HTMLAttributes<HTMLElement> & {
  ref?: Ref<HTMLElement>;
  as?: "div" | "span";
  active?: boolean;
  disabled?: boolean;
  once?: boolean;
  durationMs?: number;
  variant?: "reveal" | "swap" | "presence";
  direction?: "ltr" | "rtl";
  exitDirection?: "ltr" | "rtl";
  onStart?: () => void;
  onHidden?: () => void;
  onComplete?: () => void;
};

const TOKEN_INTERVAL_MS = 55;

/* Split text on whitespace into .token-stream-word. Walks native elements and fragments, not child components. */
export function tokenizeWords(children: ReactNode): ReactNode {
  let tokenIndex = 0;
  const tokenize = (nodes: ReactNode): ReactNode => Children.map(nodes, (node) => {
    if (typeof node === "string" || typeof node === "number") {
      return String(node).split(/(\s+)/).map((word, i) => {
        if (!word || /^\s+$/.test(word)) return word;
        const index = tokenIndex++;
        return <span key={i} className="token-stream-word" data-token-index={index}>{word}</span>;
      });
    }
    if (isValidElement<{ children?: ReactNode }>(node) &&
      (typeof node.type === "string" || node.type === Fragment)) {
      return cloneElement(node, undefined, tokenize(node.props.children));
    }
    return node;
  });
  return tokenize(children);
}
const LINE_START_PROGRESS = 0.65;
const CSS = `
[data-token-stream="waiting"] .token-stream-word,
[data-token-stream="running"] .token-stream-word { opacity: 0; }
[data-token-stream="hidden"] .token-stream-word { opacity: 0 !important; }
@media (prefers-reduced-motion: reduce) {
  [data-token-stream]:not([data-token-stream="hidden"]) .token-stream-word { opacity: 1 !important; }
}
`;

export function TokenStream({
  children, as = "div", active = true, disabled = false, once = true, durationMs,
  variant = "reveal", direction = "ltr", exitDirection = "ltr",
  onStart, onHidden, onComplete, ref, ...props
}: TokenStreamProps) {
  const rootRef = useRef<HTMLElement>(null);
  const [initiallyVisible] = useState(active);
  const started = useRef(false);
  const completed = useRef(false);
  const animations = useRef<Animation[]>([]);
  const resizeObserver = useRef<ResizeObserver | null>(null);
  const generation = useRef(0);
  const handoffFrame = useRef(0);
  const previous = useRef({ active, variant, direction, exitDirection });
  const initialized = useRef(false);
  const callbacks = useRef({ onStart, onHidden, onComplete });
  const setRoot = useCallback((node: HTMLDivElement | HTMLSpanElement | null) => { rootRef.current = node; }, []);
  useEffect(() => { callbacks.current = { onStart, onHidden, onComplete }; }, [onStart, onHidden, onComplete]);
  useImperativeHandle(ref, () => rootRef.current!, []);
  useEffect(() => () => {
    generation.current++;
    cancelAnimationFrame(handoffFrame.current);
    animations.current.forEach(animation => animation.cancel());
    resizeObserver.current?.disconnect();
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let cancelled = false;
    let hidden = false;
    const hide = () => {
      if (hidden) return;
      hidden = true;
      callbacks.current.onHidden?.();
    };
    const cancel = () => {
      generation.current++;
      cancelAnimationFrame(handoffFrame.current);
      animations.current.forEach(animation => animation.cancel());
      animations.current = [];
      resizeObserver.current?.disconnect();
    };
    const finish = (notify = true) => {
      cancel();
      root.dataset.tokenStream = "done";
      root.querySelectorAll<HTMLElement>(".token-stream-word").forEach(word => word.style.removeProperty("opacity"));
      if (completed.current) return;
      completed.current = true;
      if (notify) callbacks.current.onComplete?.();
    };
    const finishPresence = () => {
      cancel();
      root.dataset.tokenStream = active ? "done" : "hidden";
      root.querySelectorAll<HTMLElement>(".token-stream-word").forEach(word => word.style.removeProperty("opacity"));
      if (!active) hide();
      completed.current = true;
      callbacks.current.onComplete?.();
    };
    const skip = () => {
      if (variant === "presence") finishPresence();
      else { if (variant === "swap") hide(); finish(); }
    };
    const play = (phase: "enter" | "exit", order: "ltr" | "rtl", done: () => void) => {
        const words = [...root.querySelectorAll<HTMLElement>(".token-stream-word")];
        if (!words.length) { done(); return; }
        // Read positions and opacity first, then write. A quick reverse keeps the current look.
        const positions = words.map(word => ({ word, top: word.getBoundingClientRect().top,
          opacity: phase === "exit" ? Number(getComputedStyle(word).opacity) : 0 }));
        cancel();
        const run = generation.current;
        const lines: (typeof positions)[] = [];
        let lineTop = -Infinity;
        positions.forEach(position => {
          if (Math.abs(position.top - lineTop) > 1) { lines.push([]); lineTop = position.top; }
          lines[lines.length - 1].push(position);
        });
        let lineStart = 0;
        let lastEnd = -Infinity;
        let lastAnimation: Animation;
        const prepared: Animation[] = [];
        lines.forEach(line => {
          const ordered = order === "rtl" ? [...line].reverse() : line;
          ordered.forEach(({ word, opacity }, i) => {
            word.style.opacity = String(opacity);
            const delay = lineStart + (phase === "exit" ? i : Math.max(0, i - 1)) * TOKEN_INTERVAL_MS;
            const duration = phase === "enter" && i === 0 ? 1 : TOKEN_INTERVAL_MS;
            const target = phase === "enter" ? 1 : 0;
            const preview = phase === "enter" ? (i === 0 ? 1 : 0.35) : Math.min(opacity, 0.35);
            const animation = word.animate([{ opacity: preview }, { opacity: target }], {
              delay, duration, easing: "step-end", fill: "forwards",
            });
            animation.pause();
            animation.currentTime = 0;
            if (delay + duration >= lastEnd) {
              lastEnd = delay + duration;
              lastAnimation = animation;
            }
            animation.onfinish = () => {
              if (cancelled || run !== generation.current) return;
              // Commit the finished opacity, then drop the animation.
              word.style.opacity = String(target);
              animation.cancel();
              if (animation === lastAnimation) { resizeObserver.current?.disconnect(); done(); }
            };
            prepared.push(animation);
          });
          const lineDuration = phase === "exit" ? line.length * TOKEN_INTERVAL_MS : Math.max(1, (line.length - 1) * TOKEN_INTERVAL_MS);
          lineStart += Math.round(lineDuration * LINE_START_PROGRESS);
        });
        animations.current = prepared;
        started.current = true;
        root.dataset.tokenStream = phase === "enter" ? "running" : "exiting";
        if (durationMs !== undefined && lastEnd > 0) {
          const scale = durationMs / lastEnd;
          prepared.forEach(animation => {
            const effect = animation.effect!;
            const timing = effect.getComputedTiming();
            effect.updateTiming({ delay: Number(timing.delay) * scale, duration: Number(timing.activeDuration) * scale });
          });
        }
        const startTime = document.timeline.currentTime;
        prepared.forEach(animation => { animation.startTime = startTime; });
        let size: { width: number; height: number } | undefined;
        resizeObserver.current = new ResizeObserver(([entry]) => {
          const { width, height } = entry.contentRect;
          if (run === generation.current && size && (width !== size.width || height !== size.height)) skip();
          size = { width, height };
        });
        resizeObserver.current.observe(root);
    };
    const first = !initialized.current;
    const changed = previous.current.active !== active || previous.current.variant !== variant ||
      previous.current.direction !== direction || previous.current.exitDirection !== exitDirection;
    initialized.current = true;
    previous.current = { active, variant, direction, exitDirection };
    if (variant === "presence") {
      if (disabled || motion.matches) finishPresence();
      else if (!first && changed) {
        callbacks.current.onStart?.();
        document.fonts.ready.then(() => {
          if (!cancelled) play(active ? "enter" : "exit", active ? direction : exitDirection, finishPresence);
        });
      }
    } else if (variant === "swap") {
      if (disabled || motion.matches) { completed.current = false; skip(); }
      else if ((first && !active) || (!first && !changed)) finish(false);
      else {
        completed.current = false;
        callbacks.current.onStart?.();
        document.fonts.ready.then(() => {
          if (cancelled) return;
          play("exit", exitDirection, () => {
            generation.current++;
            root.dataset.tokenStream = "waiting";
            hide();
            const run = generation.current;
            // One handoff frame: let the consumer commit the hidden layout, then measure the entrance.
            handoffFrame.current = requestAnimationFrame(() => {
              if (!cancelled && run === generation.current) play("enter", direction, finish);
            });
          });
        });
      }
    } else if (!once && !active) {
      finish(started.current);
      started.current = false;
      completed.current = false;
    } else if (disabled || motion.matches || (started.current && !active)) finish();
    else if (active && started.current && !completed.current) finish();
    else if (active && !completed.current && !started.current) {
      callbacks.current.onStart?.();
      document.fonts.ready.then(() => {
        if (!cancelled && !completed.current) play("enter", direction, finish);
      });
    }
    const changeMotion = () => { if (motion.matches) skip(); };
    motion.addEventListener("change", changeMotion);
    return () => { cancelled = true; cancelAnimationFrame(handoffFrame.current); motion.removeEventListener("change", changeMotion); };
  }, [active, disabled, once, durationMs, variant, direction, exitDirection]);

  const content = tokenizeWords(children);

  const Root = as;
  return <Root {...props} ref={setRoot} data-token-stream={variant === "presence" ? initiallyVisible ? "done" : "hidden" : disabled || variant === "swap" || (!once && !active) ? "done" : "waiting"}>
    <style>{CSS}</style>
    {content}
  </Root>;
}