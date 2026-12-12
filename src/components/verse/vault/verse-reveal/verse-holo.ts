import { createProgram, createTexture } from "../../kernel/gl/gl-utils";
import { prefersDark } from "../../kernel/color-scheme";

export type HoloRegion = { x: number; y: number; w: number; h: number; k: number; seed: number; flags: number; kind: number; ink: [number, number, number] };
export type HoloLayer = { draw(regions: HoloRegion[], frame: number): void; destroy(): void };
/** Alternate plates, standing in for the cyan, magenta and yellow passes. #rrggbb. */
export type HoloPlates = readonly [c: string, m: string, y: string];

/** Region flag bits. */
export const HOLO = { GHOST: 1, SCAN: 2, DOTS: 4, CROSS: 8, FOIL: 16, ONES: 32, PLATES: 64 } as const;

/* Three print plates, retinted to the site's blues. */
const PRINT_PLATES: HoloPlates = ["#5C7CFF", "#1A2F9A", "#C9CAE8"];
const hex01 = (hex: string) => {
  const n = Number.parseInt(hex.replace("#", ""), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
/** Four drawings from one shader. Flags apply to PRINT only. */
export const HOLO_KIND = { PRINT: 0, BEAM: 1, SCREEN: 2, DRIP: 3 } as const;

const MAX_REGIONS = 24;
const MARGIN = 56;           // Canvas grows so ghosts, crosses and scan lines can leave the column

const VS = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FS = `#version 300 es
precision highp float;
#define MAXR ${MAX_REGIONS}
uniform sampler2D uMask;
uniform vec2 uCanvas;          // design size of the canvas (px)
uniform float uScale;          // design px to device pixels
uniform int uCount;
uniform vec4 uRect[MAXR];      // x, y, w, h (design px, canvas space)
uniform vec4 uParam[MAXR];     // k, seed, flags, kind
uniform vec3 uInk[MAXR];
uniform float uFrame;
uniform float uDark;
uniform vec3 uPlates[3];       // alternate plates, used where PLATES is set
out vec4 outColor;

float hash(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
bool has(float flags, int bit) { return (int(flags) & bit) != 0; }

// Sample glyphs only inside this region's source rect
float glyph(vec2 q, vec4 r) {
  if (q.x < r.x - 1.0 || q.y < r.y - 1.0 || q.x > r.x + r.z + 1.0 || q.y > r.y + r.w + 1.0) return 0.0;
  return texture(uMask, q / uCanvas).a;
}
float hline(vec2 p, float y, float x0, float x1, float w) {
  if (p.x < x0 || p.x > x1) return 0.0;
  return 1.0 - smoothstep(w * 0.5, w * 0.5 + 0.8, abs(p.y - y));
}
// Dilate the glyph for the halftone shadow
float dilate(vec2 q, vec4 r, float d) {
  float m = glyph(q, r);
  for (int j = 0; j < 8; j++) {
    float an = float(j) * 0.7854;
    m = max(m, glyph(q + d * vec2(cos(an), sin(an)), r));
  }
  return m;
}
float cross2(vec2 p, vec2 c, float s, float w) {
  vec2 d = abs(p - c);
  float h = (d.x < s && d.y < w) ? 1.0 : 0.0;
  float v = (d.y < s && d.x < w) ? 1.0 : 0.0;
  return max(h, v);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uCanvas.y * uScale - gl_FragCoord.y) / uScale;
  float C = 0.0, M = 0.0, Y = 0.0, K = 0.0;   // coverage of the four plates
  vec3 inkCol = vec3(0.0);
  float inkW = 0.0;
  float alt = 0.0;                              // this pixel is in a PLATES region

  for (int i = 0; i < MAXR; i++) {
    if (i >= uCount) break;
    vec4 r = uRect[i];
    vec4 P = uParam[i];
    float k = P.x, seed = P.y, fl = P.z, H = r.w;
    if (p.x < r.x - 72.0 || p.x > r.x + r.z + 72.0 || p.y < r.y - H * 1.1 || p.y > r.y + H * 3.2) continue;
    if (has(fl, 64)) alt = 1.0;
    int kind = int(P.w + 0.5);
    float step2 = has(fl, 32) ? uFrame : floor(uFrame / 2.0);   // two frames per beat; the climax is one
    float t = step2 * 1.37 + seed * 13.1;

    // Shift only some horizontal bands
    float bandH = max(3.0, H * 0.2);
    float band = floor((p.y - r.y) / bandH);
    float push = (hash(band * 7.1 + t) - 0.5) * 2.0 * k * 12.0 * step(0.55, hash(band * 3.3 + t * 0.7));
    vec2 q = p - vec2(push, 0.0);

    // BEAM: a scan line writes downward. Above it the type is solid; below it, staggered plates
    if (kind == 1) {
      float ys = r.y + H * clamp(1.0 - k, 0.0, 1.0);
      float L = max(2.0, H * 0.09);
      float li = floor((p.y - r.y) / L);
      float gap = step(fract((p.y - r.y) / L), 0.6);
      float dx = (hash(li * 3.1 + seed) - 0.5) * 2.0 * k * 48.0;
      if (p.y < ys) {
        float g = glyph(p, r);
        C = max(C, glyph(p + vec2(1.5, 0.0), r) * 0.8);
        M = max(M, glyph(p - vec2(1.5, 0.0), r) * 0.8);
        if (g > inkW) { inkW = g; inkCol = uInk[i]; }
      } else {
        float g = glyph(p - vec2(dx, 0.0), r) * gap;
        if (mod(li, 2.0) < 1.0) C = max(C, g); else M = max(M, g);
        Y = max(Y, glyph(p + vec2(dx * 0.5, 0.0), r) * gap * 0.5);
      }
      K = max(K, hline(p, ys, r.x - 28.0, r.x + r.z + 28.0, 1.4));
      C = max(C, hline(p, ys + 2.5, r.x - 20.0, r.x + r.z + 34.0, 1.0));
      continue;
    }

    // SCREEN: solid type, a shifted plate, and a halftone shadow down-right
    if (kind == 2) {
      vec2 sh = vec2(H * 0.16, H * 0.22) * (0.7 + k * 0.6);
      float body = dilate(q - sh, r, H * 0.12);
      vec2 g = mat2(0.7071, -0.7071, 0.7071, 0.7071) * (p - r.xy) / max(4.0, H * 0.16);
      float hd = length(fract(g) - 0.5) < 0.26 + 0.16 * k ? body : 0.0;
      M = max(M, hd); Y = max(Y, hd * 0.6);
      C = max(C, glyph(q + vec2(1.0 + k * 3.0, -1.0 - k * 2.0), r) * 0.85);
      float g0 = glyph(q, r);
      if (g0 > inkW) { inkW = g0; inkCol = uInk[i]; }
      continue;
    }

    // DRIP: some columns drag the glyph down into a one-plate smear
    if (kind == 3) {
      float colW = max(2.0, H * 0.07);
      float ci = floor(p.x / colW);
      float hc = hash(ci * 1.7 + t);
      float Ls = H * k * (0.3 + 1.7 * hash(ci * 4.3 + seed)) * step(0.4, hc);
      float sm = 0.0;
      for (int j = 1; j <= 8; j++) {
        float f = float(j) / 8.0;
        sm = max(sm, glyph(q - vec2(0.0, Ls * f), r) * (1.0 - f * 0.6));
      }
      if (hc < 0.6) C = max(C, sm); else if (hc < 0.8) M = max(M, sm); else Y = max(Y, sm);
      M = max(M, glyph(q - vec2(1.0 + k * 3.0, 0.0), r) * 0.8);
      float g0 = glyph(q, r) * (hash(band * 5.7 + t * 1.9) > 0.85 ? 0.0 : 1.0);
      if (g0 > inkW) { inkW = g0; inkCol = uInk[i]; }
      continue;
    }

    // PRINT: the misregistered hologram

    // Three plates split on fixed axes
    float a = 1.5 + k * 4.5;
    C = max(C, glyph(q + vec2(a, a * 0.35), r));
    M = max(M, glyph(q - vec2(a, a * 0.35), r));
    Y = max(Y, glyph(q + vec2(-a * 0.3, -a * 0.6), r) * 0.85);

    // Ghost: one plate floats up half a line, another sinks a third
    if (has(fl, 1)) {
      float jx = (hash(t + 2.0) - 0.5) * 6.0;
      Y = max(Y, glyph(q + vec2(jx, H * 0.55), r) * 0.95);
      C = max(C, glyph(q + vec2(-jx * 0.6, -H * 0.32), r) * 0.75);
    }

    // Key plate, with the odd broken band
    float key = glyph(q, r) * (hash(band * 5.7 + t * 1.9) > 0.92 ? 0.0 : 1.0);

    // Foil: hue running on the diagonal
    vec3 col = uInk[i];
    if (has(fl, 16)) {
      float hue = (p.x * 0.012 + p.y * 0.02) + step2 * 0.07 + seed;
      vec3 iri = 0.5 + 0.5 * cos(6.2832 * (hue + vec3(0.0, 0.33, 0.67)));
      col = mix(col, uDark > 0.5 ? iri : iri * 0.7, clamp(k * 0.85, 0.0, 0.9));
    }
    if (key > inkW) { inkW = key; inkCol = col; }

    // Scan lines through the body, with plate lines at the ghost heights
    if (has(fl, 2)) {
      float x0 = r.x - 14.0 - hash(t + 5.0) * 8.0, x1 = r.x + r.z + 8.0 + hash(t + 6.0) * 10.0;
      float j = (hash(t + 7.0) - 0.5) * 2.0;
      K = max(K, hline(p, r.y + H * (0.56 + 0.04 * j), x0, x1, 1.2));
      C = max(C, hline(p, r.y + H * (0.2 + 0.05 * j), x0 + 6.0, x1 - 4.0, 1.1));
      M = max(M, hline(p, r.y + H * (0.82 - 0.04 * j), x0 + 2.0, x1, 1.0));
    }

    // Registration crosses at the row ends
    if (has(fl, 8)) {
      M = max(M, cross2(p, vec2(r.x - 18.0, r.y + H * 0.18), 4.5, 0.6));
      C = max(C, cross2(p, vec2(r.x + r.z + 16.0, r.y + H * 0.62), 4.5, 0.6));
    }

    // Halftone cluster on a 45 degree grid, radius falling outward
    if (has(fl, 4)) {
      vec2 c = vec2(r.x + r.z * (0.25 + 0.5 * hash(seed + 9.0)), r.y + H * 1.45);
      float R = H * 0.5;
      vec2 g = mat2(0.7071, -0.7071, 0.7071, 0.7071) * (p - c) / 3.6;
      vec2 cell = fract(g) - 0.5;
      float d = length(p - c) / R;
      float rad = (1.0 - d) * 0.42;
      float hd = (d < 1.0 && length(cell) < rad) ? 1.0 : 0.0;
      M = max(M, hd); Y = max(Y, hd);
    }
  }

  vec3 pc = alt > 0.5 ? uPlates[0] : vec3(0.361, 0.486, 1.0);
  vec3 pm = alt > 0.5 ? uPlates[1] : vec3(0.102, 0.184, 0.604);
  vec3 py = alt > 0.5 ? uPlates[2] : vec3(0.788, 0.792, 0.910);
  if (uDark > 0.5) {
    // Emissive hologram: plates are light, the key takes the brighter
    vec3 L = pc * C * 0.85 + pm * M * 0.85 + py * Y * 0.7;
    L = max(clamp(L, 0.0, 1.0), max(inkCol * inkW, vec3(K * 0.9)));
    float al = max(max(L.r, L.g), L.b);
    if (al < 0.003) discard;
    outColor = vec4(L / al, al);            // under screen blend: 1-(1-b)(1-L)
  } else {
    // Ink overprint: each plate dyes the paper, then the plates multiply
    vec3 rgb = mix(vec3(1.0), pc, C * 0.92) * mix(vec3(1.0), pm, M * 0.92) * mix(vec3(1.0), py, Y * 0.92);
    rgb *= mix(vec3(1.0), inkCol, inkW);
    rgb *= 1.0 - K * 0.9;
    float al = 1.0 - min(min(rgb.r, rgb.g), rgb.b);
    if (al < 0.003) discard;
    outColor = vec4(1.0 - (1.0 - rgb) / al, al);  // under multiply blend: b * rgb
  }
}`;

export function createHolo(host: HTMLElement, words: HTMLElement[], pxScale: number, plates: HoloPlates = PRINT_PLATES): HoloLayer | null {
  const plateRgb = new Float32Array(plates.flatMap(hex01));
  if (!words.length) return null;
  const W = host.offsetWidth + MARGIN * 2, H = host.offsetHeight + MARGIN * 2;
  const scale = Math.min(Math.max(pxScale, 1), 3.5);

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  canvas.className = "vs-holo";
  Object.assign(canvas.style, { position: "absolute", left: `${-MARGIN}px`, top: `${-MARGIN}px`, width: `${W}px`, height: `${H}px`, pointerEvents: "none" });
  const dark = prefersDark();
  canvas.style.mixBlendMode = dark ? "screen" : "multiply";

  const gl = canvas.getContext("webgl2", { premultipliedAlpha: false, alpha: true, antialias: false });
  if (!gl) return null;

  /* Glyph mask: same font and position as the DOM. Baseline = box top + ascent. */
  const mask = document.createElement("canvas");
  mask.width = canvas.width;
  mask.height = canvas.height;
  const ctx = mask.getContext("2d");
  if (!ctx) return null;
  ctx.scale(scale, scale);
  ctx.fillStyle = "#fff";
  for (const el of words) {
    const cs = getComputedStyle(el);
    ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const ascent = ctx.measureText(el.textContent ?? "").fontBoundingBoxAscent;
    ctx.fillText(el.textContent ?? "", el.offsetLeft + MARGIN, el.offsetTop + MARGIN + ascent);
  }

  let program: WebGLProgram, texture: WebGLTexture;
  try {
    program = createProgram(gl, VS, FS);
    texture = createTexture(gl, mask, { flipY: false });
  } catch {
    return null;    // compile failed: the layer does not exist
  }
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(program, "aPos");
  const u = (name: string) => gl.getUniformLocation(program, name);
  const U = {
    mask: u("uMask"), canvas: u("uCanvas"), scale: u("uScale"), count: u("uCount"),
    rect: u("uRect"), param: u("uParam"), ink: u("uInk"), frame: u("uFrame"), dark: u("uDark"), plates: u("uPlates"),
  };
  host.appendChild(canvas);

  const rects = new Float32Array(MAX_REGIONS * 4);
  const params = new Float32Array(MAX_REGIONS * 4);
  const inks = new Float32Array(MAX_REGIONS * 3);
  let blank = true;

  return {
    draw(regions, frame) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      if (!regions.length) {
        if (!blank) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); blank = true; }
        return;
      }
      blank = false;
      const n = Math.min(regions.length, MAX_REGIONS);
      for (let i = 0; i < n; i++) {
        const r = regions[i];
        rects.set([r.x + MARGIN, r.y + MARGIN, r.w, r.h], i * 4);
        params.set([r.k, r.seed, r.flags, r.kind], i * 4);
        inks.set(r.ink, i * 3);
      }
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(U.mask, 0);
      gl.uniform2f(U.canvas, W, H);
      gl.uniform1f(U.scale, scale);
      gl.uniform1i(U.count, n);
      gl.uniform4fv(U.rect, rects);
      gl.uniform4fv(U.param, params);
      gl.uniform3fv(U.ink, inks);
      gl.uniform1f(U.frame, frame);
      const darkNow = prefersDark();
      canvas.style.mixBlendMode = darkNow ? "screen" : "multiply";
      gl.uniform1f(U.dark, darkNow ? 1 : 0);
      gl.uniform3fv(U.plates, plateRgb);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    destroy() {
      gl.deleteTexture(texture);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      canvas.remove();
    },
  };
}