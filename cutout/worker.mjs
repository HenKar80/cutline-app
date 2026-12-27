// Finds the person or thing in one picture, away from the page so playback never waits for it. Everything runs on this computer, no picture is sent anywhere.
import * as ort from './ort.mjs';
const S = 320, MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];
ort.env.wasm.numThreads = 1; ort.env.wasm.wasmPaths = { wasm: new URL('./ort-wasm-simd-threaded.wasm', import.meta.url).href };
let ses = null;
const open = () => ses || (ses = ort.InferenceSession.create(new URL('./u2netp.onnx', import.meta.url).href, { executionProviders: ['wasm'] }).catch(e => { ses = null; throw e; }));

// averages the picture down (or up) to S x S
function small(d, w, h) {
  const x = new Float32Array(3 * S * S), n = S * S;
  for (let j = 0; j < S; j++) {
    const y0 = Math.floor(j * h / S), y1 = Math.max(y0 + 1, Math.floor((j + 1) * h / S));
    for (let i = 0; i < S; i++) {
      const x0 = Math.floor(i * w / S), x1 = Math.max(x0 + 1, Math.floor((i + 1) * w / S)); let r = 0, g = 0, b = 0, c = 0;
      for (let y = y0; y < y1 && y < h; y++) for (let q = x0; q < x1 && q < w; q++) { const o = (y * w + q) * 4; r += d[o]; g += d[o + 1]; b += d[o + 2]; c++; }
      const k = j * S + i, m = 1 / (255 * Math.max(1, c)); x[k] = (r * m - MEAN[0]) / STD[0]; x[n + k] = (g * m - MEAN[1]) / STD[1]; x[2 * n + k] = (b * m - MEAN[2]) / STD[2];
    }
  }
  return x;
}
// drops loose specks: only parts that are at least a twelfth of the biggest one stay
function clean(m) {
  const id = new Int32Array(S * S), st = new Int32Array(S * S), size = [0]; let n = 0, big = 0;
  for (let s = 0; s < S * S; s++) {
    if (id[s] || m[s] < 0.4) continue; let top = 0, c = 0; st[top++] = s; id[s] = ++n;
    while (top) { const p = st[--top], x = p % S; c++; const go = q => { if (!id[q] && m[q] >= 0.4) { id[q] = n; st[top++] = q; } }; if (x) go(p - 1); if (x < S - 1) go(p + 1); if (p >= S) go(p - S); if (p < S * S - S) go(p + S); }
    size.push(c); big = Math.max(big, c);
  }
  const near = (p, x) => id[p] || (x && id[p - 1]) || (x < S - 1 && id[p + 1]) || (p >= S && id[p - S]) || (p < S * S - S && id[p + S]) || 0;
  for (let p = 0; p < S * S; p++) { const k = near(p, p % S); if (k ? size[k] < big / 12 : m[p] < 0.4) m[p] = 0; }
}
function box(a, w, h, r) {
  const t = new Float32Array(w * h), o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { let s = 0, c = 0; const b = y * w; for (let x = 0; x < Math.min(r, w); x++) { s += a[b + x]; c++; } for (let x = 0; x < w; x++) { if (x + r < w) { s += a[b + x + r]; c++; } if (x - r - 1 >= 0) { s -= a[b + x - r - 1]; c--; } t[b + x] = s / c; } }
  for (let x = 0; x < w; x++) { let s = 0, c = 0; for (let y = 0; y < Math.min(r, h); y++) { s += t[y * w + x]; c++; } for (let y = 0; y < h; y++) { if (y + r < h) { s += t[(y + r) * w + x]; c++; } if (y - r - 1 >= 0) { s -= t[(y - r - 1) * w + x]; c--; } o[y * w + x] = s / c; } }
  return o;
}
// brings the shape up to the size of the picture and lets its edge follow the edges in the picture (guided filter)
function sharpen(m, d, w, h) {
  const N = w * h, p = new Float32Array(N), I = new Float32Array(N);
  for (let y = 0; y < h; y++) {
    const fy = Math.max(0, Math.min(S - 1, (y + 0.5) * S / h - 0.5)), y0 = Math.floor(fy), y1 = Math.min(S - 1, y0 + 1), v = fy - y0;
    for (let x = 0; x < w; x++) { const fx = Math.max(0, Math.min(S - 1, (x + 0.5) * S / w - 0.5)), x0 = Math.floor(fx), x1 = Math.min(S - 1, x0 + 1), u = fx - x0, k = y * w + x, o = k * 4;
      p[k] = (m[y0 * S + x0] * (1 - u) + m[y0 * S + x1] * u) * (1 - v) + (m[y1 * S + x0] * (1 - u) + m[y1 * S + x1] * u) * v; I[k] = (0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2]) / 255; }
  }
  const r = Math.max(2, Math.round(Math.max(w, h) / 160)), mul = (a, b) => { const o = new Float32Array(N); for (let i = 0; i < N; i++) o[i] = a[i] * b[i]; return o; };
  const mI = box(I, w, h, r), mp = box(p, w, h, r), cI = box(mul(I, I), w, h, r), cp = box(mul(I, p), w, h, r), a = new Float32Array(N), b = new Float32Array(N);
  for (let i = 0; i < N; i++) { a[i] = (cp[i] - mI[i] * mp[i]) / (cI[i] - mI[i] * mI[i] + 2e-3); b[i] = mp[i] - a[i] * mI[i]; }
  const ma = box(a, w, h, r), mb = box(b, w, h, r), out = new Uint8ClampedArray(N * 4); let full = 0;
  const e = new Float32Array(N); for (let i = 0; i < N; i++) e[i] = Math.max(0, Math.min(1, ma[i] * I[i] + mb[i]));
  const es = box(box(e, w, h, 2), w, h, 2);   // a calm outline: the shape is often one solid colour, where every little wobble shows
  for (let i = 0; i < N; i++) { const q = es[i] * 1.8 - 0.4; out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = 255; out[i * 4 + 3] = q * 255; if (q > 0.5) full++; }
  return { out, part: full / N };
}
self.onmessage = async e => {
  const { id, w, h, d } = e.data;
  try {
    const s = await open(); if (!d) return self.postMessage({ id, ready: true });
    const t0 = performance.now(), res = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', small(d, w, h), [1, 3, S, S]) });
    const m = Float32Array.from(res[s.outputNames[0]].data); let sum = 0, n = 0, weak = 0;
    for (let i = 0; i < m.length; i++) { if (m[i] > 0.5) { n++; sum += m[i]; } if (m[i] > 0.15) weak++; }
    const sure = n ? n / Math.max(1, weak) : 0; clean(m);
    const { out, part } = sharpen(m, d, w, h), ok = part > 0.01 && part < 0.85 && sure > 0.4;   // too small to see, nearly everything, or unsure: nothing to cut out (same limits as on the iPhone)
    self.postMessage({ id, ok, part, sure, ms: performance.now() - t0, w, h, out: ok ? out : null }, ok ? [out.buffer] : []);
  } catch (x) { self.postMessage({ id, err: String(x && x.message || x) }); }
};
