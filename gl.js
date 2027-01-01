// Cutline GPU transitions (WebGL2). One shader draws every transition from the CutlineFX.params() description:
// up to two layers (outgoing / incoming clip) with their own scale, offset and alpha, true multi-tap velocity blur (directional and radial),
// mirrored edges, chromatic dispersion, highlight bloom, an optional moving mask shape and a photographic grade (negative, B&W, contrast, exposure in stops, flash).
// Used by the live preview and by the export, so both match.
window.CutlineGL = (function () {
  const VS = `#version 300 es
in vec2 a; out vec2 v; void main(){ v = a * 0.5 + 0.5; gl_Position = vec4(a, 0.0, 1.0); }`;
  const FS = `#version 300 es
precision highp float;
in vec2 v; out vec4 o;
uniform sampler2D T0; uniform sampler2D T1;
uniform vec2 R;
uniform vec2 TS[2]; uniform mat2 TM[2]; uniform float TC[2]; uniform float OY[2];
uniform int NL; uniform int LT[2]; uniform int LF[2]; uniform float LK[2]; uniform vec2 LO[2]; uniform float LA[2];
uniform vec2 B; uniform float Z; uniform float N; uniform float D; uniform float G; uniform float X; uniform float A;
uniform int MON; uniform int MH; uniform float ML; uniform float MT; uniform float MS; uniform int MK; uniform float MP; uniform float MB;
uniform vec4 GR;   // neg, bw, contrast, flash
uniform float GE;  // exposure in stops
uniform int LB[2]; uniform int LC[2]; uniform sampler2D CUT;   // Cutout Flash and Flicker: only the subject of this layer; 1 = as filmed, 2 = white, 3 = negative (same numbers as Compositor.swift)
uniform int LON; uniform vec4 LV; uniform vec4 LW; uniform int LCI;   // light leak: (env, intensity, spread, softness), (burn, seed, time, mode), colour set
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vn(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return s; }
vec3 pal(float e){
  vec3 c0, c1, c2, c3;
  if (LCI == 1) { c0 = vec3(0.55, 0.20, 0.02); c1 = vec3(0.98, 0.55, 0.08); c2 = vec3(1.0, 0.82, 0.30); c3 = vec3(1.0, 0.96, 0.80); }
  else if (LCI == 2) { c0 = vec3(0.50, 0.10, 0.02); c1 = vec3(1.0, 0.40, 0.04); c2 = vec3(1.0, 0.60, 0.12); c3 = vec3(1.0, 0.85, 0.55); }
  else if (LCI == 3) { c0 = vec3(0.30, 0.02, 0.02); c1 = vec3(0.80, 0.10, 0.04); c2 = vec3(1.0, 0.30, 0.08); c3 = vec3(1.0, 0.65, 0.40); }
  else if (LCI == 4) { c0 = vec3(0.80, 0.75, 0.70); c1 = vec3(0.95, 0.92, 0.88); c2 = vec3(1.0, 0.98, 0.95); c3 = vec3(1.0); }
  else { c0 = vec3(0.45, 0.05, 0.02); c1 = vec3(0.95, 0.35, 0.05); c2 = vec3(1.0, 0.72, 0.25); c3 = vec3(1.0, 0.93, 0.75); }
  float x = clamp(e, 0.0, 1.0) * 3.0;
  return x < 1.0 ? mix(c0, c1, x) : x < 2.0 ? mix(c1, c2, x - 1.0) : mix(c2, c3, x - 2.0);
}
vec4 layer(int li, vec2 cc, float t, float z){
  float k = LK[li] * (1.0 + Z * z);
  vec2 s = (cc - LO[li] - B * t) / k;
  float cov = 1.0;
  if (LF[li] == 0) { vec2 a2 = abs(s); cov = (a2.x <= 0.5 && a2.y <= 0.5) ? 1.0 : 0.0; }
  vec2 d = s * R;
  int ti = LT[li];
  d.y += OY[ti];
  vec2 q = (TM[ti] * d) / TC[ti] + TS[ti] * 0.5;
  vec3 c = (ti == 0) ? texture(T0, q / TS[0]).rgb : texture(T1, q / TS[1]).rgb;
  return vec4(c, cov);
}
float wob(float vv, float side){
  if (MK == 0) return 0.0;
  if (MK == 2) return 0.22 * (vv - 0.5);
  float ph = MP + side * 2.1;
  return 0.075 * (0.55 * sin(vv * 6.3 + ph) + 0.3 * sin(vv * 13.1 + ph * 1.7) + 0.15 * sin(vv * 3.1 + ph * 0.6));
}
void main(){
  vec2 c = vec2(v.x, 1.0 - v.y) - 0.5;
  vec3 acc = vec3(0.0); float ws = 0.0;
  int n = int(N);
  for (int i = 0; i < 40; i++) {
    if (i >= n) break;
    float f = (n > 1) ? float(i) / float(n - 1) : 0.5;
    float t = f - 0.5;
    float w = 1.0 - 0.55 * abs(2.0 * t);
    vec3 col = vec3(0.0);
    for (int li = 0; li < 2; li++) {
      if (li >= NL) break;
      vec4 s;
      if (D > 0.0) {
        vec2 dir = (length(B) > 0.0005) ? normalize(B) * 0.5 : c;
        vec4 r = layer(li, c + dir * D, t, f), g = layer(li, c, t, f), b = layer(li, c - dir * D, t, f);
        s = vec4(r.r, g.g, b.b, g.a);
      } else s = layer(li, c, t, f);
      if (LC[li] > 0) {
        int ti = LT[li]; vec2 up = abs(TM[ti][0][0]) < 0.5 ? TS[ti].yx : TS[ti]; vec2 d = c * R; d.y += OY[ti];
        s.a = smoothstep(0.35, 0.65, texture(CUT, d / (TC[ti] * up) + 0.5).a);
        if (LC[li] == 3) { vec3 inv = vec3(1.0) - s.rgb; s.rgb = mix(vec3(dot(inv, vec3(0.299, 0.587, 0.114))), inv, 0.45) * 0.75 + 0.25; }
        else if (LC[li] == 2) s.rgb = vec3(1.0, 0.985, 0.95);
      }
      if (LB[li] > 199) { s.a = abs(c.x) < 0.3 && abs(c.y) < 0.25 ? 1.0 : 0.0; if (LB[li] == 201) s.rgb = vec3(0.949, 0.925, 0.890); }   // Box: one box in the middle
      else if (LB[li] > 0) {
        // Boxes: 3 x 3, filled one after the other (fx.js, L.box)
        int q = LB[li] - 100, n9 = q % 20; ivec2 g3 = ivec2(clamp(floor((c + 0.5) * 3.0), 0.0, 2.0)); int at9 = g3.y * 3 + ((q / 20) % 2 == 0 && g3.y == 1 ? 2 - g3.x : g3.x);
        s.a = at9 < n9 ? 1.0 : 0.0;
        if (q >= 40) { vec2 l3 = min(abs(c - 1.0 / 6.0), abs(c + 1.0 / 6.0)) * R; if (min(l3.x, l3.y) < max(0.5, min(R.x, R.y) / 720.0)) s = vec4(0.0, 0.0, 0.0, 1.0); }
      }
      col = mix(col, s.rgb, LA[li] * s.a);
    }
    if (MON == 1) {
      float a = (MH == 1 ? c.x : c.y) - MB * t, vv = (MH == 1 ? c.y : c.x) + 0.5;
      float dl = a - (ML + wob(vv, 0.0)), dt = (MT + wob(vv, 1.0) * 0.6) - a, d = min(dl, dt);
      float cov = MS > 0.002 ? clamp((d + 2.0 * MS) / (2.0 * MS), 0.0, 1.0) : step(0.0, d);
      vec3 mc = vv < 0.5 ? mix(vec3(0.086, 0.086, 0.102), vec3(0.031, 0.031, 0.039), vv * 2.0) : mix(vec3(0.031, 0.031, 0.039), vec3(0.063, 0.063, 0.078), (vv - 0.5) * 2.0);
      col = mix(col, mc, cov);
    }
    acc += col * w; ws += w;
  }
  vec3 col = acc / ws;
  col += max(col - 0.62, 0.0) * G;
  col *= X;
  if (LON == 1) {
    vec2 uv = c + 0.5; float env = LV.x, I = LV.y, sp = LV.z, so = LV.w, burn = LW.x, seed = LW.y, tm = LW.z; int mode = int(LW.w);
    float tot = 0.0, edge = 0.0, nn = 0.5, n2 = 0.5;
    for (int s2 = 0; s2 < 2; s2++) {
      if (mode != 4 && s2 == 1) break;
      float d = mode == 0 ? uv.x : mode == 1 ? 1.0 - uv.x : mode == 2 ? uv.y : mode == 3 ? 1.0 - uv.y : (s2 == 0 ? length(uv) : length(uv - vec2(1.0))) / 1.25;
      float n = fbm(uv * 2.4 + seed * 3.1 + vec2(tm * 0.6, -tm * 0.4)), m2 = fbm(uv * 5.1 + seed + tm * 0.3);
      nn = n; n2 = m2;
      float dd = d + (n - 0.5) * (0.35 + 0.5 * sp) + (m2 - 0.5) * 0.08;
      // one continuous sweep: a band of light enters at the chosen side, crosses the frame and leaves through the far side (it never retreats)
      float bw = 1.2 + 0.5 * sp, front = -0.3 + tm * (1.7 + bw), back = front - bw, w = 0.06 + 0.5 * so;
      float l = (1.0 - smoothstep(front - w, front + w, dd)) * smoothstep(back - w, back + w, dd);
      l *= (0.65 + 0.7 * n) * (1.0 + 1.2 * (1.0 - clamp(d, 0.0, 1.0)));
      tot += l * (mode == 4 ? 0.7 : 1.0);
      edge = max(edge, exp(-pow((dd - front) / (0.05 + 0.05 * so), 2.0)));
    }
    float Bv = tot * (0.25 + 0.85 * I) * (0.25 + 0.6 * env);
    vec3 lc = pal(Bv * 0.42 + (nn - 0.5) * 0.1);
    col = vec3(1.0) - (vec3(1.0) - col) * (vec3(1.0) - clamp(lc * Bv * 0.8, 0.0, 0.92));   // screen: light adds to the picture
    col += lc * Bv * 0.12; col *= 1.0 + 0.2 * env * I;
    col = mix(col, col * vec3(0.5, 0.28, 0.18), edge * burn * 0.55 * env);               // scorched film just ahead of the light
    col += vec3(1.0, 0.5, 0.12) * edge * burn * 0.3 * env * (0.5 + n2);
    col += (h21(uv * R + floor(tm * 30.0)) - 0.5) * 0.07 * burn * env;                     // grain
  }
  // photographic grade
  if (GR.x > 0.003) col = mix(col, vec3(1.0) - col, GR.x);
  else if (GR.x < -0.003) { col = clamp(col, 0.0, 1.0); col = col - GR.x * (1.0 - max(col.r, max(col.g, col.b)) - min(col.r, min(col.g, col.b))); }   // Directional Flash: lightness only
  if (GR.y > 0.003) col = mix(col, vec3(dot(col, vec3(0.299, 0.587, 0.114))), GR.y);
  if (GR.z > 0.003) { vec3 cc2 = (col - 0.5) * (1.0 + 1.6 * GR.z) + 0.5; vec3 sc = col * col * (3.0 - 2.0 * col); col = mix(col, mix(cc2, sc, 0.5), min(1.0, 0.4 + GR.z)); }
  if (abs(GE) > 0.003) { col *= exp2(GE); col = mix(col, vec3(0.8) + 0.2 * tanh((col - 0.8) / 0.2), step(vec3(0.8), col)); }   // exposure in stops with a soft shoulder
  if (GR.w > 0.003) col = vec3(1.0) - (vec3(1.0) - col) * (1.0 - clamp(GR.w, 0.0, 1.0));
  o = vec4(clamp(col, 0.0, 1.0), A);
}`;
  function sh(gl, type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
  // An iPhone HDR clip that goes straight into the GPU comes out too bright, with the highlights burnt to white: the picture flashed at every transition.
  // A 2D canvas turns HDR into normal colours exactly like the player does, so HDR frames take that way. Normal clips go straight in as before.
  const SDR = { bt709: 1, smpte170m: 1, 'iec61966-2-1': 1 }, known = new WeakMap();
  const isSdr = s => {
    if (window.VideoFrame && s instanceof VideoFrame) { const t = s.colorSpace && s.colorSpace.transfer; return t !== 'hlg' && t !== 'pq'; }
    if (window.CutlineNative || !(s instanceof HTMLVideoElement)) return true;   // the iPhone app's editing copies are normal colour already
    const k = known.get(s); if (k && k.src === s.currentSrc) return k.sdr;
    let sdr = false; try { const f = new VideoFrame(s); sdr = !!SDR[f.colorSpace && f.colorSpace.transfer]; f.close(); } catch (e) {}
    known.set(s, { src: s.currentSrc, sdr }); return sdr;
  };
  const normal = (flat, i, s, w, h) => {
    if (isSdr(s)) return s; const k = s instanceof HTMLVideoElement ? Math.min(1, 2560 / Math.max(w, h)) : 1, W = Math.round(w * k), H = Math.round(h * k), c = flat[i] || (flat[i] = document.createElement('canvas'));
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } c.getContext('2d', { alpha: false }).drawImage(s, 0, 0, W, H); return c;
  };
  // a frame that is kept for later (the edges of a cut in the export), in normal colours too
  const still = (s, w, h) => isSdr(s) ? createImageBitmap(s) : Promise.resolve(normal([], 0, s, w, h));
  function create(canvas) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    if (!gl) return null;
    const pr = gl.createProgram(); gl.attachShader(pr, sh(gl, gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl, gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
    gl.useProgram(pr);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const U = {}; ['T0', 'T1', 'R', 'TS', 'TM', 'TC', 'OY', 'NL', 'LT', 'LF', 'LK', 'LO', 'LA', 'B', 'Z', 'N', 'D', 'G', 'X', 'A', 'MON', 'MH', 'ML', 'MT', 'MS', 'MK', 'MP', 'MB', 'GR', 'GE', 'LON', 'LV', 'LW', 'LCI', 'LC', 'LB', 'CUT'].forEach(n => { U[n] = gl.getUniformLocation(pr, n); });
    const mk = unit => { gl.activeTexture(gl.TEXTURE0 + unit); const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); return t; };
    const tex = [mk(0), mk(1)], tcut = mk(2); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); let cutOn = null;
    const IDX = { out: 0, in: 1 }, info = [null, null];
    const flat = [null, null];
    gl.uniform1i(U.T0, 0); gl.uniform1i(U.T1, 1); gl.uniform1i(U.CUT, 2);
    return {
      gl, canvas,
      // upload a frame (video element, VideoFrame, ImageBitmap or canvas) of size w x h, stored rotated by rot degrees
      set(which, source, w, h, rot, oy) {
        const i = IDX[which]; source = normal(flat, i, source, w, h); gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, tex[i]);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        info[i] = { w, h, rot: rot || 0, oy: oy || 0 };
      },
      // the shape of a person or thing (cutout.js), upright, covering the whole picture
      setCut(m) { if (!m || m === cutOn) return; gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, tcut); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, m); cutOn = m; },
      clear(which) { info[IDX[which]] = null; },
      has(which) { return !!info[IDX[which]]; },
      // one pass; alpha < 1 blends over what is already drawn (sub-frame accumulation)
      draw(p, W, H, taps, alpha, first) {
        const ls = p.L.slice(0, 2); if (!ls.length || (!info[0] && !info[1])) return false;
        if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
        gl.viewport(0, 0, W, H);
        gl.uniform2f(U.R, W, H);
        const TS = new Float32Array(4), TM = new Float32Array(8), TC = new Float32Array(2), OY = new Float32Array(2);
        for (let i = 0; i < 2; i++) {
          const I = info[i] || info[1 - i]; const q = I.rot === 90 || I.rot === 270, rw = q ? I.h : I.w, rh = q ? I.w : I.h, th = I.rot * Math.PI / 180, c = Math.cos(th), s = Math.sin(th);
          TS[i * 2] = I.w; TS[i * 2 + 1] = I.h; TC[i] = Math.max(W / rw, H / rh); OY[i] = I.oy * (rh * TC[i] - H) / 2; TM.set([c, -s, s, c], i * 4);
        }
        gl.uniform2fv(U.TS, TS); gl.uniformMatrix2fv(U.TM, false, TM); gl.uniform1fv(U.TC, TC); gl.uniform1fv(U.OY, OY);
        const LT = [0, 0], LF = [1, 1], LK = [1, 1], LO = [0, 0, 0, 0], LA = [1, 1], LC = [0, 0], LB = [0, 0];
        ls.forEach((L, i) => { let ti = IDX[L.w] === undefined ? 0 : IDX[L.w]; if (!info[ti]) ti = 1 - ti; LT[i] = ti; LF[i] = L.full === false ? 0 : 1; LK[i] = L.k; LO[i * 2] = L.tx || 0; LO[i * 2 + 1] = L.ty || 0; LA[i] = L.a === undefined ? 1 : L.a; LC[i] = L.cut || 0; LB[i] = L.box || 0; });
        // texture 1 must exist for the shader even when only one frame was uploaded (it then mirrors the other one)
        gl.uniform1i(U.NL, ls.length); gl.uniform1iv(U.LT, LT); gl.uniform1iv(U.LF, LF); gl.uniform1fv(U.LK, LK); gl.uniform2fv(U.LO, LO); gl.uniform1fv(U.LA, LA); gl.uniform1iv(U.LC, LC); gl.uniform1iv(U.LB, LB);
        gl.uniform2f(U.B, p.bx || 0, p.by || 0);
        const m = p.mask, blurred = (p.zb || 0) > 0.004 || Math.abs(p.bx || 0) > 0.002 || Math.abs(p.by || 0) > 0.002 || (m && Math.abs(p.mb || 0) > 0.002);
        gl.uniform1f(U.Z, p.zb || 0); gl.uniform1f(U.N, blurred ? taps : 1);
        const vel = p.vel || 0; gl.uniform1f(U.D, blurred ? (p.disp || 0) : 0); gl.uniform1f(U.G, p.bloom !== undefined ? p.bloom : 0.28 * vel); gl.uniform1f(U.X, 1 + 0.08 * vel);
        gl.uniform1f(U.A, alpha);
        gl.uniform1i(U.MON, m ? 1 : 0);
        if (m) {
          const A = m.horiz ? W : H;
          gl.uniform1i(U.MH, m.horiz ? 1 : 0); gl.uniform1f(U.ML, m.lead); gl.uniform1f(U.MT, m.trail); gl.uniform1f(U.MS, m.soft * 0.12 * Math.min(W, H) / A);
          gl.uniform1i(U.MK, m.shape === 'Full Frame' ? 0 : m.shape === 'Geometric' ? 2 : 1); gl.uniform1f(U.MP, m.seed * 1.7 + m.u * 2.4); gl.uniform1f(U.MB, p.mb || 0);
        }
        const lk = p.leak; gl.uniform1i(U.LON, lk ? 1 : 0);
        if (lk) { gl.uniform4f(U.LV, lk.env, lk.inten, lk.spread, lk.soft); gl.uniform4f(U.LW, lk.burn, lk.seed, lk.time, lk.mode); gl.uniform1i(U.LCI, lk.color); }
        gl.uniform4f(U.GR, p.neg || 0, p.bw || 0, p.contrast || 0, p.flash || 0); gl.uniform1f(U.GE, p.expo || 0);
        if (first) gl.disable(gl.BLEND); else { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); }
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); return true;
      }
    };
  }
  let ok = null;
  function supported() { if (ok === null) { try { const c = document.createElement('canvas'); ok = !!c.getContext('webgl2'); } catch (e) { ok = false; } } return ok; }
  return { create, supported, still, TYPES: { box: 1, one: 1, rev: 1, pop: 1, flick: 1, dirf: 1, white: 1, ramp: 1, whip: 1, slide: 1, mask: 1, flash: 1, leak: 1, speed: 1 } };
})();
// Film filters. Each one is our own recipe as numbers (no bought or copied table); the table for the graphics chip is worked out here, when it is first used.
// A new filter = one more entry in FILTERS. The iPhone app gets the finished table from this page, so new filters need no new app build.
window.CutlineLook = (() => {
  const FILTERS = [
    { id: 'f1', name: 'Martini',   // ids are saved in projects: never change them, names are free to change
      hue: [[0, 14, .95, .10], [28, 30, 1.2, .14], [55, 53, 1.2, .07], [80, 72, 1.0, .03], [108, 95, .78, .08], [142, 124, .74, .16], [165, 178, .75, .12], [195, 202, .95, .10], [225, 214, 1.1, .12], [260, 222, 1.05, .16], [290, 236, .55, .12], [325, 360, .6, .08], [360, 374, .95, .10]],   // hue in, hue out, colour strength, density
      black: .06, white: .85, piv: .43, con: 1.42 }
  ];
  const N = 33, W = [.2126, .7152, .0722], get = id => FILTERS.find(f => f.id === id) || null;
  const M1 = [[.4122214708, .5363325363, .0514459929], [.2119034982, .6806995451, .1073969566], [.0883024619, .2817188376, .6299787005]], M2 = [[.2104542553, .7936177850, -.0040720468], [1.9779984951, -2.4285922050, .4505937099], [.0259040371, .7827717662, -.8086757660]];
  const inv = m => { const [a, b, c] = m, x = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]], r0 = x(b, c), r1 = x(c, a), r2 = x(a, b), d = a[0] * r0[0] + a[1] * r0[1] + a[2] * r0[2]; return [0, 1, 2].map(i => [r0[i] / d, r1[i] / d, r2[i] / d]); };
  const I1 = inv(M1), I2 = inv(M2), mul = (m, v) => m.map(r => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]), dot = v => v[0] * W[0] + v[1] * W[1] + v[2] * W[2], cl = (v, a, b) => Math.min(b, Math.max(a, v));
  const lin = c => c <= .04045 ? c / 12.92 : Math.pow((Math.max(c, 0) + .055) / 1.055, 2.4), enc = c => c <= .0031308 ? c * 12.92 : 1.055 * Math.pow(Math.max(c, 1e-9), 1 / 2.4) - .055, ss = (a, b, x) => { const t = cl((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  function grade(f, c) {
    const lab = mul(M2, mul(M1, c.map(lin)).map(v => Math.cbrt(Math.max(v, 0)))), C = Math.hypot(lab[1], lab[2]), h = (Math.atan2(lab[2], lab[1]) * 180 / Math.PI + 360) % 360, H = f.hue;
    let i = 0; while (i < H.length - 2 && h > H[i + 1][0]) i++; const u = (h - H[i][0]) / (H[i + 1][0] - H[i][0]), at = q => H[i][q] + (H[i + 1][q] - H[i][q]) * u;
    const k = ss(.01, .05, C), skin = ss(20, 38, h) * (1 - ss(66, 84, h)) * ss(.03, .075, C), hr = (h + (at(1) - h) * k) * Math.PI / 180, L = lab[0] * (1 - at(3) * Math.min(C / .16, 1.3) * k);   // greys are left alone; skin keeps its warmth
    let C2 = C * (1 + (at(2) - 1) * k); C2 = C2 / (1 + Math.max(C2 - .13, 0) * 2.2);   // film like limit on strong colour
    let o = mul(I1, mul(I2, [L, C2 * Math.cos(hr), C2 * Math.sin(hr)]).map(v => v * v * v)).map(v => enc(Math.max(v, 0))), y = cl(dot(o), 0, 1);
    const s = y < f.piv ? f.piv * Math.pow(y / f.piv, f.con) : 1 - (1 - f.piv) * Math.pow((1 - y) / (1 - f.piv), f.con), g = (s + .004) / (y + .004);
    o = o.map(v => v * g); y = cl(dot(o), 0, 1); const mx = Math.max(o[0], o[1], o[2]); if (mx > 1) { const q = cl((1 - y) / Math.max(mx - y, 1e-6), 0, 1); o = o.map(v => y + (v - y) * q); }
    o = o.map(v => f.black + cl(v, 0, 1) * (f.white - f.black));
    const hi = ss(.35, .85, y), sh = 1 - ss(.05, .5, y), mid = 1 - Math.abs(2 * y - 1), A = hi * (1 - .45 * skin) * ss(.45, .95, o[2] / Math.max(y, .02)), S = skin * (.35 + .65 * mid);
    return [o[0] + A * .014 - sh * .012 + S * .055, o[1] + A * .014 + sh * .004 + mid * .006 - S * .012, o[2] - A * .09 + sh * .014 - mid * .014 - S * .05].map(v => cl(v, 0, 1));
  }
  const made = {};
  // the table: red runs fastest, 16 bits per colour
  function table(id) {
    if (made[id]) return made[id]; const f = get(id); if (!f) return null; const t = new Uint16Array(N * N * N * 4); let p = 0;
    for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) { const c = grade(f, [r / (N - 1), g / (N - 1), b / (N - 1)]); t[p++] = Math.round(c[0] * 65535); t[p++] = Math.round(c[1] * 65535); t[p++] = Math.round(c[2] * 65535); t[p++] = 65535; }
    return (made[id] = t);
  }
  const b64s = {};
  function b64(id) { if (b64s[id]) return b64s[id]; const u = new Uint8Array(table(id).buffer); let s = ''; for (let i = 0; i < u.length; i += 8190) s += String.fromCharCode.apply(null, u.subarray(i, i + 8190)); return (b64s[id] = btoa(s)); }
  // the exposure step before the filter, in stops, from the brightness of the middle pixel: bright phone clips come down a little
  function evOf(d) { const h = new Uint32Array(1024); let n = 0; for (let i = 0; i < d.length; i += 4) { h[Math.min(1023, Math.floor((d[i] * W[0] + d[i + 1] * W[1] + d[i + 2] * W[2]) / 255 * 1023.999))]++; n++; } let q = 0, k = 0; while (k < 1023 && (q += h[k]) < n / 2) k++; return cl(Math.log2(Math.pow(.44 / Math.max((k + .5) / 1024, .02), 2.2)) * .35, -.42, .25); }
  const VS = '#version 300 es\nin vec2 a; out vec2 uv; void main(){ uv = a * 0.5 + 0.5; gl_Position = vec4(a, 0.0, 1.0); }';
  const FS = `#version 300 es
precision highp float; precision highp sampler3D; in vec2 uv; out vec4 o; uniform sampler2D T; uniform sampler3D L; uniform float G, A;
void main() {
  vec3 c = texture(T, uv).rgb, l = mix(pow((c + 0.055) / 1.055, vec3(2.4)), c / 12.92, vec3(lessThanEqual(c, vec3(0.04045))));
  l = clamp(l * G, 0.0, 1.0); vec3 e = mix(1.055 * pow(max(l, vec3(1e-9)), vec3(1.0 / 2.4)) - 0.055, l * 12.92, vec3(lessThanEqual(l, vec3(0.0031308))));
  o = vec4(mix(c, texture(L, (e * 32.0 + 0.5) / 33.0).rgb, A), 1.0);
}`;
  // draws pictures with a filter on a canvas
  function create(canvas) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false }); if (!gl) return null;
    const sh = (t, s) => { const q = gl.createShader(t); gl.shaderSource(q, s); gl.compileShader(q); return q; }, pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { if (gl.isContextLost()) return null; throw new Error(gl.getProgramInfoLog(pr)); } gl.useProgram(pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW); const loc = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const U = {}; ['T', 'L', 'G', 'A'].forEach(k => { U[k] = gl.getUniformLocation(pr, k); }); gl.uniform1i(U.T, 0); gl.uniform1i(U.L, 1);
    const tex = (u, k) => { gl.activeTexture(gl.TEXTURE0 + u); const t = gl.createTexture(); gl.bindTexture(k, t); [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R].forEach(w => { if (w !== gl.TEXTURE_WRAP_R || k === gl.TEXTURE_3D) gl.texParameteri(k, w, gl.CLAMP_TO_EDGE); }); gl.texParameteri(k, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(k, gl.TEXTURE_MAG_FILTER, gl.LINEAR); return t; };
    tex(0, gl.TEXTURE_2D); tex(1, gl.TEXTURE_3D); let on = '';
    return { canvas, gl, draw(id, src, w, h, ev, a) {
      const t = table(id); if (!t || gl.isContextLost()) return false; if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      if (on !== id) { const f = new Float32Array(t.length); for (let i = 0; i < t.length; i++) f[i] = t[i] / 65535; gl.activeTexture(gl.TEXTURE1); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA16F, N, N, N, 0, gl.RGBA, gl.FLOAT, f); on = id; }
      gl.activeTexture(gl.TEXTURE0); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
      gl.viewport(0, 0, w, h); gl.uniform1f(U.G, Math.pow(2, ev)); gl.uniform1f(U.A, a); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); return true;
    } };
  }
  let off = null;
  // the same on a canvas out of sight, for the export and for still pictures. The result has to be copied at once
  function pass(id, src, w, h, ev, a) { if (!off || off.gl.isContextLost()) off = create(document.createElement('canvas')); return off && off.draw(id, src, w, h, ev, a) ? off.canvas : null; }
  // exposure over the film: points [second, stops] with straight lines between them; two points at the same second = a jump
  function evAt(K, t) { let i = K.length - 1; while (i > 0 && K[i][0] > t) i--; const a = K[i], b = K[i + 1]; return !b || b[0] <= a[0] || t <= a[0] ? a[1] : a[1] + (b[1] - a[1]) * (t - a[0]) / (b[0] - a[0]); }
  return { FILTERS, N, get, grade, table, b64, evOf, evAt, create, pass };
})();
