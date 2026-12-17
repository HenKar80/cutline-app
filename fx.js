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
  const ZERO = () => ({ k: 1, tx: 0, blur: 0, br: 1, sep: 0, inv: 0, hue: 0, sat: 1 });
  // rel: seconds relative to the cut (negative = outgoing shot, positive = incoming shot)
  function params(type, rel) {
    const p = ZERO(), sp = SPEC[type]; if (!sp) return p;
    const a = rel < 0 ? inCubic(clamp(1 + rel / sp.pre, 0, 1)) : 1 - outExpo(clamp(rel / sp.post, 0, 1)); // 0..1..0, peak at the cut
    if (type === 'punch') { p.k = 1 + 0.2 * a; p.blur = 0.008 * a; p.br = 1 + 0.08 * a; }
    else if (type === 'whip') { p.tx = rel < 0 ? -0.20 * a : 0.20 * a; p.k = 1 + 0.14 * a; p.blur = 0.018 * a; }
    else if (type === 'flash') { p.inv = a; p.br = 1 + 0.25 * a; p.k = 1 + 0.03 * a; }
    else if (type === 'ramp') { const b = rel < 0 ? inOutCubic(clamp(1 + rel / sp.pre, 0, 1)) : 1 - outCubic(clamp(rel / sp.post, 0, 1)); p.k = 1 + 0.12 * b; p.blur = 0.004 * b; }
    else if (type === 'glitch') { p.hue = 140 * a; p.sat = 1 + 2 * a; p.tx = (rel < 0 ? -1 : 1) * 0.012 * a; }
    else if (type === 'leak') { const b = rel < 0 ? inOutCubic(clamp(1 + rel / sp.pre, 0, 1)) : 1 - outCubic(clamp(rel / sp.post, 0, 1)); p.br = 1 + 0.9 * b; p.sep = 0.7 * b; p.k = 1 + 0.03 * b; }
    return p;
  }
  // segs: [{start,len}], trans: [type per segment], t: seconds -> params at that moment
  function at(segs, trans, t) {
    let cur = 0; for (let i = 0; i < segs.length; i++) if (t >= segs[i].start - 1e-6) cur = i;
    const nx = cur + 1;
    if (nx < segs.length) { const sp = SPEC[trans[nx]]; if (sp && t >= segs[nx].start - sp.pre) return params(trans[nx], t - segs[nx].start); }
    if (cur > 0) { const sp = SPEC[trans[cur]]; if (sp && t - segs[cur].start < sp.post) return params(trans[cur], t - segs[cur].start); }
    return ZERO();
  }
  // CSS filter string; H = frame height in pixels (blur is stored as a fraction of height so preview and export match)
  function filter(p, H) {
    const f = [];
    if (p.blur > 0.0005) f.push('blur(' + (p.blur * H).toFixed(2) + 'px)');
    if (Math.abs(p.br - 1) > 0.002) f.push('brightness(' + p.br.toFixed(3) + ')');
    if (p.sep > 0.002) f.push('sepia(' + p.sep.toFixed(3) + ')');
    if (p.inv > 0.002) f.push('invert(' + p.inv.toFixed(3) + ')');
    if (Math.abs(p.hue) > 0.5) f.push('hue-rotate(' + p.hue.toFixed(1) + 'deg)');
    if (Math.abs(p.sat - 1) > 0.002) f.push('saturate(' + p.sat.toFixed(3) + ')');
    return f.length ? f.join(' ') : 'none';
  }
  function css(p, H) {
    const f = filter(p, H);
    return 'filter: ' + f + '; transform: translateX(' + (p.tx * 100).toFixed(2) + '%) scale(' + p.k.toFixed(4) + '); will-change: transform, filter;';
  }
  return { at, params, filter, css, SPEC };
})();
