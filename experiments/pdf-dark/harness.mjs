// Runs in Chromium. Renders one PDF page in the five ways measured in report.md and compares the pixels.
import * as pdfjs from "/pdfjs/build/pdf.mjs";
pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/build/pdf.worker.mjs";
const OPS = pdfjs.OPS;
// pdf.js paces a render with requestAnimationFrame, which headless Chromium ties to 60 Hz: every render would take a multiple of
// 16.7 ms whatever it costs. For the timings the frame is replaced by a task, the same for every candidate.
window.requestAnimationFrame = (cb) => setTimeout(() => cb(performance.now()), 0);

const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
const toHex = (r) => "#" + r.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
const lin = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const relLum = (r) => 0.2126 * lin(r[0]) + 0.7152 * lin(r[1]) + 0.0722 * lin(r[2]);
const contrast = (a, b) => { const x = relLum(a), y = relLum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

function rgbToHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}
function hslToRgb([h, s, l]) {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}
/** Candidate B colour map: greys go between the theme's text and page colours by luminance (what pageColors does);
 *  a coloured value keeps its hue and saturation and has its lightness turned over, so red text stays red and
 *  readable, and a pale fill becomes a dark tint of itself. */
function makeMapper(fg, bg) {
  const F = hex(fg), B = hex(bg);
  return (s) => {
    if (typeof s !== "string" || !/^#[0-9a-f]{6}$/i.test(s)) return s;
    const rgb = hex(s);
    const [h, sat, l] = rgbToHsl(rgb);
    if (sat < 0.08) {
      const t = Math.sqrt(relLum(rgb)); // 0 black .. 1 white, perceptual
      return toHex(F.map((f, i) => f + (B[i] - f) * t));
    }
    const l2 = 1 - 0.75 * l;
    return toHex(hslToRgb([h, sat * Math.min(1, l2 / 0.5), l2])); // a dark result is also less saturated
  };
}

const PAINT = new Set([OPS.fill, OPS.eoFill, OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke, OPS.shadingFill, OPS.showText, OPS.showSpacedText, OPS.nextLineShowText, OPS.nextLineSetSpacingShowText]);
const IMAGES = new Set([OPS.paintImageXObject, OPS.paintImageMaskXObject, OPS.paintImageMaskXObjectGroup, OPS.paintImageXObjectRepeat, OPS.paintImageMaskXObjectRepeat, OPS.paintSolidColorImageMask, OPS.paintInlineImageXObject, OPS.paintInlineImageXObjectGroup]);
const isPaintOp = (fn, args) => PAINT.has(fn) || IMAGES.has(fn) || (fn === OPS.constructPath && args && args[0] !== OPS.endPath);

/** Tracks, for the operation about to run, how deep inside a form XObject it is. The filter is called in order, once
 *  per operation (twice for an operation that waits for an object, hence the index check). */
function depthTracker() {
  const st = { depth: 0, last: -1, entered: false };
  st.step = (i, list) => {
    if (i === st.last) return;
    st.last = i;
    const fn = list.fnArray[i];
    if (fn === OPS.paintFormXObjectBegin) { st.depth++; st.entered = st.depth === 1; }
    else if (fn === OPS.paintFormXObjectEnd) st.depth--;
  };
  return st;
}

function newCanvas(w, h) { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; }

async function renderOriginal(page, viewport, canvas) {
  await page.render({ canvas, viewport }).promise;
}
async function renderA(page, viewport, canvas, th) {
  await page.render({ canvas, viewport, pageColors: { background: th.bg, foreground: th.fg } }).promise;
}
/** Candidate B: the 2D context is wrapped; fill and stroke colours set outside a form XObject go through the map. */
async function renderB(page, viewport, canvas, th, backdrop) {
  const map = makeMapper(th.fg, th.bg);
  const real = canvas.getContext("2d", { alpha: false });
  const tr = depthTracker();
  let origFill = "#000000", origStroke = "#000000";
  const stack = [];
  const proxy = new Proxy(real, {
    get(t, k) {
      const v = t[k];
      if (k === "save") return () => { stack.push([origFill, origStroke]); t.save(); if (tr.entered) { tr.entered = false; t.fillStyle = origFill; t.strokeStyle = origStroke; } };
      if (k === "restore") return () => { const s = stack.pop(); if (s) [origFill, origStroke] = s; t.restore(); };
      return typeof v === "function" ? v.bind(t) : v;
    },
    set(t, k, v) {
      if (k === "fillStyle") { origFill = v; t[k] = tr.depth > 0 ? v : map(v); }
      else if (k === "strokeStyle") { origStroke = v; t[k] = tr.depth > 0 ? v : map(v); }
      else t[k] = v;
      return true;
    },
  });
  canvas.getContext = () => proxy;
  // pdf.js fills the page with `background` through the same context, so white goes in and comes out as the theme page colour
  let lastI = -1, awaitBox = false;
  await page.render({
    canvas, viewport, background: "#ffffff",
    operationsFilter: (i, l) => {
      const fresh = i !== lastI; lastI = i;
      tr.step(i, l);
      if (backdrop && fresh) {
        const fn = l.fnArray[i], a = l.argsArray[i];
        if (fn === OPS.paintFormXObjectBegin && tr.depth === 1) awaitBox = true;
        else if (awaitBox && fn === OPS.constructPath && a[0] === OPS.endPath && a[2]) {
          // the form's /BBox as pdf.js turns it into a clip: filled white, in the form's own user space (the context's current transform)
          awaitBox = false; const [x0, y0, x1, y1] = a[2];
          real.save(); real.fillStyle = "#ffffff"; real.fillRect(x0, y0, x1 - x0, y1 - y0); real.restore();
        }
      }
      return true;
    },
  }).promise;
  delete canvas.getContext;
}
/** Candidate C: pageColors for everything except images and the inside of form XObjects; those are drawn again,
 *  unfiltered, on a transparent canvas laid over. `backdrop`: the form's box is first filled white on that canvas. */
async function renderC(page, viewport, canvas, th, backdrop) {
  const t1 = depthTracker();
  await page.render({
    canvas, viewport, pageColors: { background: th.bg, foreground: th.fg },
    operationsFilter: (i, l) => { t1.step(i, l); const fn = l.fnArray[i]; return !(isPaintOp(fn, l.argsArray[i]) && (t1.depth > 0 || IMAGES.has(fn))); },
  }).promise;
  const over = newCanvas(canvas.width, canvas.height);
  over.getContext("2d", { alpha: true });
  const t2 = depthTracker();
  const boxes = []; let awaitBox = false;
  let ctm = viewport.transform.slice(); const ctmStack = [];
  const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  await page.render({
    canvas: over, viewport, background: "rgba(0,0,0,0)",
    operationsFilter: (i, l) => {
      const before = t2.last;
      t2.step(i, l);
      const fn = l.fnArray[i], a = l.argsArray[i];
      if (i !== before) {
        if (fn === OPS.save) ctmStack.push(ctm);
        else if (fn === OPS.restore) ctm = ctmStack.pop() ?? ctm;
        else if (fn === OPS.transform) ctm = mul(ctm, a);
        else if (fn === OPS.paintFormXObjectBegin) { ctmStack.push(ctm); if (a[0]) ctm = mul(ctm, a[0]); if (t2.depth === 1) awaitBox = true; }
        else if (fn === OPS.paintFormXObjectEnd) ctm = ctmStack.pop() ?? ctm;
        else if (awaitBox && fn === OPS.constructPath && a[0] === OPS.endPath && a[2]) {
          // pdf.js turns the form's /BBox into a clip rectangle right after the begin: the figure's box, in user space
          awaitBox = false; const [x0, y0, x1, y1] = a[2];
          const pts = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => [ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]]);
          boxes.push([Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))]);
        }
      }
      return !isPaintOp(fn, a) || t2.depth > 0 || IMAGES.has(fn);
    },
  }).promise;
  const ctx = canvas.getContext("2d");
  if (backdrop) { ctx.save(); ctx.fillStyle = "#ffffff"; for (const b of boxes) ctx.fillRect(b[0], b[1], b[2] - b[0], b[3] - b[1]); ctx.restore(); }
  ctx.drawImage(over, 0, 0);
  return boxes;
}

