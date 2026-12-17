// Cutline transitions: one definition shared by the live preview and the export renderer.
// Every effect straddles the cut: it ramps in on the outgoing shot (pre), peaks exactly on the cut, and settles on the incoming shot (post).
window.CutlineFX = (function () {
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const inCubic = x => x * x * x;
  const outExpo = x => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x));
  const inOutCubic = x => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const outCubic = x => 1 - Math.pow(1 - x, 3);
  const inExpo = x => (x <= 0 ? 0 : Math.pow(2, 10 * x - 10));
  // pre/post: seconds before and after the cut
  const SPEC = {
    punch: { pre: 0.10, post: 0.24 },
    whip: { pre: 0.14, post: 0.22 },
    flash: { pre: 0.04, post: 0.16 },
    ramp: { pre: 0.20, post: 0.30 },
    glitch: { pre: 0.05, post: 0.12 },
    leak: { pre: 0.22, post: 0.40 }
  };
  // Cinematic Zoom Flow (the "ramp" transition). One shared config for preview and export.
  const RAMP_DEF = { dur: 0.5, zoom: 'Medium', blur: 70, speed: 'Dynamic', dir: 'Forward' };
  const cfg = Object.assign({}, RAMP_DEF);
  const ZOOM = { Subtle: 0.18, Medium: 0.38, Strong: 0.65 };
  // camera travel curves: slow -> fast -> slow. slope = steepest slope, used to normalise motion blur
  const SPEED = {
    Smooth: { f: x => 0.5 - Math.cos(Math.PI * x) / 2, slope: Math.PI / 2 },
    Dynamic: { f: inOutCubic, slope: 3 },
    Aggressive: { f: x => (x < 0.5 ? 16 * Math.pow(x, 5) : 1 - Math.pow(-2 * x + 2, 5) / 2), slope: 5 }
  };
  function setCfg(c) { if (!c) return; Object.keys(RAMP_DEF).forEach(k => { if (c[k] !== undefined) cfg[k] = c[k]; }); cfg.dur = clamp(Number(cfg.dur) || RAMP_DEF.dur, 0.3, 1.2); cfg.blur = clamp(Number(cfg.blur), 0, 100); if (!(cfg.zoom in ZOOM)) cfg.zoom = 'Medium'; if (!(cfg.speed in SPEED)) cfg.speed = 'Dynamic'; if (cfg.dir !== 'Reverse') cfg.dir = 'Forward'; }
  // seconds before / after the cut; f scales the window down when a neighbouring shot is short
  function spec(type, f) {
    if (type === 'ramp') { const D = cfg.dur * (f === undefined ? 1 : f), r = cfg.dir === 'Reverse' ? 0.36 : 0.5; return { pre: D * r, post: D * (1 - r) }; }
    return SPEC[type];
  }
  function ramp(rel, sp, p) {
    const u = clamp((rel + sp.pre) / (sp.pre + sp.post), 0, 1), uc = sp.pre / (sp.pre + sp.post), Z = ZOOM[cfg.zoom], sc = SPEED[cfg.speed];
    const P = sc.f, pc = P(uc), e = 0.01;
    const vel = clamp((P(clamp(u + e, 0, 1)) - P(clamp(u - e, 0, 1))) / (2 * e) / sc.slope, 0, 1.2);
    let s;
    if (u <= uc) s = pc > 0 ? P(u) / pc : 1; else s = 1 - (P(u) - pc) / Math.max(1e-6, 1 - pc);
    p.k = 1 + Z * clamp(s, 0, 1); p.zc = 1;
    p.zb = (cfg.blur / 100) * Z * 0.9 * vel;
    p.br = 1 + 0.03 * vel;
  }
  // render passes for radial (zoom) motion blur: each pass is drawn with scale k and alpha a so they average out evenly
  function passes(p, N) {
    const out = []; if (!(p.zb > 0.004)) return [{ k: p.k, a: 1 }];
    for (let i = 0; i < N; i++) out.push({ k: p.k * (1 + p.zb * (i / (N - 1))), a: 1 / (i + 1) });
    return out;
  }
  const ZERO = () => ({ k: 1, tx: 0, blur: 0, br: 1, sep: 0, inv: 0, hue: 0, sat: 1, zb: 0 });
  // rel: seconds relative to the cut (negative = outgoing shot, positive = incoming shot)
  function params(type, rel, f) {
    const p = ZERO(), sp = spec(type, f); if (!sp) return p;
    const a = rel < 0 ? inCubic(clamp(1 + rel / sp.pre, 0, 1)) : 1 - outExpo(clamp(rel / sp.post, 0, 1)); // 0..1..0, peak at the cut
    if (type === 'punch') { p.k = 1 + 0.2 * a; p.blur = 0.008 * a; p.br = 1 + 0.08 * a; }
    else if (type === 'whip') { p.tx = rel < 0 ? -0.20 * a : 0.20 * a; p.k = 1 + 0.14 * a; p.blur = 0.018 * a; }
    else if (type === 'flash') { p.inv = a; p.br = 1 + 0.25 * a; p.k = 1 + 0.03 * a; }
    else if (type === 'ramp') ramp(rel, sp, p);
    else if (type === 'glitch') { p.hue = 140 * a; p.sat = 1 + 2 * a; p.tx = (rel < 0 ? -1 : 1) * 0.012 * a; }
    else if (type === 'leak') { const b = rel < 0 ? inOutCubic(clamp(1 + rel / sp.pre, 0, 1)) : 1 - outCubic(clamp(rel / sp.post, 0, 1)); p.br = 1 + 0.9 * b; p.sep = 0.7 * b; p.k = 1 + 0.03 * b; }
    return p;
  }
  // segs: [{start,len}], trans: [type per segment], t: seconds -> params at that moment
  function at(segs, trans, t) {
    let cur = 0; for (let i = 0; i < segs.length; i++) if (t >= segs[i].start - 1e-6) cur = i;
    const nx = cur + 1;
    // window scale: never let a transition eat more than ~45% of either neighbouring shot
    const fit = (i, sp) => { if (!sp) return 1; const lo = segs[i - 1] ? segs[i - 1].len : 9, li = segs[i] ? segs[i].len : 9; return Math.min(1, 0.45 * lo / Math.max(1e-6, sp.pre), 0.45 * li / Math.max(1e-6, sp.post)); };
    if (nx < segs.length) { const s0 = spec(trans[nx]); if (s0) { const f = fit(nx, s0), sp = spec(trans[nx], f); if (t >= segs[nx].start - sp.pre) return params(trans[nx], t - segs[nx].start, f); } }
    if (cur > 0) { const s0 = spec(trans[cur]); if (s0) { const f = fit(cur, s0), sp = spec(trans[cur], f); if (t - segs[cur].start < sp.post) return params(trans[cur], t - segs[cur].start, f); } }
    return ZERO();
  }
  // CSS filter string; H = frame height in pixels (blur is stored as a fraction of height so preview and export match)
  function filter(p, H) {
    const f = [];
    if (p.blur > 0.0005) f.push('blur(' + (p.blur * H).toFixed(2) + 'px)');
    if (!p.zc && Math.abs(p.br - 1) > 0.002) f.push('brightness(' + p.br.toFixed(3) + ')');
    if (p.sep > 0.002) f.push('sepia(' + p.sep.toFixed(3) + ')');
    if (p.inv > 0.002) f.push('invert(' + p.inv.toFixed(3) + ')');
    if (Math.abs(p.hue) > 0.5) f.push('hue-rotate(' + p.hue.toFixed(1) + 'deg)');
    if (Math.abs(p.sat - 1) > 0.002) f.push('saturate(' + p.sat.toFixed(3) + ')');
    return f.length ? f.join(' ') : 'none';
  }
  function css(p, H) {
    const f = filter(p, H);
    return 'filter: ' + f + '; transform: translateX(' + (p.tx * 100).toFixed(2) + '%) scale(' + (p.zc ? 1 : p.k).toFixed(4) + '); will-change: transform, filter;';
  }
  return { at, params, filter, css, SPEC, spec, passes, setCfg, cfg, RAMP_DEF };
})();
