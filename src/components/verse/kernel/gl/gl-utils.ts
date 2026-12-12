type GL = WebGLRenderingContext | WebGL2RenderingContext;

// ---------------------------------------------------------------------------
// DPR — every GL layer caps device pixel ratio at 2 (retina is enough; 3×
// canvases triple the fill cost for invisible gains). Single source of truth.
// ---------------------------------------------------------------------------
export const MAX_DPR = 2;
export const clampedDpr = () => Math.min(window.devicePixelRatio || 1, MAX_DPR);

// ---------------------------------------------------------------------------
// Shaders — compile + link, throwing with the driver's info log so callers
// can degrade silently (house convention: a failed GL layer simply vanishes).
// ---------------------------------------------------------------------------
export function createShader(gl: GL, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("createShader failed");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
    throw new Error(gl.getShaderInfoLog(shader) ?? "shader compile failed");
  return shader;
}

export function createProgram(gl: GL, vsSrc: string, fsSrc: string) {
  const vertex = createShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fragment = createShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const program = gl.createProgram();
  if (!program) throw new Error("createProgram failed");
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw new Error(gl.getProgramInfoLog(program) ?? "program link failed");
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  return program;
}

// ---------------------------------------------------------------------------
// Textures — LINEAR + CLAMP_TO_EDGE house defaults.
//   flipY:   y-up quad UVs pass true; LiquidLens/RingGL
//            keep v=0 at the top row to match y-down DOM rects (false).
//   mipmap:  NPOT mipmaps need WebGL2 — only request it there. Used by ring
//            facets that minify well below 1:1 during the spin.
// UNPACK_FLIP_Y_WEBGL is context state, so it is written explicitly on every
// upload — two layers with opposite conventions can share one context safely.
// ---------------------------------------------------------------------------
export function createTexture(
  gl: GL,
  image: TexImageSource,
  opts: { flipY?: boolean; mipmap?: boolean; srgb?: boolean } = {},
) {
  const texture = gl.createTexture();
  if (!texture) throw new Error("createTexture failed");
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, opts.flipY === true);
  const internalFormat =
    opts.srgb && typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext
      ? gl.SRGB8_ALPHA8
      : gl.RGBA;
  gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, gl.RGBA, gl.UNSIGNED_BYTE, image);
  if (opts.mipmap) {
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  } else {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  }
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return texture;
}

// ---------------------------------------------------------------------------
// Decoding — texImage2D from an HTMLImageElement decodes the file SYNCHRONOUSLY
// on the main thread inside the upload call (~20-60ms per 2K bake; the opening
// act plays right through that window). createImageBitmap moves the decode off
// the main thread, leaving the upload as a plain copy.
//   flipY: WebGL ignores UNPACK_FLIP_Y_WEBGL for ImageBitmap sources (their
//   orientation is baked at decode) — so callers pass flipY BOTH here (bitmap
//   path bakes it) and to createTexture (fallback path uses the pixelstore
//   flag); whichever mechanism applies wins, the other is a no-op.
// ---------------------------------------------------------------------------
export type TexSource = ImageBitmap | HTMLImageElement;
export type TexPriority = "high" | "low" | "auto";

// Prefer avif/webp. A bare */* Accept lets some optimizers downconvert webp to jpeg.
const IMAGE_ACCEPT = "image/avif,image/webp,image/apng,image/*,*/*;q=0.8";
// Coalesce in-flight fetches of the same texture. Each caller still decodes its own bitmap.
const inflightBlobs = new Map<string, Promise<Blob>>();

function fetchTexBlob(src: string, priority?: TexPriority): Promise<Blob> {
  const existing = inflightBlobs.get(src);
  if (existing) return existing;
  const req = fetch(src, {
    headers: { Accept: IMAGE_ACCEPT },
    priority,
  })
    .then((r) => {
      if (!r.ok) throw new Error(`Unable to load ${src}`);
      return r.blob();
    })
    .finally(() => {
      if (inflightBlobs.get(src) === req) inflightBlobs.delete(src);
    });
  inflightBlobs.set(src, req);
  return req;
}

export function loadTexSource(
  src: string,
  opts: { flipY?: boolean; priority?: TexPriority } = {},
): Promise<TexSource> {
  if (typeof createImageBitmap !== "function") return loadImage(src, opts.priority);
  return fetchTexBlob(src, opts.priority).then((blob) =>
    createImageBitmap(blob, {
      imageOrientation: opts.flipY ? "flipY" : "none",
      premultiplyAlpha: "none", // uploads expect unpremultiplied texels
    }),
  );
}

/** Release a decoded source once uploaded — a 2K ImageBitmap pins ~10MB. */
export function closeTexSource(source: TexSource) {
  if ("close" in source) source.close();
}

function loadImage(src: string, priority?: TexPriority) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    if (priority) image.fetchPriority = priority;
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Unable to load ${src}`));
    image.src = src;
  });
}