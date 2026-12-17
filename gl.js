// Cutline GPU transitions (WebGL2): true multi-tap directional and radial motion blur, mirrored edges, chromatic dispersion and highlight bloom.
// Used by the live preview and by the export, driven by the same CutlineFX.params() description as the 2D renderer.
window.CutlineGL = (function () {
  const VS = `#version 300 es
in vec2 a; out vec2 v; void main(){ v = a * 0.5 + 0.5; gl_Position = vec4(a, 0.0, 1.0); }`;
  const FS = `#version 300 es
precision highp float;
in vec2 v; out vec4 o;
uniform sampler2D T;
uniform vec2 R;        // output size in pixels
uniform vec2 S;        // source size in pixels (as stored)
uniform mat2 M;        // inverse source rotation
uniform float C;       // cover scale: output pixels per source pixel
uniform float K;       // layer scale
uniform vec2 O;        // layer offset (fraction of W,H)
uniform vec2 B;        // directional blur vector (fraction of W,H)
uniform float Z;       // zoom blur spread
uniform float N;       // taps
uniform float D;       // chromatic dispersion
uniform float G;       // bloom
uniform float X;       // exposure lift
uniform float A;       // output alpha (temporal accumulation)
vec3 tap(vec2 c, float t, float z, float ch){
  float k = K * (1.0 + Z * z);
  vec2 off = O + B * t;
  vec2 cc = c;
  if (D > 0.0) { vec2 dir = (length(B) > 0.0005) ? normalize(B) * 0.5 : c; cc = c + dir * D * ch; }
  vec2 s = (cc - off) / k;                 // frame space, centred, fraction of W,H
  vec2 d = s * R;                          // centred pixels
  vec2 q = (M * d) / C + S * 0.5;          // source pixels
  return texture(T, q / S).rgb;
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
    vec3 col;
    if (D > 0.0) col = vec3(tap(c, t, f, 1.0).r, tap(c, t, f, 0.0).g, tap(c, t, f, -1.0).b);
    else col = tap(c, t, f, 0.0);
    acc += col * w; ws += w;
  }
  vec3 col = acc / ws;
  col += max(col - 0.62, 0.0) * G;         // highlights bloom into the streaks
  col *= X;
  o = vec4(col, A);
}`;
  function sh(gl, type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
  function create(canvas) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    if (!gl) return null;
    const pr = gl.createProgram(); gl.attachShader(pr, sh(gl, gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl, gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
    gl.useProgram(pr);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const U = {}; ['T', 'R', 'S', 'M', 'C', 'K', 'O', 'B', 'Z', 'N', 'D', 'G', 'X', 'A'].forEach(n => { U[n] = gl.getUniformLocation(pr, n); });
    const mk = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); return t; };
    const tex = { out: mk(), in: mk() }, info = { out: null, in: null };
    gl.uniform1i(U.T, 0);
    return {
      gl, canvas,
      // upload a frame (video element, VideoFrame, ImageBitmap or canvas) of size w x h, stored rotated by rot degrees
      set(which, source, w, h, rot) {
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex[which]);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        info[which] = { w, h, rot: rot || 0 };
      },
      has(which) { return !!info[which]; },
      // one pass; alpha < 1 blends over what is already drawn (sub-frame accumulation)
      draw(p, W, H, taps, alpha, first) {
        const L = p.L[0], which = info[L.w] ? L.w : (info.out ? 'out' : 'in'), I = info[which]; if (!I) return false;
        if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
        gl.viewport(0, 0, W, H);
        gl.bindTexture(gl.TEXTURE_2D, tex[which]);
        const q = I.rot === 90 || I.rot === 270, rw = q ? I.h : I.w, rh = q ? I.w : I.h, C = Math.max(W / rw, H / rh), th = I.rot * Math.PI / 180, c = Math.cos(th), s = Math.sin(th);
        gl.uniform2f(U.R, W, H); gl.uniform2f(U.S, I.w, I.h);
        gl.uniformMatrix2fv(U.M, false, new Float32Array([c, -s, s, c]));   // column-major: (x,y) -> (x c + y s, -x s + y c)
        gl.uniform1f(U.C, C); gl.uniform1f(U.K, L.k); gl.uniform2f(U.O, L.tx || 0, L.ty || 0); gl.uniform2f(U.B, p.bx || 0, p.by || 0);
        const blurred = (p.zb || 0) > 0.004 || Math.abs(p.bx || 0) > 0.002 || Math.abs(p.by || 0) > 0.002;
        gl.uniform1f(U.Z, p.zb || 0); gl.uniform1f(U.N, blurred ? taps : 1);
        const vel = p.vel || 0; gl.uniform1f(U.D, blurred ? (p.disp || 0) : 0); gl.uniform1f(U.G, 0.28 * vel); gl.uniform1f(U.X, 1 + 0.08 * vel);
        gl.uniform1f(U.A, alpha);
        if (first) gl.disable(gl.BLEND); else { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); }
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); return true;
      }
    };
  }
  let ok = null;
  function supported() { if (ok === null) { try { const c = document.createElement('canvas'); ok = !!c.getContext('webgl2'); } catch (e) { ok = false; } } return ok; }
  return { create, supported, TYPES: { ramp: 1, whip: 1 } };
})();
