// Cutline transitions: one definition shared by the live preview and the export renderer.
// Every transition straddles the cut: it builds on the outgoing shot, peaks around the cut, and settles on the incoming shot.
// params() describes WHAT to draw (layers, offsets, blur); paint() draws it onto any 2D canvas, so preview and export match.
window.CutlineFX = (function () {
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const inOutCubic = x => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const SPEED = {
    Even: { f: x => x, slope: 1 },
    Smooth: { f: x => 0.5 - Math.cos(Math.PI * x) / 2, slope: Math.PI / 2 },
    Dynamic: { f: inOutCubic, slope: 3 },
    Aggressive: { f: x => (x < 0.5 ? 16 * Math.pow(x, 5) : 1 - Math.pow(-2 * x + 2, 5) / 2), slope: 5 }
  };
  // cubic-bezier easing (same maths as CSS): the pro "snappy" feel is a late, hard start and a long soft landing
  const bez = (x1, y1, x2, y2) => { const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx, cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
    const X = t => ((ax * t + bx) * t + cx) * t, Y = t => ((ay * t + by) * t + cy) * t, dX = t => (3 * ax * t + 2 * bx) * t + cx;
    return x => { x = clamp(x, 0, 1); let t = x; for (let i = 0; i < 6; i++) { const d = dX(t); if (Math.abs(d) < 1e-6) break; t -= (X(t) - x) / d; } t = clamp(t, 0, 1); let lo = 0, hi = 1; if (Math.abs(X(t) - x) > 1e-4) { for (let i = 0; i < 24; i++) { t = (lo + hi) / 2; if (X(t) < x) lo = t; else hi = t; } } return Y(t); }; };
  const SLIDE_E = { Smooth: bez(0.65, 0, 0.25, 1), Dynamic: bez(0.78, 0, 0.12, 1), Aggressive: bez(0.92, 0, 0.06, 1) };
  // ---- settings (one shared set per transition type; the app pushes them in with setCfg) ----
  // ramp, pop, flick, dirf and white are measured frame by frame from the reference videos; the others follow the written descriptions
  const DEF = {
    ramp: { dur: 0.33, zoom: 'Off', land: 135, blur: 20, speed: 'Even', dir: 'Forward' },
    whip: { dur: 0.4, dir: 'Left', intensity: 'Strong', blur: 70, speed: 'Dynamic' },
    mask: { dur: 0.6, dir: 'Left', shape: 'Organic', soft: 40, blur: 60, speed: 'Dynamic' },
    slide: { dur: 0.6, dir: 'Left', dist: 'Strong', blur: 70, speed: 'Dynamic', edge: 'Crop' },
    speed: { dur: 0.8, shape: 'Both', strength: 65, speed: 'Dynamic', blur: 70, zoom: 30, impact: 35, glow: 35, chroma: 40 },
    leak: { dur: 0.8, dir: 'Left', color: 'Warm', intensity: 65, spread: 70, soft: 60, burn: 20, random: 'On', blur: 0, speed: 'Smooth' },
    pop: { dur: 0.17, way: 'Next clip in', flash: 'White' },
    flick: { dur: 0.17, blinks: 2, way: 'Next clip in', flash: 'White' },
    dirf: { dur: 0.13, dir: 'Horizontal', blur: 70, neg: 100 },
    white: { dur: 0.04, flash: 60 },
    rev: { dur: 1.17, flash: 'On' },
    box: { dur: 0.75, lines: 'Off', order: 'Snake' },
    one: { dur: 0.23, white: 'On' },
    flash: { dur: 0.4, style: 'Single', treat: 'B&W Negative', timing: 'Smooth', flashInt: 0, negStr: 100, contrast: 20, expo: 0 }
  };
  const RAMP_DEF = DEF.ramp;
  const cfgs = {}; Object.keys(DEF).forEach(k => { cfgs[k] = Object.assign({}, DEF[k]); });
  const cfg = cfgs.ramp; // kept for older callers
  const ZOOM = { Off: 0, Subtle: 0.18, Medium: 0.38, Strong: 0.65 };
  const DIST = { Subtle: 0.14, Medium: 0.3, Strong: 0.55 };
  const LIM = { pop: [0.1, 0.5], flick: [0.1, 0.6], dirf: [0.08, 0.5], white: [0.04, 0.5], rev: [0.7, 2], box: [0.75, 0.75], one: [0.23, 0.23], ramp: [0.3, 1.2], whip: [0.2, 1.0], flash: [0.15, 0.8], slide: [0.3, 1.2], mask: [0.3, 1.2], leak: [0.3, 1.5], speed: [0.3, 1.5] };
  const SLIDE_D = { Subtle: 0.5, Medium: 0.75, Strong: 1 };
  function setCfg(c, type) {
    type = type || 'ramp'; if (!c || !cfgs[type]) return; const t = cfgs[type], d = DEF[type];
    Object.keys(d).forEach(k => { t[k] = c[k] !== undefined ? c[k] : d[k]; });   // a setting that was undone goes back to its default
    t.dur = clamp(Number(t.dur) || d.dur, LIM[type][0], LIM[type][1]); t.blur = clamp(Number(t.blur), 0, 100); if (isNaN(t.blur)) t.blur = d.blur;
    if (!(t.speed in SPEED)) t.speed = d.speed;
    if (type === 'ramp') { if (!(t.zoom in ZOOM)) t.zoom = 'Medium'; if (t.dir !== 'Reverse') t.dir = 'Forward'; t.land = clamp(Number(t.land) || d.land, 100, 150); }
    if (type === 'dirf') { if (t.dir !== 'Vertical') t.dir = 'Horizontal'; t.neg = clamp(Number(t.neg), 0, 100); if (isNaN(t.neg)) t.neg = d.neg; }
    if (type === 'white') { t.flash = clamp(Number(t.flash), 0, 100); if (isNaN(t.flash)) t.flash = d.flash; }
    if (type === 'rev' && t.flash !== 'Off') t.flash = 'On';
    if (type === 'box') { if (t.lines !== 'On') t.lines = 'Off'; if (t.order !== 'Row by row') t.order = 'Snake'; }
    if (type === 'one' && t.white !== 'Off') t.white = 'On';
    if (type === 'flick') { t.blinks = clamp(Math.round(Number(t.blinks)) || d.blinks, 1, 6); if (t.way !== 'Old clip stays') t.way = 'Next clip in'; if (t.flash !== 'Negative' && t.flash !== 'Off') t.flash = 'White'; }
    if (type === 'pop') { if (t.way !== 'Old clip stays') t.way = 'Next clip in'; if (t.flash === 'Negative') t.flash = 'Color'; if (t.flash !== 'Color') t.flash = 'White'; }   // Negative was replaced by Color (2026-12-27); older films follow
    if (type === 'mask') { if (['Left', 'Right', 'Up', 'Down'].indexOf(t.dir) < 0) t.dir = 'Left'; if (['Organic', 'Geometric', 'Full Frame'].indexOf(t.shape) < 0) t.shape = 'Organic'; t.soft = clamp(Number(t.soft), 0, 100); if (isNaN(t.soft)) t.soft = d.soft; }
    if (type === 'slide') { if (!(t.dist in SLIDE_D)) t.dist = 'Medium'; if (['Left', 'Right', 'Up', 'Down'].indexOf(t.dir) < 0) t.dir = 'Left'; if (t.edge !== 'Fit') t.edge = 'Crop'; }
    if (type === 'flash') { if (['Single', 'Double', 'Triple'].indexOf(t.style) < 0) t.style = 'Single'; if (t.treat !== 'Color Negative') t.treat = 'B&W Negative'; if (['Smooth', 'Fast', 'Aggressive'].indexOf(t.timing) < 0) t.timing = 'Fast'; ['flashInt', 'negStr', 'contrast'].forEach(k => { t[k] = clamp(Number(t[k]), 0, 100); if (isNaN(t[k])) t[k] = d[k]; }); t.expo = clamp(Number(t.expo) || 0, -50, 50); }
    if (type === 'speed') { if (['Both', 'Slow-in/Fast-out', 'Fast-in/Slow-out'].indexOf(t.shape) < 0) t.shape = 'Both'; ['strength', 'zoom', 'impact', 'glow', 'chroma'].forEach(k => { t[k] = clamp(Number(t[k]), 0, 100); if (isNaN(t[k])) t[k] = d[k]; }); }
    if (type === 'leak') { if (['Left', 'Right', 'Top', 'Bottom', 'Corners', 'Random'].indexOf(t.dir) < 0) t.dir = 'Left'; if (['Warm', 'Golden', 'Orange', 'Red', 'White'].indexOf(t.color) < 0) t.color = 'Warm'; ['intensity', 'spread', 'soft', 'burn'].forEach(k => { t[k] = clamp(Number(t[k]), 0, 100); if (isNaN(t[k])) t[k] = d[k]; }); if (t.random !== 'Off') t.random = 'On'; }
    if (type === 'whip') { if (!(t.intensity in DIST)) t.intensity = 'Medium'; if (['Left', 'Right', 'Up', 'Down'].indexOf(t.dir) < 0) t.dir = 'Left'; }
  }
  // seconds before / after the cut; f scales the window down when a neighbouring shot is short
  function spec(type, f) {
    const t = cfgs[type]; if (!t) return null; const D = t.dur * (f === undefined ? 1 : f);
    if (type === 'ramp') { const r = t.dir === 'Reverse' ? 0.36 : 0.5; return { pre: D * r, post: D * (1 - r) }; }
    if (type === 'pop') return t.way === 'Old clip stays' ? { pre: 0, post: D } : { pre: D, post: 0 };   // on one side of the cut only
    if (type === 'flick') return t.way === 'Old clip stays' ? { pre: 0, post: D } : { pre: D, post: 0 };   // on one side of the cut only, like the cutout
    if (type === 'white') return { pre: 0, post: Math.max(D, 1 / 24) };   // a clean cut, then the flash on the next clip
    if (type === 'box' || type === 'one') return { pre: 0, post: D };   // the first box lands on the cut; the old clip plays on underneath
    if (type === 'rev') return { pre: D * revKeys().end / 35, post: 1 / 24 };   // the move ends on the cut; after it comes one film frame of flash
    if (type === 'whip') return { pre: D * 0.62, post: D * 0.38 };   // slow build, quick settle
    return { pre: D * 0.5, post: D * 0.5 };
  }
  const ZERO = () => ({ k: 1, tx: 0, blur: 0, br: 1, sep: 0, inv: 0, hue: 0, sat: 1, zb: 0 });
  // common timing: u 0..1 over the whole window, vel 0..1 (normalised speed), s = progress of the move (out: 0->1 into the cut, in: 1->0 away from it)
  function tl(rel, sp, speed) {
    const u = clamp((rel + sp.pre) / (sp.pre + sp.post), 0, 1), uc = sp.pre / (sp.pre + sp.post), sc = SPEED[speed], P = sc.f, pc = P(uc), e = 0.01;
    const vel = clamp((P(clamp(u + e, 0, 1)) - P(clamp(u - e, 0, 1))) / (2 * e) / sc.slope, 0, 1.2);
    const out = u <= uc; const s = out ? (pc > 0 ? P(u) / pc : 1) : 1 - (P(u) - pc) / Math.max(1e-6, 1 - pc);
    return { u, uc, vel, s: clamp(s, 0, 1), out };
  }
  // layer: w = 'out' | 'in' (which clip), tx/ty offset as fraction of width/height, k scale. bx/by: motion blur vector (fractions of W/H). zb: zoom blur spread. mir: mirror-tile to avoid black edges.
  // ---- Speed Ramp: the footage itself changes speed around the cut ----
  // v(x) = playback speed relative to normal. Outgoing tail x: 0 -> 1 (window start to the cut), incoming head x: 0 -> 1 (the cut to window end).
  function speedShape() {
    const c = cfgs.speed, S = 1.4 + 1.8 * c.strength / 100, fast = S, slow = 1 / (1 + (S - 1) * 0.45);
    return c.shape === 'Slow-in/Fast-out' ? { vo: slow, vi: fast } : c.shape === 'Fast-in/Slow-out' ? { vo: fast, vi: slow } : { vo: fast, vi: fast };
  }
  // pro ramp shape: the speed-up accelerates late so it peaks exactly on the cut, then drops fast and lingers (like an impact)
  const RAMP_P = { Smooth: 2.2, Dynamic: 3, Aggressive: 4.2 };
  function speedAt(side, x) { const c = cfgs.speed, sh = speedShape(), pw = RAMP_P[c.speed] || 3; x = clamp(x, 0, 1); return side === 'out' ? 1 + (sh.vo - 1) * Math.pow(x, pw) : 1 + (sh.vi - 1) * Math.pow(1 - x, pw * 0.7); }
  // ---- Reverse: the last second of the old clip moves like a record under a DJ's hand: fast forward, back, a little forward, back ----
  // [film pictures (1/30 s) since the start of the move, place in the clip (1/30 s)]. The first stroke is at full speed at once; without the flash the last one is at full speed when it cuts.
  function revKeys() { const on = cfgs.rev.flash !== 'Off', k = [[0, 0], [12, 68], [20, 22], [25, 44], [on ? 35 : 33, 2]]; return { k, on, end: k[4][0] }; }
  function revPos(x) {   // x: film pictures since the start
    const R = revKeys(), K = R.k; x = clamp(x, 0, R.end); let i = 0; while (i < 3 && x > K[i + 1][0]) i++;
    const u = (x - K[i][0]) / (K[i + 1][0] - K[i][0]), e = i === 0 ? Math.sin(Math.PI * u / 2) : i === 3 && !R.on ? 1 - Math.cos(Math.PI * u / 2) : (1 - Math.cos(Math.PI * u)) / 2;
    return K[i][1] + (K[i + 1][1] - K[i][1]) * e;
  }
  // how much of the old shot the move may use, and the second in the clip for a moment of the film (null outside the move)
  function revWin(segs, trans, ci) { if (trans[ci] !== 'rev') return null; const w = win(segs, trans, ci); return w && { t0: w.t0, cut: segs[ci].start, len: segs[ci].start - w.t0 }; }
  function revAt(segs, trans, si, t) {
    const w = segs[si + 1] && revWin(segs, trans, si + 1); if (!w || t < w.t0 - 1e-6) return null;
    const g = segs[si], m = g.slow && g.slowM, off = m ? m.head : g.off, sp = g.slow > 1 ? g.slow : 1, cd = (m ? m.dur : window.CutlineFX.clipDur ? window.CutlineFX.clipDur(g) : 1e9) - 0.1;
    const x0 = off + (w.t0 - g.start) * sp, R = revKeys(), sc = w.len * 30 / R.end / 30, A = Math.max(0, Math.min(1, (cd - x0) / (68 * sc)));   // a clip with little footage left moves less far
    return x0 + revPos((t - w.t0) / w.len * R.end) * sc * A;
  }
  // the stretch of the clip that one film picture shows: half a frame of movement, for the motion blur
  function revSpan(segs, trans, si, t) { const a = revAt(segs, trans, si, t); if (a === null) return null; const w = revWin(segs, trans, si + 1), b = revAt(segs, trans, si, Math.min(w.cut, t + w.len / revKeys().end / 2)); return a < b ? [a, b] : [b, a]; }
  // extra source seconds consumed (+) or saved (-) by the ramp, for shot si at timeline time t
  function srcShift(segs, trans, si, t) {
    let d = 0;
    const win = ci => { const s0 = spec('speed'); const lo = segs[ci - 1].len, li = segs[ci].len; return Math.min(1, 0.45 * lo / Math.max(1e-6, s0.pre), 0.45 * li / Math.max(1e-6, s0.post)); };
    const integ = (side, len, upto) => { const n = 24; let a = 0; for (let i = 0; i < n; i++) { const x0 = (i + 0.5) / n * upto; a += (speedAt(side, x0 / len) - 1) * (upto / n); } return a; };
    const nx = si + 1;
    if (trans[nx] === 'speed' && segs[nx]) { const f = win(nx), sp = spec('speed', f), tc = segs[nx].start, u = t - (tc - sp.pre); if (u > 0) d += integ('out', sp.pre, Math.min(u, sp.pre)); }
    { const r = revAt(segs, trans, si, t); if (r !== null) { const g = segs[si]; return r - ((g.slow && g.slowM ? g.slowM.head : g.off) + (t - g.start) * (g.slow > 1 ? g.slow : 1)); } }
    if (si > 0 && trans[si] === 'speed') { const f = win(si), sp = spec('speed', f), u = t - segs[si].start; if (u > 0) d += integ('in', sp.post, Math.min(u, sp.post)); }
    return d;
  }
  // points for the curve preview in the settings sheet: [{x, v}] over the whole window
  function speedCurve() { const o = []; for (let i = 0; i <= 40; i++) { const x = i / 40; o.push({ x, v: x <= 0.5 ? speedAt('out', x * 2) : speedAt('in', (x - 0.5) * 2) }); } return o; }
  // fps: frames per second of the film being made (export and iPhone player); left out in the live browser preview
  function params(type, rel, f, ci, fps) {
    const p = ZERO(), sp = spec(type, f); if (!sp) return p;
    p.ci = ci; p.rel = rel;
    if (type === 'ramp') {
      const c = cfgs.ramp, T = tl(rel, sp, c.speed); T.out = rel < -1e-4;   // the frame on the cut already belongs to the next clip
      const Z = T.out ? ZOOM[c.zoom] : c.land / 100 - 1;   // old clip zooms in; next clip starts at c.land % and settles at 100 %
      if (!Z) T.vel = 0;   // that side stands still: no blur or glow either
      p.zc = 1; p.L = [{ w: T.out ? 'out' : 'in', tx: 0, ty: 0, k: 1 + Z * T.s }]; p.k = 1 + Z * T.s; p.zb = (c.blur / 100) * Z * 0.9 * T.vel; p.ty = 'ramp'; p.vel = T.vel; p.disp = 0.02 * (c.blur / 100) * T.vel;
    } else if (type === 'dirf') {
      // Directional Flash: light and dark swap places (colours stay), strongest on the cut, while a blur along one direction keeps growing until the effect ends
      const c = cfgs.dirf, u = clamp((rel + sp.pre) / Math.max(1e-6, sp.pre + sp.post), 0, 1), bl = 0.2 * (c.blur / 70) * Math.pow(u, 1.5);
      p.zc = 1; p.ty = 'dirf'; p.vel = 0; p.bloom = 0; p.disp = 0; p.L = [{ w: rel < -1e-4 ? 'out' : 'in', tx: 0, ty: 0, k: 1 }];
      p.neg = -(c.neg / 100) * (1 - Math.abs(2 * u - 1));   // below zero = swap lightness only
      if (c.dir === 'Vertical') p.by = bl; else p.bx = bl;
    } else if (type === 'white') {
      // White Flash: a clean cut whose first picture is blown out (1.5 stops brighter, then 60 % white: measured from the reference video). At the shortest duration that is one film frame; longer ones fade back.
      const c = cfgs.white, hold = fps ? Math.max(1, Math.floor(fps / 24)) / fps : 1 / 24, x = Math.max(0, rel), env = x < hold - 1e-4 ? 1 : c.dur > 0.045 ? Math.pow(clamp(1 - (x - hold + 1 / 30) / Math.max(1e-6, sp.post), 0, 1), 1.6) : 0;
      p.zc = 1; p.ty = 'white'; p.vel = 0; p.bloom = 0; p.disp = 0; p.L = [{ w: rel < -1e-4 ? 'out' : 'in', tx: 0, ty: 0, k: 1 }];
      p.flash = (c.flash / 100) * env; p.expo = 1.5 * Math.min(1, c.flash / 60) * env;
    } else if (type === 'rev') {
      // Reverse: the movement itself is in the footage (revAt); here only the flash on the first picture of the next clip, the same as White Flash
      const hold = fps ? Math.max(1, Math.floor(fps / 24)) / fps : 1 / 24, hit = rel > -1e-4 && rel < hold - 1e-4 && cfgs.rev.flash !== 'Off';
      p.zc = 1; p.ty = 'rev'; p.remap = true; p.vel = 0; p.bloom = 0; p.disp = 0; p.L = [{ w: rel < -1e-4 ? 'out' : 'in', tx: 0, ty: 0, k: 1 }];
      if (hit) { p.flash = 0.6; p.expo = 1.5; }
    } else if (type === 'box') {
      // Boxes: the picture is split 3 x 3 and the next clip fills one box at a time, from the top left. Both clips keep moving.
      // L.box = 100 + number of boxes filled, + 20 for Row by row, + 40 with thin black lines (the same number in gl.js and Compositor.swift)
      const c = cfgs.box, u = clamp(rel / Math.max(1e-6, sp.post), 0, 1), n = Math.min(9, Math.floor(u * 9 + 1e-3) + 1);
      p.zc = 1; p.dual = 1; p.ty = 'box'; p.remap = true; p.vel = 0; p.bloom = 0; p.disp = 0;
      p.L = [{ w: 'out', tx: 0, ty: 0, k: 1, a: 1 }, { w: 'in', tx: 0, ty: 0, k: 1, a: 1, box: 100 + n + (c.order === 'Snake' ? 0 : 20) + (c.lines === 'On' ? 40 : 0) }];
    } else if (type === 'one') {
      // Box: one box in the middle (60 x 50 %), white for two film pictures, then the next clip in it, then the whole picture. L.box: 200 = the clip, 201 = white
      const c = cfgs.one, hold = Math.min(1 / 15, sp.post * 0.45);
      p.zc = 1; p.dual = 1; p.ty = 'one'; p.remap = true; p.vel = 0; p.bloom = 0; p.disp = 0;
      p.L = [{ w: 'out', tx: 0, ty: 0, k: 1, a: 1 }, { w: 'in', tx: 0, ty: 0, k: 1, a: 1, box: c.white !== 'Off' && rel < hold - 1e-3 ? 201 : 200 }];
    } else if (type === 'flick') {
      // Cutout Flicker: the person or thing from one shot, cut out, on top of the other shot. The shape stays on and flickers between as filmed and white (or negative).
      // Cutting out (p.pop) needs the iPhone app 0.11 or later, or cutout.js in a browser. Without either, the whole shot blinks on the same beats.
      const c = cfgs.flick, n = c.blinks * 2, u = clamp((rel + sp.pre) / Math.max(1e-6, sp.pre + sp.post), 0, 1) + 1e-4, i = Math.floor(u * n), stay = c.way === 'Old clip stays', hit = u < 1 && i % 2 === 1;
      const N = typeof window !== 'undefined' && (window.CutlineNative || window.CutlineCutout), a = stay ? 'in' : 'out', b = stay ? 'out' : 'in', cut = !!(N && N.cutoutFlicker > 1), off = c.flash === 'Off';   // Flash off: the shape itself blinks on and off
      p.zc = 1; p.dual = 1; p.ty = 'flick'; p.vel = 0; p.bloom = 0; p.disp = 0; p.L = [{ w: a, tx: 0, ty: 0, k: 1, a: 1 }, { w: b, tx: 0, ty: 0, k: 1, a: (hit && !(cut && off)) || (!stay && rel > -1e-4) ? 1 : 0 }];
      if (N && N.cutoutFlicker && (cut ? !(off && hit) : hit) && (stay ? u < 1 : rel < -1e-4)) p.pop = { w: b, mode: 10 + (!hit || off ? 1 : c.flash === 'Negative' ? 3 : 2) };   // 10 more: tells the compositor that this is the flicker (2 = app 0.12: the shape may come from the other clip; app 0.11 blinks the whole shot instead)
    } else if (type === 'pop') {
      // Cutout Flash: the person or thing from one shot, cut out, on top of the other shot. The shape stands still in one look (solid white, or in color as filmed) for the whole time: this one never blinks, blinking is Cutout Flicker.
      // The shape (p.pop) is drawn by the Metal compositor on the iPhone and by cutout.js + gl.js in a browser; without a subject it is one soft flash that is strongest on the cut (Color never flashes: a clean cut).
      const c = cfgs.pop, u = clamp((rel + sp.pre) / Math.max(1e-6, sp.pre + sp.post), 0, 1) + 1e-4, stay = c.way === 'Old clip stays', color = c.flash === 'Color', env = clamp(stay ? 1 - u : u, 0, 1);
      p.zc = 1; p.ty = 'pop'; p.vel = 0; p.bloom = 0; p.disp = 0; p.L = [{ w: stay ? 'in' : 'out', tx: 0, ty: 0, k: 1 }]; p.pop = { w: stay ? 'out' : 'in', mode: color ? 1 : 2 };
      if (!color) p.flash = 0.7 * env;
    } else if (type === 'mask') {
      const c = cfgs.mask, T = tl(rel, sp, c.speed), sc = SPEED[c.speed], u = T.u, X = sc.f(u), horiz = c.dir === 'Left' || c.dir === 'Right', sg = (c.dir === 'Left' || c.dir === 'Up') ? 1 : -1, B = 1.3;
      const cen = sg * (1 + B / 2) * (1 - 2 * X);
      p.zc = 1; p.L = [{ w: T.out ? 'out' : 'in', tx: 0, ty: 0, k: 1 }];
      p.mask = { horiz, lead: cen - B / 2, trail: cen + B / 2, shape: c.shape, soft: c.soft / 100, seed: ci || 0, u };
      p.mb = (c.blur / 100) * 0.22 * T.vel * (sg > 0 ? 1 : -1) * (horiz ? 1 : 1); p.ty = 'mask';
    } else if (type === 'slide') {
      const c = cfgs.slide, u = clamp((rel + sp.pre) / (sp.pre + sp.post), 0, 1), sc = { f: SLIDE_E[c.speed] || SLIDE_E.Dynamic, slope: 3 }, X = sc.f(u), e = 0.01;
      const vel = clamp((sc.f(clamp(u + e, 0, 1)) - sc.f(clamp(u - e, 0, 1))) / (2 * e) / sc.slope, 0, 1.2);
      const D = SLIDE_D[c.dist], sg = (c.dir === 'Left' || c.dir === 'Up') ? -1 : 1, horiz = c.dir === 'Left' || c.dir === 'Right';
      const k = c.edge === 'Fit' ? 1 - 0.1 * Math.sin(Math.PI * X) : 1, oo = sg * D * X, io = -sg * D * (1 - X), ia = D >= 1 ? 1 : clamp(X / 0.55, 0, 1);
      p.zc = 1; p.dual = 1; p.L = [{ w: 'out', tx: horiz ? oo : 0, ty: horiz ? 0 : oo, k, a: 1, full: c.edge !== 'Fit' }, { w: 'in', tx: horiz ? io : 0, ty: horiz ? 0 : io, k, a: ia, full: false }]; p.ty = 'slide'; p.vel = 0; p.bloom = 0; p.disp = 0;
      
    } else if (type === 'flash') {
      const c = cfgs.flash, u = clamp((rel + sp.pre) / (sp.pre + sp.post), 0, 1), uc = sp.pre / (sp.pre + sp.post);
      // the negative switches fully on and off (half a negative is only grey); Double and Triple are equal beats with a black and white picture between them
      const span = { Smooth: 0.44, Fast: 0.32, Aggressive: 0.2 }[c.timing], n = c.style === 'Triple' ? 3 : c.style === 'Double' ? 2 : 1, tot = Math.min(0.8, span * (1 + 0.4 * (n - 1))), q = (u - uc) / tot + 0.5 + 1e-4;
      const hit = q >= 0 && q < 1 && Math.floor(q * (2 * n - 1)) % 2 === 0, side = Math.max(1e-6, 0.5 - tot / 2), away = Math.max(0, Math.abs(u - uc) - tot / 2) / side;   // away: 0 in the flash, 1 at the edge of the window
      let env = 1 - away; env = clamp(env, 0, 1); const bw = c.treat === 'B&W Negative';
      p.zc = 1; p.ty = 'flash'; p.L = [{ w: u <= uc ? 'out' : 'in', tx: 0, ty: 0, k: 1 + 0.035 * env }];
      p.neg = hit ? c.negStr / 100 : 0; p.bw = bw ? env : 0;   // colour drains, the negative snaps in, colour returns
      p.contrast = (c.contrast / 100) * env; p.flash = (hit ? 1 : 0) * (c.flashInt / 100) * Math.pow(env, 3) * 0.75; p.expo = (c.expo / 50) * env;
    } else if (type === 'speed') {
      const c = cfgs.speed, out = rel < 0, x = out ? (rel + sp.pre) / sp.pre : rel / sp.post, v = speedAt(out ? 'out' : 'in', x), sh = speedShape();
      const peak = Math.max(sh.vo, sh.vi), fastness = clamp((v - 1) / Math.max(0.01, peak - 1), 0, 1), env = out ? Math.pow(clamp(x, 0, 1), 1.5) : Math.pow(1 - clamp(x, 0, 1), 1.5);
      // impact: a small camera shake that hits at the cut and dies away, scaled by how fast the footage is moving
      const after = rel > 0 ? Math.exp(-rel * 9) : 0, shk = (c.impact / 100) * (0.006 * fastness * (out ? Math.pow(clamp(x, 0, 1), 3) : 0) + 0.012 * after * fastness);
      const sx = shk * (Math.sin(rel * 83 + 1.3) + 0.6 * Math.sin(rel * 51)), sy = shk * (Math.sin(rel * 71 + 4.1) + 0.6 * Math.sin(rel * 47 + 2));
      p.zc = 1; p.ty = 'speed'; p.remap = true; p.L = [{ w: out ? 'out' : 'in', tx: sx, ty: sy, k: 1 + 0.16 * (c.zoom / 100) * env + 2.2 * shk }];
      p.zb = (c.blur / 100) * 0.2 * fastness; p.vel = fastness * 0.6; p.disp = 0.028 * (c.chroma / 100) * fastness;
      p.bloom = (c.glow / 100) * 0.9 * fastness * fastness; p.expo = (c.glow / 100) * 0.55 * fastness * fastness;
    } else if (type === 'leak') {
      const c = cfgs.leak, u = clamp((rel + sp.pre) / (sp.pre + sp.post), 0, 1), uc = sp.pre / (sp.pre + sp.post);
      // light builds slower than it clears; peak sits on the cut
      const w = u <= uc ? u / uc : (1 - u) / (1 - uc); const e0 = Math.exp(-Math.pow(1 / 0.3, 2)), env = clamp((Math.exp(-Math.pow((1 - w) / 0.3, 2)) - e0) / (1 - e0), 0, 1);
      const hsh = x => { const q = Math.sin(x * 127.1 + 311.7) * 43758.5453; return q - Math.floor(q); };
      const mode = c.dir === 'Random' ? Math.floor(hsh((ci || 0) + 1.7) * 5) : ['Left', 'Right', 'Top', 'Bottom', 'Corners'].indexOf(c.dir);
      p.zc = 1; p.ty = 'leak'; p.L = [{ w: u <= uc ? 'out' : 'in', tx: 0, ty: 0, k: 1 + 0.03 * env }];
      p.leak = { env, mode, color: ['Warm', 'Golden', 'Orange', 'Red', 'White'].indexOf(c.color), inten: c.intensity / 100, spread: c.spread / 100, soft: c.soft / 100, burn: c.burn / 100, seed: c.random === 'On' ? (ci || 0) * 3.17 + 0.5 : 0.5, time: u };
      // 2D fallback (no WebGL): a warm wash
      p.flash = 0.55 * env * (c.intensity / 100); p.expo = 0.3 * env;
    } else if (type === 'whip') {
      const c = cfgs.whip, T = tl(rel, sp, c.speed), d = DIST[c.intensity], sg = (c.dir === 'Left' || c.dir === 'Up') ? -1 : 1, horiz = c.dir === 'Left' || c.dir === 'Right';
      // snap: a slow, gathering build that whips away at full speed through the cut, then the next shot lands and settles
      const ex = { Smooth: 2.6, Dynamic: 3.6, Aggressive: 5 }[c.speed] || 3.6, xo = T.u / Math.max(1e-6, T.uc), xi = (T.u - T.uc) / Math.max(1e-6, 1 - T.uc);
      const sS = T.out ? Math.pow(clamp(xo, 0, 1), ex) : Math.pow(1 - clamp(xi, 0, 1), ex * 0.8), vS = T.out ? Math.pow(clamp(xo, 0, 1), ex - 1) : Math.pow(1 - clamp(xi, 0, 1), ex * 0.8 - 1);
      T.s = sS; T.vel = clamp(vS, 0, 1);
      const off = T.out ? sg * d * T.s : -sg * d * T.s, bl = (c.blur / 100) * d * T.vel * 1.25;
      p.zc = 1; p.mir = true; p.L = [{ w: T.out ? 'out' : 'in', tx: horiz ? off : 0, ty: horiz ? 0 : off, k: 1 }];
      if (horiz) p.bx = bl; else p.by = bl;
      p.ty = 'whip'; p.vel = T.vel; p.disp = 0.035 * (c.blur / 100) * T.vel;
    }
    return p;
  }
  // render passes: motion blur = several copies spread along the blur vector / zoom range, averaged with alpha 1/(i+1)
  function passList(p, N) {
    const blur = (p.zb > 0.004) || Math.abs(p.bx || 0) > 0.002 || Math.abs(p.by || 0) > 0.002 || Math.abs(p.mb || 0) > 0.002; if (!blur) return [{ z: 0, u: 0, a: 1 }];
    const o = []; for (let i = 0; i < N; i++) o.push({ z: i / (N - 1), u: i / (N - 1) - 0.5, a: 1 / (i + 1) }); return o;
  }
  // the foreground "object": a dark moving shape that covers the lens. Organic = wavy living edge, Geometric = a clean slightly angled panel, Full Frame = a straight edge-to-edge wipe.
  function maskDraw(cx, W, H, m, off, alpha) {
    const N = 30, hz = m.horiz, A = hz ? W : H, Bd = hz ? H : W;
    const wob = (v, side) => {
      if (m.shape === 'Full Frame') return 0;
      if (m.shape === 'Geometric') return 0.22 * (v - 0.5);
      const ph = m.seed * 1.7 + side * 2.1 + m.u * 2.4; return 0.075 * (0.55 * Math.sin(v * 6.3 + ph) + 0.3 * Math.sin(v * 13.1 + ph * 1.7) + 0.15 * Math.sin(v * 3.1 + ph * 0.6));
    };
    const pt = (a, v) => (hz ? [W / 2 + (a + off) * A, v * Bd] : [v * Bd, H / 2 + (a + off) * A]);
    const path = g => { cx.beginPath(); for (let i = 0; i <= N; i++) { const v = i / N, q = pt(m.lead - g + wob(v, 0), v); i ? cx.lineTo(q[0], q[1]) : cx.moveTo(q[0], q[1]); } for (let i = N; i >= 0; i--) { const v = i / N, q = pt(m.trail + g + wob(v, 1) * 0.6, v); cx.lineTo(q[0], q[1]); } cx.closePath(); };
    const soft = m.soft * 0.12 * Math.min(W, H) / A, K = soft > 0.002 ? 7 : 1;
    cx.save(); cx.setTransform(1, 0, 0, 1, 0, 0);
    const gr = hz ? cx.createLinearGradient(0, 0, 0, H) : cx.createLinearGradient(0, 0, W, 0);
    gr.addColorStop(0, '#16161a'); gr.addColorStop(0.5, '#08080a'); gr.addColorStop(1, '#101014');
    cx.fillStyle = gr;
    // feathered edge: stacked copies from wide/faint to tight/solid, cumulative opacity ramps linearly to 1
    for (let t = 0; t < K; t++) { cx.globalAlpha = alpha * (K === 1 ? 1 : 1 / (K - t)); path(K === 1 ? 0 : soft * (1 - (t + 0.5) / K) * 2 - soft * 0.0); cx.fill(); }
    cx.restore();
  }
  function cutSrc(W, H, p, srcs) {
    const L = p.L.find(l => l.cut), src = srcs[L.w], m = p.cut && p.cut.m, c = cutSrc._c || (cutSrc._c = document.createElement('canvas')); if (!src || !m) return { draw() {} };
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } const x = c.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, W, H);
    if (L.cut === 2) { x.fillStyle = '#FFFBF2'; x.fillRect(0, 0, W, H); } else { x.save(); x.translate(W / 2, H / 2); src.draw(x); x.restore(); if (L.cut === 3) { x.globalCompositeOperation = 'difference'; x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.globalCompositeOperation = 'saturation'; x.globalAlpha = 0.55; x.fillStyle = '#808080'; x.fillRect(0, 0, W, H); x.globalCompositeOperation = 'source-over'; x.globalAlpha = 0.25; x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.globalAlpha = 1; } }
    const k = Math.max(W / m.width, H / m.height), w = m.width * k, h = m.height * k; x.globalCompositeOperation = 'destination-in'; x.drawImage(m, (W - w) / 2, (H - h) / 2 - (L.oy || 0) * (h - H) / 2, w, h); x.globalCompositeOperation = 'source-over';
    return { exact: true, draw: q => q.drawImage(c, -W / 2, -H / 2) };
  }
  // the boxes that are filled, as [column, row]
  function boxList(v) { const q = v - 100, n = q % 20, rows = Math.floor(q / 20) % 2, o = []; for (let i = 0; i < n; i++) { const r = Math.floor(i / 3), c = i % 3; o.push([!rows && r === 1 ? 2 - c : c, r]); } return o; }
  // paint: srcs = { out: {draw(cx)}, in: {draw(cx)} } ; draw(cx) paints the frame centred on (0,0), cover-fitted to W x H
  function paint(cx, W, H, p, srcs, N, div) {
    // cut-out layers: the subject alone, on a canvas of its own
    if (p.L.some(l => l.cut)) srcs = Object.assign({}, srcs, { cut: cutSrc(W, H, p, srcs) }), p = Object.assign({}, p, { L: p.L.map(l => (l.cut ? Object.assign({}, l, { w: 'cut' }) : l)) });
    const main = cx, needTmp = !!p.mask || p.L.some(l => l.a !== undefined && l.a < 0.999);
    let tmp = null; if (needTmp) { tmp = paint._t || (paint._t = document.createElement('canvas')); if (tmp.width !== W || tmp.height !== H) { tmp.width = W; tmp.height = H; } }
    cx.save(); cx.setTransform(1, 0, 0, 1, 0, 0); cx.globalAlpha = 1; cx.fillStyle = '#000'; cx.fillRect(0, 0, W, H); cx.restore();
    const spread = Math.max(Math.abs(p.bx || 0) * W, Math.abs(p.by || 0) * H, Math.abs(p.mb || 0) * Math.max(W, H), (p.zb || 0) * Math.max(W, H) * 0.35), nmax = N || 12;
    const ps = passList(p, Math.max(6, Math.min(nmax, Math.ceil(spread / (div || 3.5)))));
    for (let i = 0; i < ps.length; i++) {
      const pa = needTmp ? 1 : ps[i].a;
      if (needTmp) { cx = tmp.getContext('2d', { alpha: false }); cx.save(); cx.setTransform(1, 0, 0, 1, 0, 0); cx.globalAlpha = 1; cx.fillStyle = '#000'; cx.fillRect(0, 0, W, H); cx.restore(); }
      for (let li = 0; li < p.L.length; li++) {
        const L = p.L[li], src = srcs[L.w] || srcs.out || srcs.in; if (!src) continue;
        const k = L.k * (1 + (p.zb || 0) * ps[i].z), ox = (L.tx + (p.bx || 0) * ps[i].u) * W, oy = (L.ty + (p.by || 0) * ps[i].u) * H;
        const tile = (dx, dy, mx, my) => { cx.save(); cx.globalAlpha = pa * (L.a === undefined ? 1 : L.a); cx.translate(W / 2 + ox + dx, H / 2 + oy + dy); cx.scale(k * mx, k * my); if (L.box) { cx.beginPath(); if (L.box >= 200) cx.rect(-W * 0.3, -H * 0.25, W * 0.6, H * 0.5); else boxList(L.box).forEach(q => { const x0 = Math.round(W * q[0] / 3), y0 = Math.round(H * q[1] / 3); cx.rect(x0 - W / 2, y0 - H / 2, Math.round(W * (q[0] + 1) / 3) - x0, Math.round(H * (q[1] + 1) / 3) - y0); }); cx.clip(); } if (!src.exact) { cx.beginPath(); cx.rect(-W / 2, -H / 2, W, H); cx.clip(); } src.draw(cx); if (L.box === 201) { cx.fillStyle = '#F2ECE3'; cx.fillRect(-W / 2, -H / 2, W, H); } cx.restore(); };
        tile(0, 0, 1, 1);
        if (p.mir) { // mirrored neighbours fill the area uncovered by the shift (no black edges)
          const sx = ox >= 0 ? -1 : 1, sy = oy >= 0 ? -1 : 1;
          if (Math.abs(ox) > 0.5) { cx.save(); cx.globalAlpha = pa; cx.translate(W / 2 + ox + sx * W * k, H / 2 + oy); cx.scale(-k, k); if (!src.exact) { cx.beginPath(); cx.rect(-W / 2, -H / 2, W, H); cx.clip(); } src.draw(cx); cx.restore(); }
          if (Math.abs(oy) > 0.5) { cx.save(); cx.globalAlpha = pa; cx.translate(W / 2 + ox, H / 2 + oy + sy * H * k); cx.scale(k, -k); if (!src.exact) { cx.beginPath(); cx.rect(-W / 2, -H / 2, W, H); cx.clip(); } src.draw(cx); cx.restore(); }
        }
      }
      if (p.mask) maskDraw(cx, W, H, p.mask, (p.mb || 0) * ps[i].u, 1);
      if (needTmp) { main.save(); main.setTransform(1, 0, 0, 1, 0, 0); main.globalAlpha = ps[i].a; main.drawImage(tmp, 0, 0); main.restore(); }
    }
    cx = main;
    { const B = p.L.find(l => l.box >= 140 && l.box < 200), w = Math.max(1, Math.min(W, H) / 360); if (B) { cx.save(); cx.setTransform(1, 0, 0, 1, 0, 0); cx.globalAlpha = 1; cx.fillStyle = '#000'; [1, 2].forEach(i => { cx.fillRect(W * i / 3 - w / 2, 0, w, H); cx.fillRect(0, H * i / 3 - w / 2, W, w); }); cx.restore(); } }
    if (p.neg || p.bw || p.contrast || p.flash || p.expo) grade(cx, W, H, p);
  }
  // photographic-negative treatment, built from blend modes so it behaves the same in every browser
  function grade(cx, W, H, p) {
    const fill = (op, col, a) => { cx.save(); cx.setTransform(1, 0, 0, 1, 0, 0); cx.globalCompositeOperation = op; cx.globalAlpha = clamp(a, 0, 1); cx.fillStyle = col; cx.fillRect(0, 0, W, H); cx.restore(); };
    if (p.neg > 0.003) fill('difference', '#fff', p.neg); else if (p.neg < -0.003) { fill('difference', '#fff', -p.neg); fill('saturation', '#808080', -p.neg * 0.6); }
    if (p.bw > 0.003) fill('saturation', '#808080', p.bw);
    if (p.contrast > 0.003) { const n = 1 + Math.round(p.contrast * 2); for (let i = 0; i < n; i++) { cx.save(); cx.setTransform(1, 0, 0, 1, 0, 0); cx.globalCompositeOperation = 'overlay'; cx.globalAlpha = clamp(0.5 + p.contrast, 0, 1); cx.drawImage(cx.canvas, 0, 0); cx.restore(); } }
    if (p.expo > 0.003) fill('screen', '#fff', p.ty === 'white' || p.ty === 'rev' ? p.expo * 0.25 : p.expo); else if (p.expo < -0.003) fill('multiply', '#000', -p.expo * 0.8);
    if (p.flash > 0.003) fill('screen', '#fff', p.flash);
  }
  // segs: [{start,len}], trans: [type per segment], t: seconds -> params at that moment
  function at(segs, trans, t, fps) {
    let cur = 0; for (let i = 0; i < segs.length; i++) if (t >= segs[i].start - 1e-6) cur = i;
    const nx = cur + 1;
    // window scale: never let a transition eat more than ~45% of either neighbouring shot
    const fit = (i, sp) => { if (!sp) return 1; if (trans[i] === 'rev') return revFit(segs, trans, i, sp); const lo = segs[i - 1] ? segs[i - 1].len : 9, li = segs[i] ? segs[i].len : 9; return Math.min(1, 0.45 * lo / Math.max(1e-6, sp.pre), 0.45 * li / Math.max(1e-6, sp.post)); };
    if (nx < segs.length) { const s0 = spec(trans[nx]); if (s0) { const f = fit(nx, s0), sp = spec(trans[nx], f); if (t >= segs[nx].start - sp.pre) return params(trans[nx], t - segs[nx].start, f, nx, fps); } }
    if (cur > 0) { const s0 = spec(trans[cur]); if (s0) { const f = fit(cur, s0), sp = spec(trans[cur], f); if (t - segs[cur].start < sp.post) return params(trans[cur], t - segs[cur].start, f, cur, fps); } }
    return ZERO();
  }
  // Reverse may use most of the old shot; if that shot itself comes in with a transition, a little less
  function revFit(segs, trans, i, sp) { const b = trans[i - 1], calm = i < 2 || !b || b === 'cut' || b === 'none' || b === 'white' || b === 'rev'; return Math.min(1, (calm ? 0.9 : 0.55) * (segs[i - 1] ? segs[i - 1].len : 9) / Math.max(1e-6, sp.pre)); }
  // time window [t0,t1] of the transition into shot ci
  function win(segs, trans, ci) {
    if (!(ci > 0 && ci < segs.length)) return null;
    const s0 = spec(trans[ci]); if (!s0) return null;
    const lo = segs[ci - 1].len, li = segs[ci].len;
    const f = trans[ci] === 'rev' ? revFit(segs, trans, ci, s0) : Math.min(1, 0.45 * lo / Math.max(1e-6, s0.pre), 0.45 * li / Math.max(1e-6, s0.post));
    const sp = spec(trans[ci], f); return { t0: segs[ci].start - sp.pre, t1: segs[ci].start + sp.post };
  }
  // CSS fallbacks (only used when a transition does not need the compositor canvas)
  function filter(p, H) { return 'none'; }
  function css(p, H) { return 'filter: none; transform: none;'; }
  return { at, win, srcShift, revAt, revSpan, revWin, speedCurve, params, filter, css, paint, passList, spec, setCfg, cfg, cfgs, RAMP_DEF, DEF, SPEC: {} };
})();
