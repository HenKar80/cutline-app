// The Cutline mark: a play triangle sliced in two, whose halves wake up as the bars of a pause symbol and act as eyes.
// It shows what the app is really doing (reading clips, cutting, exporting) and never makes anything wait for it.
// Rules: it draws only while one of its places is on screen; while a film plays nothing here draws. The play button then only blinks (transform, on the compositor).
(function () {
  'use strict';
  var PI = Math.PI, D = PI / 180, W = '#F5F5F7', ink = W;
  var cl = function (x, a, b) { a = a === undefined ? 0 : a; b = b === undefined ? 1 : b; return Math.min(b, Math.max(a, x)); }, mix = function (a, b, k) { return a + (b - a) * k; };
  var io = function (x) { return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; }, sn = function (x) { return 0.5 - Math.cos(PI * x) / 2; }, i3 = function (x) { return x * x * x; }, o2 = function (x) { return 1 - (1 - x) * (1 - x); }, o3 = function (x) { return 1 - Math.pow(1 - x, 3); }, bk = function (x) { return 1 + 2.6 * Math.pow(x - 1, 3) + 1.6 * Math.pow(x - 1, 2); };
  // keyframes: start value, then [from, to, value, ease]
  var kf = function (t, v) { for (var i = 2; i < arguments.length; i++) { var s = arguments[i]; if (t >= s[1]) v = s[2]; else { if (t > s[0]) v = mix(v, s[2], (s[3] || io)((t - s[0]) / (s[1] - s[0]))); break; } } return v; };
  var ring = function (t, a, amp, f, d) { return t > a ? amp * Math.exp(-(d || 9) * (t - a)) * Math.sin((f || 18) * (t - a)) : 0; };
  var bump = function (t, a, b) { return t > a && t < b ? Math.pow(Math.sin(PI * (t - a) / (b - a)), 2) : 0; };
  var blink = function (t, a) { return kf(t, 0, [a, a + 0.07, 1, o2], [a + 0.1, a + 0.27, 0, o3]); };
  var shut = function (b) { return 1 - 0.92 * cl(b); };
  var now = function () { return performance.now() / 1000; };
  var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)');
  var calm = function () { return !!(still && still.matches); };
  // blinks at uneven moments, about every 3 seconds
  var blinks = function (t) { var n = Math.floor(t / 3.1), a = n * 3.1 + 0.9 + 1.7 * Math.abs(Math.sin(n * 12.9898) * 43758.5453 % 1); return blink(t, a) + (n % 3 === 1 ? blink(t, a + 0.32) : 0); };

  /* ---------- the drawing ---------- */
  function poly(c, P) {
    var n = P.length; c.beginPath();
    for (var k = 0; k < n; k++) {
      var a = P[(k + n - 1) % n], p = P[k], b = P[(k + 1) % n], la = Math.hypot(a[0] - p[0], a[1] - p[1]) || 1e-6, lb = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1e-6,
        ux = (a[0] - p[0]) / la, uy = (a[1] - p[1]) / la, vx = (b[0] - p[0]) / lb, vy = (b[1] - p[1]) / lb,
        h = Math.acos(cl(ux * vx + uy * vy, -1, 1)) / 2, q = Math.min(p[2] / Math.max(0.01, Math.tan(h)), la / 2, lb / 2);
      c.lineTo(p[0] + ux * q, p[1] + uy * q); c.quadraticCurveTo(p[0], p[1], p[0] + vx * q, p[1] + vy * q);
    }
    c.closePath();
  }
  var R = 62, SL = -30 * D, UP = -90 * D - SL, CU = Math.cos(-UP), SU = Math.sin(-UP);
  var halves = (function () {
    var V = [0, 120, 240].map(function (a) { return [R * Math.cos(a * D), R * Math.sin(a * D), 10]; }), n = [-Math.sin(SL), Math.cos(SL)];
    return [-1, 1].map(function (s) {
      var o = [], d = function (p) { return s * (p[0] * n[0] + p[1] * n[1] - 1) - 3.6; };
      V.forEach(function (p, k) { var q = V[(k + 1) % 3], a = d(p), b = d(q); if (a >= 0) o.push(p); if (a * b < 0) { var f = a / (a - b); o.push([mix(p[0], q[0], f), mix(p[1], q[1], f), 2]); } });
      if (s < 0) o.splice(2, 0, [(o[1][0] + o[2][0]) / 2, (o[1][1] + o[2][1]) / 2, 0]);
      return { o: o, s: s, n: n };
    });
  })();
  // one straight pause bar as an eye: lx, ly = where it looks, oL/oR = how open, brow = frown, low = lower lid, top = upper lid, joy = rounded happy tops
  function bar(p, s) {
    var op = s < 0 ? p.oL : p.oR, far = s * p.lx, w = (31 - 7 * Math.max(0, far) - 1.5 * Math.min(0, far)) * (1 + 0.14 * cl(1 - op)), cx = s * (28 - 3.5 * Math.abs(p.lx)),
      h = 48 * Math.max(0.07, op), inn = Math.min(p.brow * 20, h * 0.62), T = Math.min(p.top, h * 0.35), bt = h * (1 - p.low * 2), r = Math.min(6, h * 0.9), i = cx - s * w / 2, o = cx + s * w / 2, j = mix(r, 14, cl(p.joy)),
      tO = [o, -h + T, j], tI = [i, -h + T + inn, j], bO = [o, bt, r], bI = [i, bt, r];
    return (s < 0 ? [bI, bO, tO, tI] : [tO, bO, bI, tI]).map(function (q) { return [q[0] * CU - q[1] * SU, q[0] * SU + q[1] * CU, q[2]]; });
  }
  var BASE = { x: 0, y: 0, rot: 0, gap: 0, sx: 1, sy: 1, k: 1, hinge: 0, m: 0, lx: 0, ly: 0, oL: 1, oR: 1, brow: 0, low: 0, top: 0, joy: 0 };
  // q: 0 = play, 1 = pause (eyes); may overshoot
  function pose(q, o) { var m = cl(q), p = Object.assign({}, BASE, { rot: UP * q, m: m, gap: 9 * Math.sin(PI * m) }, o || {}); return p; }
  function draw(c, p) {
    c.save(); c.translate(p.x + p.lx * 24 * p.m * p.k, p.y + p.ly * 13 * p.m * p.k); c.scale(p.sx, p.sy); c.rotate(p.rot); c.scale(p.k, p.k); c.fillStyle = ink;
    halves.forEach(function (H) {
      var B = p.m ? bar(p, H.s) : H.o, P = p.m ? H.o.map(function (a, k) { return a.map(function (v, z) { return mix(v, B[k][z], p.m); }); }) : H.o, g = p.gap / 2;
      c.save(); c.translate(H.n[0] * H.s * g, H.n[1] * H.s * g);
      if (p.hinge) { var bx = -R / 2, by = bx * Math.tan(SL); c.translate(bx, by); c.rotate(H.s * p.hinge / 2); c.translate(-bx, -by); }
      poly(c, P); c.fill(); c.restore();
    });
    c.restore();
  }
  // gives a canvas the right size and a clean context, in points
  function ctx(cv) {
    var d = Math.min(3, window.devicePixelRatio || 1), w = cv.offsetWidth, h = cv.offsetHeight; if (!w || !h) return null;
    if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
    var c = cv._c || (cv._c = cv.getContext('2d')); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.clearRect(0, 0, cv.width, cv.height); c.setTransform(d, 0, 0, d, 0, 0); c.W = w; c.H = h; return c;
  }
  function at(c, x, y, k, p) { c.save(); c.translate(x, y); c.scale(k, k); draw(c, p); c.restore(); }
  // moves a value toward a target; tau = seconds
  function near(v, to, d, tau) { return v + (to - v) * (1 - Math.exp(-d / tau)); }

  /* ---------- places. Each gets: c (context), t (seconds since it appeared), d (seconds since the last frame), a (the app), m (its memory) ---------- */
  var S = {
    // Watching your clips: one smooth stream from the right. It speeds up with the real progress; a clip gets its picture once it has been read.
    watch: function (c, t, d, a, m) {
      var s = a.state, imp = s.imp, NV = window.CutlineNative, N = Math.max(1, (imp ? imp.n : 0) || (s.user || []).length || 6), pr = imp ? (imp.end ? 1 : NV && NV.prep ? NV.prep() : (imp.i - 0.5) / imp.n) : cl(1 - (a.pending || 0) / N);
      if (m.x === undefined) { m.x = -0.9; m.v = 2.2; m.lx = 0.8; m.hx = 0; m.f = 0; m.pr = 0; }
      m.top = Math.max(m.top || 0, pr); m.pr = near(m.pr, m.top, d, imp && imp.end ? 0.07 : 0.45);
      m.v = near(m.v, 1.5 + 4.3 * sn(cl(t / 2.2)) * mix(0.55, 1, pr), d, 0.35); if (calm()) m.x = 1; else m.x += m.v * d;
      var U = Math.min(1, c.W / 300, c.H / 250), P = 118, f = ((m.x + 0.5) % 1 + 1) % 1, back = mix(0.24, 0.42, cl((m.v - 1) / 4)), g = f < 1 - back ? 0.5 - f / (1 - back) : -0.5 + sn((f - 1 + back) / back);
      m.lx = near(m.lx, g * mix(1.7, 0.62, cl((m.v - 1.2) / 3.4)), d, 0.035); m.hx = near(m.hx, m.lx, d, 0.16); m.f = near(m.f, sn(cl((m.v - 1.6) / 3.4)), d, 0.2);
      c.save(); c.globalAlpha = cl(t / 0.18); c.translate(c.W / 2, c.H / 2 - 22 * U); c.scale(U, U);
      var o = mix(1, 0.5, m.f) * shut(blinks(t)), half = c.W / 2 / U + 60;
      draw(c, pose(1, { x: 7 * m.hx - 8 * m.lx, y: -34 + 8 * m.f, k: 1 + 0.06 * m.f, rot: UP + 0.03 * m.hx, gap: 0, lx: cl(m.lx, -1, 1), ly: 0.85, oL: o, oR: o * (1 + 0.06 * m.f), brow: 0.62 * m.f, top: 8 }));
      var n0 = Math.ceil(m.x - half / P), n1 = Math.floor(m.x + half / P);
      for (var n = n0; n <= n1; n++) {
        if (n < 0) continue; var x = (n - m.x) * P, dd = cl(Math.abs(x) / P), nr = 1 - sn(dd), z = mix(0.86, 1, nr), w = 108 * z, h = 72 * z, im = imp ? pic({ gen: 'photos', pics: NV && NV.thumbs }, n % N) : pic(a, n % N);
        c.save(); c.beginPath(); c.roundRect(x - w / 2, 88 - h / 2, w, h, 11); c.fillStyle = 'rgba(255,255,255,' + (0.07 + 0.07 * nr) + ')'; c.fill();
        if (im) { c.clip(); var q = Math.max(w / im.width, h / im.height); c.globalAlpha *= mix(0.5, 1, nr); c.drawImage(im, x - im.width * q / 2, 88 - im.height * q / 2, im.width * q, im.height * q); }
        c.restore();
      }
      c.restore();
      if (imp) line(c, m.pr);
    },
    // Add your clips: the plus is the character. Its bars uncross, it looks around and down at the button, and crosses them again.
    plus: function (c, t, d, a) {
      if (a.state.imp || a.state.added) return false;
      var u = t < 1.1 ? -1 : (t - 1.1) % 7.5, tired = t >= 60, q = tired ? 0 : kf(u, 0, [0, 0.5, 1, bk], [3.7, 4.15, 0, io]), e = cl(q);
      var lx = kf(u, 0, [0.7, 0.78, -0.9, sn], [1.5, 1.58, 0.9, sn], [2.3, 2.4, 0, sn]) * e, ly = kf(u, 0, [2.3, 2.4, 1, sn], [3.35, 3.45, 0, sn]) * e, o = shut((blink(u, 1.47) + blink(u, 2.28) + blink(u, 2.75)) * e), hop = 5 * bump(u, 4.1, 4.4);
      c.globalAlpha = cl(t / 0.3); c.translate(c.W / 2 + 7 * lx, c.H / 2 + 5 * ly - hop); c.scale(0.62, 0.62); c.fillStyle = W;
      [-1, 1].forEach(function (s) {
        var w = mix(15, 31 - 5 * Math.max(0, s * lx), e), h = mix(72, 92 * o, e); c.save(); c.translate(s * 28 * q, 0); c.rotate(s > 0 ? PI / 2 * (1 - q) : 0); c.beginPath(); c.roundRect(-w / 2, -h / 2, w, h, Math.min(mix(5, 6, e), h / 2)); c.fill(); c.restore();
      });
      return !tired;
    },
    // More clips for a finished film: the plus at the end of the timeline opens its eyes and looks toward the film while they load. The line is the real progress.
    addl: function (c, t, d, a, m) {
      var N = window.CutlineNative, s = a.state, small = c.W < 50, r = s.imp && !s.imp.end && N && N.prep ? 0.9 * N.prep() : 0.9 + 0.1 * cl(1 - (a.pending || 0) / Math.max(1, (s.user || []).length - (a._keep ? a._keep.n : 0)));
      if (!N || !N.prep) r = cl(1 - (a.pending || 0) / Math.max(1, (s.user || []).length - (a._keep ? a._keep.n : 0)), 0.08, 1);
      if (m.p === undefined) { m.p = 0; m.lx = 0; } m.top = Math.max(m.top || 0, r); m.p = near(m.p, m.top, d, 0.3);
      var q = kf(t, 0, [0.05, 0.5, 1, bk]), e = cl(q), g = t % 2.6 < 1.9 ? -0.85 : 0.2; m.lx = near(m.lx, g * e, d, 0.05); var o = shut(blinks(t) * e);
      c.save(); c.translate(c.W / 2 + 3 * m.lx, c.H / 2); c.scale(small ? 0.24 : 0.3, small ? 0.24 : 0.3); c.fillStyle = W;
      [-1, 1].forEach(function (z) { var w = mix(8, 30 - 5 * Math.max(0, z * m.lx), e), h = mix(56, 88 * o, e); c.save(); c.translate(z * 27 * q + 10 * m.lx, 0); c.rotate(z > 0 ? PI / 2 * (1 - q) : 0); c.beginPath(); c.roundRect(-w / 2, -h / 2, w, h, Math.min(6, h / 2, w / 2)); c.fill(); c.restore(); });
      c.restore(); line(c, m.p, 12, 2);
    },
    // Making the cut: a small blade above the timeline. It snips exactly when the app puts a shot down.
    cut: function (c, t, d, a, m, cv) {
      var s = a.state, L = a.build(), tr = a.rootEl.querySelector('[data-track]'); if (!L.length || !tr) return;
      var r = tr.getBoundingClientRect(), b = cv.getBoundingClientRect(), g = L[L.length - 1], tot = g.start + g.len, k = Math.min(s.k, L.length - 1), p = s.hold ? 0.45 : s.p;
      var X = function (j) { return j < 0 ? r.left + 14 : r.left + (L[j].start + L[j].len) / tot * r.width; }, x = cl(mix(X(k - 1), X(k), io(cl(p / 0.6))), 34, window.innerWidth - 34) - b.left;
      var top = r.top - b.top, z = 0.5, down = top + 12 - R * z, up = down - 25, y = kf(p, mix(down, up, 0.35), [0, 0.45, up, sn], [0.64, 0.84, down, i3]) + (p > 0.84 ? 0 : 0), gap = kf(p, 3, [0.05, 0.4, 13, o2], [0.66, 0.84, 0, i3]), sq = p > 0.84 ? 0.12 * (1 - (p - 0.84) / 0.16) : 0;
      if (m.x === undefined) { m.x = x; m.k = -1; } m.x = near(m.x, x, d, 0.02);
      if (!s.hold && s.p >= 0.84 ? s.k > m.k : s.k - 1 > m.k) { m.k = s.p >= 0.84 ? s.k : s.k - 1; feel('cut'); }   // the blades close now
      c.globalAlpha = cl(t / 0.12); at(c, m.x, y, z * cl(0.4 + t / 0.2), Object.assign({}, BASE, { rot: 90 * D, gap: gap, sx: 1 + sq, sy: 1 - sq }));
    },
    // A song was added: it steps out of the play button, puts headphones on and nods while the song is read.
    // Then it nods to the song's own beat and watches the shots move onto it, and goes back into the button when the film starts.
    listen: function (c, t, d, a, m, cv) {
      var s = a.state, pb = a.rootEl.querySelector('.pbtn'); if (!pb) return; var r = pb.getBoundingClientRect(), b = cv.getBoundingClientRect(), A = s.mw > 1 && a.music && a.music.a;
      if (m.ph === undefined) { m.ph = 0; m.P = 0.52; m.lx = m.ly = 0; m.o = 1; m.w = 0; m.n = 0; }
      if (A && m.t2 === undefined) { m.t2 = t; m.PT = A.period; while (m.PT < 0.4) m.PT *= 2; }
      if (s.mw === 3 && m.t3 === undefined) m.t3 = t;
      m.P = near(m.P, m.PT || 0.52, d, 0.12); m.ph += d / m.P;
      var u = A ? t - m.t2 : 0, out = m.t3 === undefined ? 0 : io(cl((t - m.t3) / 0.24)), e = kf(t, 0, [0, 0.36, 1, bk]) * (1 - out), hp = kf(t, 0, [0.24, 0.52, 1, bk]) * (1 - cl(out * 2)), f = m.ph % 1, nod = (f < 0.72 ? Math.pow(1 - f / 0.72, 1.6) : sn((f - 0.72) / 0.28)) * cl(t / 0.4) * (1 - out), sw = Math.sin(PI * m.ph), side = (sw < 0 ? -1 : 1) * Math.pow(Math.abs(sw), 0.7) * cl(t / 0.5) * (1 - out);   // down hard on the beat, loose on the way up; one beat left, one beat right
      var see = A && u > 0.05 ? 1 : 0, dig = !see || u > 0.62; m.lx = near(m.lx, dig ? 0.25 * side : see ? mix(-0.6, 0.6, sn(cl((u - 0.1) / 0.6))) : 0, d, 0.05); m.ly = near(m.ly, dig ? 0 : 0.7, d, 0.05); m.o = near(m.o, dig ? (t > 0.45 ? 0.13 : 1) : 0.86, d, 0.06);   // a look at the shots, then eyes closed again: lost in the song
      if (A) while (m.n < 4 && u > 0.2 + m.n * 0.07 * 2) { m.n++; feel('cut'); }   // the shots click into place
      var x = r.left + r.width / 2 - b.left, y = m.y = near(m.y === undefined ? r.top + r.height / 2 - b.top : m.y, r.top + r.height / 2 - b.top, d, 0.08), z = mix(0.23, 0.42, cl(e, 0, 1.1)), tilt = 0.17 * side, op = m.o * (see ? shut(blink(u, 0.72)) : 1);
      c.globalAlpha = cl(t / 0.1) * (1 - cl((out - 0.6) / 0.4));
      // the sound around it: small bars, from the song itself as soon as it is known
      var G = A && A.peaks, at0 = G ? a.musicStart() + (m.ph % 16) * m.P : 0;
      for (var i = 0; i < 5; i++) {
        var v = G ? G[Math.min(G.length - 1, Math.floor(Math.max(0, at0 - i * 0.05) / A.peaksHop))] || 0 : 0.35 + 0.35 * Math.sin(t * 9 - i * 1.1) * Math.sin(t * 3.7 - i * 0.6), h = (4 + 24 * v * (1 - i * 0.13)) * cl((t - 0.3 - i * 0.05) / 0.25) * (1 - cl(out * 2)); if (h <= 0.5) continue;
        c.save(); c.globalAlpha *= 0.62 - 0.11 * i; c.fillStyle = W; [-1, 1].forEach(function (q) { c.beginPath(); c.roundRect(x + q * (52 + i * 8) - 1.5, y - h / 2, 3, h, 1.5); c.fill(); }); c.restore();
      }
      c.save(); c.translate(x + 4 * side, y - 2 + 7 * nod); c.scale(z, z); c.rotate(tilt);
      draw(c, pose(e, { lx: m.lx * cl(e), ly: m.ly * cl(e), k: 1 - 0.27 * cl(hp), y: 7 * nod + 6 * cl(hp), oL: op, oR: op, joy: dig ? 0.8 * cl(e) : 0, top: 9 * Math.max(0, m.ly), sy: 1 - 0.09 * nod }));
      if (hp > 0.02) {
        // headphones (Henrik's drawing): one half circle and two half-moon pads, flat toward the head, round outside; they follow the nod a touch later than the eyes
        c.globalAlpha *= cl(hp); c.translate(17 * m.lx, -34 * (1 - hp) + 4 * nod + 10 * m.ly); c.fillStyle = W;
        c.beginPath(); c.moveTo(-69, 2); c.lineTo(-69, -10); c.arc(0, -10, 69, PI, 0); c.lineTo(69, 2); c.lineTo(62.5, 2); c.lineTo(62.5, -10); c.arc(0, -10, 62.5, 0, PI, true); c.lineTo(-62.5, 2); c.closePath();
        [[62.5, -15, 39, 1], [-62.5, 39, -15, -1]].forEach(function (q) { var x = q[0], a = q[1], b = q[2], z = q[3]; c.moveTo(x, a + 4 * z); c.quadraticCurveTo(x, a, x + 4 * z, a); c.bezierCurveTo(x + 36 * z, a, x + 36 * z, b, x + 4 * z, b); c.quadraticCurveTo(x, b, x, b - 4 * z); c.closePath(); });
        c.fill();   // one shape in one go, so nothing shows double while it fades
      }
      c.restore();
    },
    // Exporting: the eyes follow the real line around the film; from 80 % it can't wait.
    exp: function (c, t, d, a, m) {
      var s = a.state, to = cl((a._ln === undefined ? s.exp : a._ln) / 100), F = a.fr(), w = F.w, h = F.h; if (m.p === undefined) { m.p = to; m.lx = m.ly = m.hx = m.hy = 0; m.ph = 0; }
      m.p = near(m.p, to, d, 0.25);
      var q = m.p * 2 * (w + h), T = q < w ? [q - w / 2, -h / 2] : q < w + h ? [w / 2, q - w - h / 2] : q < 2 * w + h ? [w / 2 - (q - w - h), h / 2] : [-w / 2, h / 2 - (q - 2 * w - h)];
      var wait = cl((m.p - 0.8) / 0.17), cyc = t % mix(5.2, 2.2, wait), you = kf(cyc, 0, [0.9, 0.98, 1, sn], [mix(1.35, 1.6, wait), mix(1.43, 1.68, wait), 0, sn]); if (t < 2 || m.p > 0.985) you = t < 2 ? 0 : 1;
      m.lx = near(m.lx, cl(T[0] / (w / 2), -1, 1) * (1 - you), d, 0.035); m.ly = near(m.ly, cl((T[1] + 60) / (h * 0.44), -1, 1) * (1 - you), d, 0.035); m.hx = near(m.hx, m.lx, d, 0.2); m.hy = near(m.hy, m.ly, d, 0.2);
      m.ph += d * mix(1.6, 3.1, wait);
      var f = kf(t, 0, [0.5, 0.75, 1, io]) * (1 - you) * (1 - 0.75 * wait), k = kf(t, 0, [0.05, 0.42, 1, bk]), o = (mix(1, 0.54, f) + 0.12 * wait + 0.1 * Math.max(0, -m.ly)) * shut(blinks(t));
      c.globalAlpha = cl(t / 0.15);
      at(c, c.W / 2, c.H - 48, 0.78, pose(k, { x: 6 * m.hx - 12 * m.lx, y: 5 * m.hy - wait * 9 * Math.abs(Math.sin(PI * m.ph)), rot: UP * k + wait * 0.05 * Math.sin(PI * m.ph), lx: m.lx * cl(k), ly: m.ly * cl(k), oL: o, oR: o, brow: 0.58 * f, low: 0.08 * f, top: 9 * Math.max(0, m.ly) }));
    },
    // Film ready: jumps for joy on top of the film, lands as the play symbol and takes a bow. Runs once.
    ready: function (c, t, d, a, m0, cv) {
      var lift = Math.max(0.3, Math.min(1, (cv.getBoundingClientRect().bottom - 128) / 36));   // jumps stay below the clock of the phone
      var J = [[0.12, 0.5, 40], [0.62, 0.42, 26], [1.16, 0.66, 52]], up = 0, tilt = 0, sq = kf(t, 0, [0, 0.12, 0.2, o3], [0.12, 0.2, -0.12, o2], [0.36, 0.5, 0, io]);
      J.forEach(function (j, n) { var v = cl((t - j[0]) / j[1]); up += lift * j[2] * 4 * v * (1 - v); if (n < 2) tilt += (n ? -1 : 1) * 0.13 * Math.sin(PI * v); sq += (n < 2 ? 0.16 : 0.24) * bump(t, j[0] + j[1] - 0.05, j[0] + j[1] + 0.14); });
      var last = t > 1.16, sp = sn(cl((t - 1.24) / 0.5)), m = last ? 1 - io(cl((t - 1.36) / 0.32)) : 1, bow = kf(t, 0, [2.3, 2.46, -0.16, o2], [2.46, 2.85, 0.62, o3], [3.25, 3.65, 0, bk]), o = 0.62 * (1 + 0.3 * bump(t, 1.0, 1.3));
      at(c, c.W / 2 + 2 * bow, c.H - 44, 0.6, Object.assign({}, BASE, { y: -up + sq * 44 + 8 * Math.max(0, bow), m: m, joy: last ? 1 - cl((t - 1.2) / 0.2) : 1, oL: o, oR: o, rot: (last ? mix(UP, 2 * PI, sp) % (2 * PI) : UP + tilt) + bow * 0.85, gap: Math.abs(ring(t, 1.8, 8)) + 7 * Math.max(0, bow), hinge: 0.34 * Math.max(0, bow), sx: 1 + sq * 0.7, sy: 1 - sq }));
      return t < 3.7;
    },
    // Confetti out of the symbol the moment it lands: one burst in white and grey. Then it stops drawing for good.
    party: function (c, t, d, a, m, cv) {
      var T = t - 1.8; if (T > 2.3) { cv.width = cv.height = 0; return false; }
      if (T < 0) return; if (!m.b) m.b = bits();
      var k = 2.7;
      m.b.forEach(function (b) {
        var e = (1 - Math.exp(-k * T)) / k, x = c.W / 2 + b.vx * e + 7 * Math.sin(b.f + T * 5) * cl(T), y = 106 + b.vy * e + b.g * (T - e), al = 1 - sn(cl((T - b.end) / 0.5)); if (al <= 0) return;
        c.save(); c.globalAlpha = al; c.translate(x, y); c.rotate(b.f + b.s * T); c.scale(cl(T / 0.12), cl(T / 0.12) * Math.cos(b.f + b.tu * T)); c.fillStyle = b.c; c.beginPath();
        if (b.k === 0) c.roundRect(-b.z * 0.62, -b.z * 0.36, b.z * 1.24, b.z * 0.72, 1.4); else if (b.k === 1) { c.moveTo(-b.z * 0.5, -b.z * 0.6); c.lineTo(b.z * 0.62, 0); c.lineTo(-b.z * 0.5, b.z * 0.6); c.closePath(); } else c.arc(0, 0, b.z * 0.36, 0, 2 * PI);
        c.fill(); c.restore();
      });
    },
    // Asking for a change: pops up above the panel, reads what is typed, thinks, nods when it is done.
    ask: function (c, t, d, a, m, cv) {
      var s = a.state, open = s.panel && s.ptab !== 'tr', el = m.el || (m.el = a.rootEl.querySelector('.rpanel')); if (!el) return false;
      if (m.up === undefined) { m.up = 0; m.v = 0; m.lx = m.ly = m.br = m.one = 0; m.o = 1; m.txt = s.ask || ''; m.tt = -9; m.joy = 0; }
      var top = el.getBoundingClientRect().top, room = top > 128; cv.style.transform = 'translate(-50%,' + Math.round(top - c.H) + 'px)';
      var goal = open && room && t > 0.12 ? 1 : 0; m.v += ((goal - m.up) * 260 - m.v * (goal ? 21 : 32)) * d; m.up += m.v * d;
      if ((s.ask || '') !== m.txt) { m.txt = s.ask || ''; m.tt = t; }
      var mood = a.mood(), think = mood === 'm-think', glad = mood === 'm-joy', typing = !think && t - m.tt < 1.4, lx = 0, ly = 0, o = 1, br = 0, one = 0;
      if (glad && !m.joy) m.joy = t; if (!glad) m.joy = 0;
      if (think) { var P = [[0.35, -0.85], [-0.55, -0.8], [0.1, -0.9], [0.6, -0.6]][Math.floor(t / 0.75) % 4]; lx = P[0]; ly = P[1]; o = 0.68; br = 0.4; one = 1; }
      else if (typing) { lx = -1 + 1.7 * cl(m.txt.length / 30); ly = 0.95; o = 0.64; br = 0.15; }
      else if (!glad && t > 0.9 && t % 5.5 < 1.1) { lx = -0.5; ly = 0.9; o = 0.8; }
      m.lx = near(m.lx, lx, d, 0.035); m.ly = near(m.ly, ly, d, 0.035); m.o = near(m.o, o, d, 0.07); m.br = near(m.br, br, d, 0.09); m.one = near(m.one, one, d, 0.09);
      var j = m.joy ? t - m.joy : 9, op = m.o * (1 + 0.16 * bump(j, 0, 0.7)) * shut(blinks(t));
      at(c, c.W / 2, mix(c.H + 40, c.H - 62, m.up), 0.62, pose(1, { gap: 0, y: 6 * bump(j, 0.75, 0.97) + 8 * bump(j, 0.95, 1.2), lx: m.lx, ly: m.ly, oL: op, oR: op * (1 + 0.28 * m.one), brow: m.br, top: 9 * Math.max(0, m.ly), joy: j < 1.8 ? 0.7 * cl(j / 0.2) : 0 }));
      // over a playing film it only moves when something happens
      return !(s.playing && open && Math.abs(goal - m.up) < 0.004 && Math.abs(m.v) < 0.02 && !typing && !think && !glad && t > 1) && (open || m.up > 0.01);
    },
    // Making slow motion: dozes on the shot until the app has made it.
    doze: function (c, t, d, a) {
      var u = Math.max(0, t - 0.3), k = kf(t, 0, [0, 0.45, 1, sn]), w = 2 * PI * u / 5.2, b = function (z) { var q = ((u - z) % 5.2 + 5.2) % 5.2; return kf(q, 1, [2.6, 3.3, 0.25, sn], [3.9, 5.1, 1, sn]); }, L = kf(t, 0, [0.4, 1.3, 1, sn]), rest = a.state.playing;
      at(c, c.W / 2, c.H / 2, cl((c.W - 38) / 124, 0.2, 0.5), pose(k, { x: rest ? 0 : 10 * Math.sin(w), y: rest ? 0 : -4 * Math.sin(w * 2), rot: UP * k + (rest ? 0 : 0.08 * Math.sin(w - 0.5)), lx: rest ? 0 : 0.5 * Math.sin(w) * cl(k), oL: 1.04 - 0.94 * b(0) * L, oR: 1.04 - 0.94 * b(0.3) * L }));
      return !(rest && t > 1.5);
    }
  };
  // the white line around the box, the same one as around the film while it exports
  function line(c, p, R0, lw) {
    var b = lw ? lw / 2 : 2, w = c.W - 2 * b, h = c.H - 2 * b, r = Math.min(R0 ? R0 - b : 46.5, w / 2, h / 2), L = 2 * (w + h) - 8 * r + 2 * PI * r; if (p < 0.002) return;
    c.save(); c.beginPath(); c.moveTo(b + r, b); c.arcTo(b + w, b, b + w, b + h, r); c.arcTo(b + w, b + h, b, b + h, r); c.arcTo(b, b + h, b, b, r); c.arcTo(b, b, b + w, b, r); c.closePath();
    c.strokeStyle = W; c.lineWidth = lw || 4; c.lineCap = 'round'; c.setLineDash([L * Math.min(1, p), L * 2]); c.stroke(); c.restore();
  }
  function bits() {
    var out = [], G = ['#fff', '#c7c7cc', '#fff', '#8e8e93', '#e5e5ea', '#636366'], R = Math.random;
    for (var i = 0; i < 48; i++) { var g = (i + 0.5) / 24 - 1, v = 0.55 + 0.45 * R(); out.push({ vx: g * 470 * v + (R() - 0.5) * 60, vy: -(150 + 270 * R()) * (1 - 0.45 * g * g), g: 150 + 90 * R(), f: R() * 6.3, s: (R() - 0.5) * 7, tu: 5 + 6 * R(), z: 7 + 5 * R(), k: i % 7 === 3 ? 2 : i % 3 === 1 ? 1 : 0, end: 1.1 + 0.6 * R(), c: G[(i * 5 + (i >> 3)) % 6] }); }
    return out;
  }
  // the phone's own tap (newer apps only)
  function feel(kind) { try { var N = window.CutlineNative; if (N && N.feel) N.feel(kind); } catch (e) {} }
  // pictures of the clips, as soon as the app has made them
  var pics = {}, picGen = null;
  function pic(a, i) {
    var u = a.pics && a.pics[i]; if (picGen !== a.gen) { picGen = a.gen; pics = {}; } if (!u) return null;
    var p = pics[i]; if (!p || p.u !== u) { p = pics[i] = { u: u, im: new Image(), ok: false }; p.im.onload = function () { p.ok = true; }; p.im.src = u; } return p.ok ? p.im : null;
  }

  /* ---------- running: one loop for all places, asleep when there is nothing to show ---------- */
  var odd = false, half = function () { return app.state.exp >= 0; };   // while a film is being exported it draws every second frame only
  var live = [], raf = 0, last = 0, app = null;
  function loop() {
    raf = 0; if (!app || !app.rootEl) { live = []; return; } if (half() && (odd = !odd)) { raf = requestAnimationFrame(loop); return; } var n = now(), d = Math.min(0.05, Math.max(0.001, n - last)); last = n; var busy = false;
    live = live.filter(function (L) { return L.cv.isConnected; });
    live.forEach(function (L) {
      if (L.off) return; if (calm()) { if (L.calm && L.key !== 'exp' && L.key !== 'ask' && L.key !== 'cut' && L.key !== 'watch' && L.key !== 'listen' && L.key !== 'addl') return; L.calm = true; }
      var c = ctx(L.cv); if (!c) return; var t = calm() ? 60 : n - L.t0, r;
      try { r = S[L.key](c, t, d, app, L.m, L.cv); } catch (e) { L.off = true; return; }
      if (r === false) { L.off = true; if (L.key === 'ask') L.sleep = true; } else busy = true;
    });
    if (busy) raf = requestAnimationFrame(loop);
  }
  function wake() { if (!raf && live.some(function (L) { return !L.off; })) { last = now() - 0.016; raf = requestAnimationFrame(loop); } }
  function sig(s) { return [s.step, s.phase, s.exp >= 0, !!s.ready, !!s.imp, s.mw, s.adding, s.added > 0, s.panel && s.ptab !== 'tr', s.playing, s.sel, s.slv, s.fz ? s.fz.map(function (g) { return g.slow || 1; }).join() : ''].join('|'); }
  var was = '', beat = 0, asked = '', hadReady = false, ph = '';
  // called by the app's own clock (many times a second), so this must stay light
  function sync(a) {
    app = a; if (splash) splash.go(a); if (!a.rootEl) return; var s = a.state; button(a);
    var k = sig(s), ask = s.ask + '|' + a.mood() + '|' + s.panel; if (k === was && ask === asked && ++beat % 12) return;
    if (!!s.ready !== hadReady) { hadReady = !!s.ready; if (hadReady && s.ready.name) feel('done'); }
    if (s.phase === 'analyzing' && ph !== 'analyzing') feel('ready'); ph = s.phase;
    was = k; var askNew = ask !== asked; asked = ask;
    document.documentElement.classList.toggle('mk-asm', s.step === 'edit' && s.phase === 'assemble'); document.documentElement.classList.toggle('mk-mus', s.mw === 1 || s.mw === 2);
    a.rootEl.querySelectorAll('canvas[data-mk]').forEach(function (cv) {
      var key = cv.getAttribute('data-mk'); if (!S[key]) return; var L = live.find(function (x) { return x.cv === cv; });
      if (key === 'ask') {
        var open = s.panel && s.ptab !== 'tr'; if (!L) { if (!open) return; L = { cv: cv, key: key, t0: now(), m: {} }; live.push(L); }
        else if (L.sleep && (askNew || !s.playing) && (open || L.m.up > 0.01)) { if (L.m.up <= 0.01) { L.m = {}; L.t0 = now(); } L.off = L.sleep = false; }
        return;
      }
      if (!L) live.push({ cv: cv, key: key, t0: now(), m: {} });
      else if (key === 'doze' && L.off && !s.playing) L.off = false;
      else if (key === 'plus' && L.off && !s.imp && !s.added) { L.off = false; L.t0 = now(); }
    });
    wake();
  }

  /* ---------- the play button ---------- */
  var btn = { q: 0, v: 0, to: -1, cv: null, an: null, raf: 0, last: 0 };
  function drawBtn() { var c = ctx(btn.cv); if (!c) return false; ink = '#111'; at(c, c.W / 2, c.H / 2, 0.23 * c.W / 48, pose(btn.q, { sx: 1 - 0.05 * Math.sin(PI * cl(btn.q)), sy: 1 - 0.05 * Math.sin(PI * cl(btn.q)) })); ink = W; return true; }
  function stepBtn() {
    btn.raf = 0; if (!btn.cv || !btn.cv.isConnected) return; var n = now(), d = Math.min(0.05, n - btn.last); btn.last = n;
    for (var i = 0; i < 4; i++) { var h = d / 4; btn.v += ((btn.to - btn.q) * 420 - btn.v * 25) * h; btn.q += btn.v * h; }
    if (Math.abs(btn.to - btn.q) < 0.002 && Math.abs(btn.v) < 0.02) { btn.q = btn.to; btn.v = 0; drawBtn(); return; }
    drawBtn(); btn.raf = requestAnimationFrame(stepBtn);
  }
  function button(a) {
    if (!btn.cv || !btn.cv.isConnected) { var cv = a.state.step === 'edit' && a.rootEl.querySelector('canvas[data-mk="play"]'); if (!cv) return; btn.cv = cv; btn.an = null; btn.to = a.state.playing || a._go ? 1 : 0; btn.q = btn.to; btn.v = 0; if (!drawBtn()) { btn.cv = null; return; } life(); return; }
    var to = a.state.playing || a._go ? 1 : 0; if (to === btn.to) return; btn.to = to; life();
    if (calm()) { btn.q = to; btn.v = 0; drawBtn(); return; }
    btn.last = now() - 0.016; if (!btn.raf) btn.raf = requestAnimationFrame(stepBtn);
  }
  // while the film plays the eyes blink and glance aside: only a transform, so the picture is never disturbed
  function life() {
    if (btn.an) { btn.an.cancel(); btn.an = null; } if (!btn.to || calm() || !btn.cv.animate) return;
    var K = [[0, 0, 1], [0.27, 0, 1], [0.284, 0, 0.1], [0.32, 0, 1], [0.5, 0, 1], [0.512, 2.4, 1], [0.62, 2.4, 1], [0.632, 0, 1], [0.8, 0, 1], [0.814, 0, 0.1], [0.85, 0, 1], [1, 0, 1]];
    btn.an = btn.cv.animate(K.map(function (f) { return { offset: f[0], transform: 'translateX(' + f[1] + 'px) scaleY(' + f[2] + ')' }; }), { duration: 7000, iterations: Infinity, delay: 900 });
  }

  /* ---------- opening: wakes up while the editor loads, goes to its corner, then the screen fades in. Touches go through; a tap ends it. ---------- */
  var splash = null;
  function open() {
    var h = document.documentElement, box = document.createElement('div'), cv = document.createElement('canvas'), t0 = now(), dead = false, fly = 0, to = null, r = 0, svg = null;
    box.setAttribute('aria-hidden', 'true'); box.style.cssText = 'position:fixed;inset:0;z-index:400;pointer-events:none;background:#121214;transition:opacity .22s ease'; cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:401;pointer-events:none'; h.appendChild(box); h.appendChild(cv);
    var end = function () { if (dead) return; dead = true; cancelAnimationFrame(r); clearTimeout(wd); window.removeEventListener('pointerdown', end, true); if (svg) svg.style.visibility = ''; cv.remove(); box.style.opacity = '0'; setTimeout(function () { box.remove(); }, 240); splash = null; };
    var wd = setTimeout(end, 6000); window.addEventListener('pointerdown', end, true);
    var quiet = !window.CutlineNative || window.CutlineNative.quietStart, need = quiet ? 0.7 : 0.6; if (!quiet) { t0 = Infinity; window.addEventListener('load', function () { t0 = now(); }); }   // older apps show their own spinner until the page is there
    var step = function () {
      if (dead) return; var c = ctx(cv), n = now(), t = Math.max(0, n - t0); r = requestAnimationFrame(step); if (!c || !document.body) { if (t0 !== Infinity) t0 = n; return; }
      var g = fly ? cl((n - fly) / 0.36) : 0; if (g >= 1) { end(); return; }
      var e = io(g), q = fly ? kf(n - fly, 1, [0, 0.22, 0, io]) : kf(t, 0, [0.05, 0.36, 1, bk]), m = cl(q), u = t - 0.36, a = u < 0.17 ? 0 : u < 0.38 ? 1 : Math.floor((u + 0.46) / 0.42) % 4, lx = fly ? 0 : [-0.8, 0.8, 0, 0][a], ly = fly ? 0 : [0.1, 0, 0, 0.7][a];
      step.lx = near(step.lx || 0, lx, 0.016, 0.03); step.ly = near(step.ly || 0, ly, 0.016, 0.03); var o = shut(blink(t, 0.46) + blinks(Math.max(0, t - 1.6)));
      c.globalAlpha = cl(t / 0.12); at(c, to ? mix(c.W / 2, to.x, e) : c.W / 2, to ? mix(c.H * 0.48, to.y, e) - 50 * Math.sin(PI * e) : c.H * 0.48, to ? mix(1, to.k, e) : 1, pose(q, { lx: step.lx * m, ly: step.ly * m, top: 9 * Math.max(0, step.ly) * m, oL: o, oR: o }));
    };
    r = requestAnimationFrame(step);
    return { go: function (a) {
      if (dead || fly || !(now() - t0 > need)) return; if (a.state.step !== 'name') { end(); return; }
      svg = a.rootEl && a.rootEl.querySelector('[aria-label="New project"] svg'); if (!svg) return; var b = svg.getBoundingClientRect(); if (!b.width) return;
      to = { x: b.left + b.width / 2, y: b.top + b.height / 2, k: b.width / 140 }; fly = now(); svg.style.visibility = 'hidden';
    } };
  }
  if (!calm() && document.documentElement) { try { splash = open(); } catch (e) { splash = null; } }
  // the still mark for the header, same shape
  var svgPath = halves.map(function (H) { var s = '', c = { beginPath: function () {}, lineTo: function (x, y) { s += (s ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1); }, quadraticCurveTo: function (a, b, x, y) { s += 'Q' + [a, b, x, y].map(function (v) { return v.toFixed(1); }).join(' '); }, closePath: function () { s += 'Z'; } }; poly(c, H.o); return s; }).join('');
  window.CutlineMark = { sync: function (a) { try { sync(a); } catch (e) { window.CutlineMark.err = String(e && e.stack || e); } }, path: svgPath, busy: function () { return !!raf || !!btn.raf; }, live: function () { return live.filter(function (L) { return !L.off; }).map(function (L) { return L.key; }); } };
})();