const px = (c) => c.getContext("2d").getImageData(0, 0, c.width, c.height);

/** Pixel statistics of `got` against the original render, over the box that holds the content in the original. */
function compare(orig, got, th) {
  const o = px(orig).data, g = px(got).data, w = orig.width, h = orig.height;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if (o[i] < 250 || o[i + 1] < 250 || o[i + 2] < 250) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
  if (x1 < 0) return null;
  const B = hex(th.bg);
  let n = 0, same = 0, near = 0, inkN = 0, inkLight = 0, bestC = 0, sumDiff = 0, colouredKept = 0, colouredN = 0, hueOk = 0;
  let minC = 99; const contrasts = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = (y * w + x) * 4; n++;
    const d = Math.max(Math.abs(o[i] - g[i]), Math.abs(o[i + 1] - g[i + 1]), Math.abs(o[i + 2] - g[i + 2]));
    sumDiff += d; if (d === 0) same++; if (d <= 3) near++;
    // "ink": strongly non-white in the original
    if (relLum([o[i], o[i + 1], o[i + 2]]) < 0.2) {
      inkN++;
      const c = contrast([g[i], g[i + 1], g[i + 2]], B); contrasts.push(c);
      if (c >= 4.5) inkLight++;
    }
    const [, s] = rgbToHsl([o[i], o[i + 1], o[i + 2]]);
    if (s > 0.5 && relLum([o[i], o[i + 1], o[i + 2]]) < 0.7) { colouredN++; const [h0] = rgbToHsl([o[i], o[i + 1], o[i + 2]]); const [h1, s1] = rgbToHsl([g[i], g[i + 1], g[i + 2]]); if (s1 > 0.3 && Math.min(Math.abs(h0 - h1), 360 - Math.abs(h0 - h1)) < 25) hueOk++; }
  }
  contrasts.sort((a, b) => a - b);
  const med = contrasts.length ? contrasts[contrasts.length >> 1] : null;
  // the page background in the render: the most common colour of the render's corner
  return { region: [x0, y0, x1, y1], pixels: n, identicalPct: +(100 * same / n).toFixed(1), within3Pct: +(100 * near / n).toFixed(1), meanAbsDiff: +(sumDiff / n).toFixed(1), darkInkPixels: inkN, darkInkContrastMedian: med && +med.toFixed(1), darkInkAtLeast45Pct: inkN ? +(100 * inkLight / inkN).toFixed(1) : null, colouredPixels: colouredN, colouredHueKeptPct: colouredN ? +(100 * hueOk / colouredN).toFixed(1) : null };
}
/** Same, restricted to given device-space boxes (images' boxes) – every pixel there must be identical. */
function regionStats(orig, got, box) {
  const [x0, y0, x1, y1] = box.map(Math.round);
  const o = orig.getContext("2d").getImageData(x0, y0, x1 - x0, y1 - y0).data, g = got.getContext("2d").getImageData(x0, y0, x1 - x0, y1 - y0).data;
  let same = 0, n = o.length / 4, maxD = 0;
  for (let i = 0; i < o.length; i += 4) { const d = Math.max(Math.abs(o[i] - g[i]), Math.abs(o[i + 1] - g[i + 1]), Math.abs(o[i + 2] - g[i + 2])); if (d === 0) same++; if (d > maxD) maxD = d; }
  return { identicalPct: +(100 * same / n).toFixed(2), maxChannelDiff: maxD, pixels: n };
}

const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];

window.run = async ({ url, pageNo = 1, scale = 2, th, reps = 5, shots = true, wantTimes = true, inner = null }) => {
  const task = pdfjs.getDocument({ url, standardFontDataUrl: "/pdfjs/standard_fonts/", cMapUrl: "/pdfjs/cmaps/", cMapPacked: true });
  const doc = await task.promise;
  const page = await doc.getPage(pageNo);
  const viewport = page.getViewport({ scale });
  const W = Math.floor(viewport.width), H = Math.floor(viewport.height);
  const diag = { F: async (p, v, c) => { await p.render({ canvas: c, viewport: v, operationsFilter: () => true }).promise; },
    P: async (p, v, c) => { const real = c.getContext("2d", { alpha: false }); const px = new Proxy(real, { get: (t, k) => (typeof t[k] === "function" ? t[k].bind(t) : t[k]), set: (t, k, val) => ((t[k] = val), true) }); c.getContext = () => px; await p.render({ canvas: c, viewport: v }).promise; delete c.getContext; } };
  const modes = window.diagOnly ? { original: renderOriginal, ...diag, B: (p, v, c, t) => renderB(p, v, c, t, false) } : { original: renderOriginal, A: renderA, B: (p, v, c, t) => renderB(p, v, c, t, false), Bw: (p, v, c, t) => renderB(p, v, c, t, true), C: (p, v, c, t) => renderC(p, v, c, t, false), Cw: (p, v, c, t) => renderC(p, v, c, t, true) };
  const canvases = {}, times = {}, extra = {};
  for (const [name, fn] of Object.entries(modes)) {
    const c = newCanvas(W, H); canvases[name] = c;
    let t0 = performance.now(); extra[name] = await fn(page, viewport, c, th); times[name] = { cold: +(performance.now() - t0).toFixed(1) };
    if (wantTimes) {
      const ts = [];
      for (let r = 0; r < reps; r++) { const cc = newCanvas(W, H); const s = performance.now(); await fn(page, viewport, cc, th); ts.push(performance.now() - s); }
      times[name].warmMedian = +median(ts).toFixed(1);
    }
  }
  const out = { size: [W, H], times, stats: {}, images: {}, boxes: extra.Cw };
  // image / form boxes in device pixels from pdf.js itself
  const rec = newCanvas(W, H);
  const rt = page.render({ canvas: rec, viewport, recordImages: true });
  await rt.promise;
  const coords = page.imageCoordinates?.images ?? page.imageCoordinates ?? null;
  out.imageCoordinates = coords ? Array.from(coords.coords ?? coords).map((v) => +v) : null;
  for (const name of ["A", "B", "Bw", "C", "Cw"]) if (canvases[name]) out.stats[name] = compare(canvases.original, canvases[name], th);
  if (inner === "auto") for (const name of ["A", "B", "Bw", "C", "Cw"]) { const r = out.stats[name]?.region; if (!r) continue; out.stats[name].inner = regionStats(canvases.original, canvases[name], [r[0] + 4, r[1] + 4, r[2] - 4, r[3] - 4]); }
  if (shots) for (const [name, c] of Object.entries(canvases)) out.images[name] = c.toDataURL("image/png");
  await task.destroy();
  return out;
};
/** What each candidate does to a given colour, and the contrast of the result against the theme's page colour. */
window.colourTable = (th, colours) => {
  const map = makeMapper(th.fg, th.bg), F = hex(th.fg), B = hex(th.bg);
  return colours.map((c) => {
    const rgb = hex(c);
    const t = relLum(rgb); // pageColors: luminance of the colour (sRGB-linearised channels), then fg + (bg - fg) * t
    const a = toHex(F.map((f, i) => f + (B[i] - f) * t)), b = map(c);
    return { colour: c, A: a, contrastA: +contrast(hex(a), B).toFixed(2), B: b, contrastB: +contrast(hex(b), B).toFixed(2), original: +contrast(rgb, hex("#ffffff")).toFixed(2) };
  });
};
window.ready = true;
