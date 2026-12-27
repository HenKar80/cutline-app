// Cutline music analysis: tempo, beat grid, bar phase, energy and waveform peaks.
// Pure JS so it runs in the browser and in Node tests. Method: log-magnitude spectral flux onset envelope,
// autocorrelation tempo estimate with a perceptual prior, comb-filter phase, then a regression on detected onsets
// to refine tempo/phase (what beat-sync tools do under the hood).
(function (root) {
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < len / 2; k++) {
          const a = i + k, b = a + len / 2;
          const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
          re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
          const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
        }
      }
    }
  }

  function downmix(chs, sr) {
    const f = Math.max(1, Math.round(sr / 11025)), sr2 = sr / f, n = Math.floor(chs[0].length / f);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let a = 0;
      for (let c = 0; c < chs.length; c++) { const d = chs[c]; for (let k = 0; k < f; k++) a += d[i * f + k]; }
      out[i] = a / (f * chs.length);
    }
    return { x: out, sr: sr2 };
  }

  function onsetEnv(x, sr) {
    const N = 1024, H = 256, bins = Math.floor(5000 / (sr / N));
    const win = new Float32Array(N); for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
    const frames = Math.max(0, Math.floor((x.length - N) / H));
    const env = new Float32Array(frames), prev = new Float32Array(bins), low = new Float32Array(frames), clap = new Float32Array(frames), bLo = Math.round(1000 / (sr / N)), bHi = Math.round(4500 / (sr / N));
    const re = new Float32Array(N), im = new Float32Array(N);
    for (let f = 0; f < frames; f++) {
      for (let i = 0; i < N; i++) { re[i] = x[f * H + i] * win[i]; im[i] = 0; }
      fft(re, im);
      let flux = 0, lf = 0, cf = 0;
      for (let b = 1; b < bins; b++) {
        const m = Math.log(1 + 40 * Math.sqrt(re[b] * re[b] + im[b] * im[b]) / N * 8);
        const d = m - prev[b]; prev[b] = m;
        if (d > 0) { flux += d; if (b < 14) lf += d; if (b >= bLo && b < bHi) cf += d; }
      }
      env[f] = flux; low[f] = lf; clap[f] = cf;
    }
    return { env, low, clap, fps: sr / H };
  }

  function detrend(env, fps) {
    const w = Math.round(fps), n = env.length, out = new Float32Array(n);
    let acc = 0;
    const pre = new Float64Array(n + 1); for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + env[i];
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - w), b = Math.min(n, i + w + 1), m = (pre[b] - pre[a]) / (b - a);
      out[i] = Math.max(0, env[i] - m * 1.0);
    }
    let mx = 0; for (let i = 0; i < n; i++) if (out[i] > mx) mx = out[i];
    if (mx > 0) for (let i = 0; i < n; i++) out[i] /= mx;
    return out;
  }

  function at(a, p) { const i = Math.floor(p); if (i < 0 || i >= a.length - 1) return 0; const f = p - i; return a[i] * (1 - f) + a[i + 1] * f; }

  function tempo(env, fps) {
    const minB = 60, maxB = 200, n = env.length;
    const lagMin = Math.floor(fps * 60 / maxB), lagMax = Math.ceil(fps * 60 / minB);
    let best = -1, bs = -1; const scores = [];
    for (let lag = lagMin; lag <= lagMax; lag++) {
      let s = 0, c = 0;
      for (let i = 0; i + lag < n; i++) { s += env[i] * env[i + lag]; c++; }
      s /= Math.max(1, c);
      // also reward the double-lag (bar-level) agreement
      let s2 = 0, c2 = 0; for (let i = 0; i + 2 * lag < n; i++) { s2 += env[i] * env[i + 2 * lag]; c2++; }
      s += 0.5 * (s2 / Math.max(1, c2));
      const bpm = 60 * fps / lag, prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 120) / 0.9, 2));
      scores.push([lag, s * prior]);
      if (s * prior > bs) { bs = s * prior; best = lag; }
    }
    // parabolic refine
    const idx = best - lagMin; let lag = best;
    if (idx > 0 && idx < scores.length - 1) {
      const a = scores[idx - 1][1], b = scores[idx][1], c = scores[idx + 1][1], d = a - 2 * b + c;
      if (d !== 0) lag = best + 0.5 * (a - c) / d;
    }
    // octave check: if the winner is slow, a double-time reading usually matches how people tap along
    const sc = l => { let q = 0, c = 0; for (let i = 0; i + l < n; i++) { q += env[i] * env[i + l]; c++; } return q / Math.max(1, c); };
    if (60 * fps / lag < 88) { const h = Math.round(lag / 2); if (h >= lagMin && sc(h) >= 0.3 * sc(Math.round(lag))) lag = lag / 2; }
    return lag; // in env frames
  }

  function phase(env, period) {
    let bestP = 0, bs = -1; const steps = Math.max(8, Math.round(period));
    for (let k = 0; k < steps; k++) {
      const ph = k * period / steps; let s = 0;
      for (let p = ph; p < env.length - 1; p += period) s += at(env, p);
      if (s > bs) { bs = s; bestP = ph; }
    }
    return bestP;
  }

  function refine(env, period, ph) {
    for (let it = 0; it < 2; it++) {
      const xs = [], ys = [], ws = [];
      const rad = Math.max(2, Math.round(period * 0.2));
      for (let k = 0; ph + k * period < env.length - rad - 1; k++) {
        const c = ph + k * period; let bi = -1, bv = 0.12;
        for (let d = -rad; d <= rad; d++) { const i = Math.round(c) + d; if (i >= 0 && i < env.length && env[i] > bv) { bv = env[i]; bi = i; } }
        if (bi >= 0) { xs.push(k); ys.push(bi); ws.push(bv); }
      }
      if (xs.length < 6) break;
      let sw = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
      for (let i = 0; i < xs.length; i++) { const w = ws[i]; sw += w; sx += w * xs[i]; sy += w * ys[i]; sxx += w * xs[i] * xs[i]; sxy += w * xs[i] * ys[i]; }
      const den = sw * sxx - sx * sx; if (Math.abs(den) < 1e-9) break;
      const slope = (sw * sxy - sx * sy) / den, icpt = (sy - slope * sx) / sw;
      if (Math.abs(slope - period) / period > 0.04) break;
      period = slope; ph = icpt;
    }
    return { period, ph };
  }

  function analyzeSamples(chs, sr, opts) {
    opts = opts || {};
    const seconds = chs[0].length / sr;
    const dm = downmix(chs, sr), x = dm.x;
    const o = onsetEnv(x, dm.sr), env = detrend(o.env, o.fps), low = detrend(o.low, o.fps), clapE = detrend(o.clap, o.fps);
    const lagF = tempo(env, o.fps);
    let ph = phase(env, lagF); let r = refine(env, lagF, ph);
    let period = r.period / o.fps; let first = r.ph / o.fps + 512 / dm.sr; // + half an analysis window
    while (first >= period) first -= period;
    // global-coherence refinement: the local tempo estimate can be off by a fraction of a percent, which drifts
    // by a whole beat over a song. Search a fine grid around the estimate (and its 2x/3x/4x subdivisions) for the
    // period whose comb lines up with onsets over the WHOLE track, then rebuild the grid from that.
    {
      const nF = env.length, tOf = i => i / o.fps + 512 / dm.sr; let bestT = 0, bestC = 0, bestPh = 0, bestN = 1; const cands = [];
      for (let nn = 1; nn <= 4; nn++) {
        const T0 = period / nn; if (T0 < 0.06) break;
        const stepRel = Math.min(4e-4, 0.2 * T0 / Math.max(5, seconds)), span = 0.02; let bc = 0, bT = T0, bph = 0;
        for (let r = -span; r <= span; r += stepRel) {
          const T = T0 * (1 + r), w = 2 * Math.PI / T; let zr = 0, zi = 0;
          for (let i = 0; i < nF; i++) { const v = env[i]; if (v > 0.02) { const p = w * tOf(i); zr += v * Math.cos(p); zi += v * Math.sin(p); } }
          const c = Math.hypot(zr, zi); if (c > bc) { bc = c; bT = T; bph = Math.atan2(zi, zr); }
        }
        cands.push({ nn, T: bT, c: bc, ph: bph });
      }
      // prefer the coarsest subdivision that is nearly as coherent as the best (avoids locking onto 16ths when beats are clear)
      const cmax = Math.max.apply(null, cands.map(q => q.c)); const pickC = cands.filter(q => q.c >= 0.8 * cmax).sort((p, q) => p.nn - q.nn)[0];
      if (pickC && Math.abs(pickC.T * pickC.nn - period) / period < 0.025) {
        // tatum grid: positions where phase = 0  ->  t = -ph/(2pi)*T + k*T
        const T = pickC.T, t0 = ((-pickC.ph / (2 * Math.PI)) * T % T + T) % T;
        period = T * pickC.nn;
        // beat phase = the tatum slot (of nn) closest to the old estimate
        let bestFirst = t0, bd = 1e9; for (let k = 0; k < pickC.nn; k++) { const f0 = (t0 + k * T) % period; let d = Math.abs(f0 - first); d = Math.min(d, period - d); if (d < bd) { bd = d; bestFirst = f0; } }
        first = bestFirst;
      }
    }
    // drum hits per band: bass/kick (low) and clap/snare (1-4.5 kHz). Each band is peak-picked on its own and
    // normalised to its own loud hits, so a clap counts as much as a kick; hits in both bands at once get a bonus.
    const pick = (E, thr) => {
      let mu = 0, sd = 0, n = E.length; for (let i = 0; i < n; i++) mu += E[i]; mu /= Math.max(1, n);
      for (let i = 0; i < n; i++) { const d = E[i] - mu; sd += d * d; } sd = Math.sqrt(sd / Math.max(1, n));
      const th = mu + thr * sd, gap = Math.round(0.1 * o.fps), out = []; let last = -1e9;
      for (let i = 2; i < n - 2; i++) { const v = E[i]; if (v > th && v >= E[i - 1] && v >= E[i + 1] && v >= E[i - 2] && v >= E[i + 2]) { if (i - last >= gap) { out.push([i / o.fps + 512 / dm.sr, v]); last = i; } else if (v > out[out.length - 1][1]) { out[out.length - 1] = [i / o.fps + 512 / dm.sr, v]; last = i; } } }
      const vs = out.map(a => a[1]).sort((a, b) => a - b), ref = vs.length ? vs[Math.floor(vs.length * 0.92)] || vs[vs.length - 1] : 1;
      return out.map(a => [a[0], Math.min(1.2, a[1] / ref)]);
    };
    const hl = pick(low, 1.0), hc = pick(clapE, 1.0);
    const hits = [];
    hl.forEach(a => hits.push({ t: a[0], l: a[1], c: 0 })); hc.forEach(a => hits.push({ t: a[0], l: 0, c: a[1] }));
    hits.sort((a, b) => a.t - b.t);
    const merged = [];
    hits.forEach(h => { const p = merged[merged.length - 1]; if (p && h.t - p.t < 0.07) { if (h.l > p.l) { p.l = h.l; } if (h.c > p.c) { p.c = h.c; } if (Math.max(h.l, h.c) > Math.max(p.l, p.c) && false) p.t = h.t; } else merged.push(h); });
    const kicks = [], kv = [], kind = [], lowOnly = [];
    merged.forEach(h => { kicks.push(h.t); kv.push(Math.max(h.l, h.c) + 0.3 * Math.min(h.l, h.c)); kind.push(h.l >= h.c ? 0 : 1); if (h.l > 0) lowOnly.push(h.t); });
    // align the beat grid to the real kick hits (median offset), so cuts on the grid land on the drum
    if (lowOnly.length >= 8) {
      const offs = lowOnly.map(k => { let d = ((k - first) % period + period) % period; if (d > period / 2) d -= period; return d; }).sort((a, b) => a - b);
      const med = offs[Math.floor(offs.length / 2)];
      if (Math.abs(med) < Math.min(0.09, period * 0.25)) { first += med; while (first >= period) first -= period; while (first < 0) first += period; }
    }
    // downbeat: which of 4 beats carries the most low-end onset
    const sums = [0, 0, 0, 0];
    for (let k = 0; first + k * period < seconds - 0.2; k++) { const p = (first + k * period) * o.fps; sums[k % 4] += Math.max(at(low, p), 0.5 * at(env, p)); }
    let bar = 0; for (let i = 1; i < 4; i++) if (sums[i] > sums[bar]) bar = i;
    // energy per 0.5 s (RMS) and waveform peaks per 0.05 s from the full-rate first channel mix
    const eh = 0.5, en = Math.ceil(seconds / eh), energy = new Float32Array(en);
    for (let i = 0; i < en; i++) {
      const a = Math.floor(i * eh * dm.sr), b = Math.min(x.length, Math.floor((i + 1) * eh * dm.sr)); let s = 0;
      for (let j = a; j < b; j++) s += x[j] * x[j];
      energy[i] = Math.sqrt(s / Math.max(1, b - a));
    }
    const sorted = Array.from(energy).sort((a, b) => a - b), p95 = sorted[Math.floor(sorted.length * 0.95)] || 1;
    for (let i = 0; i < en; i++) energy[i] = Math.min(1, energy[i] / (p95 || 1));
    const ph2 = 0.05, pn = Math.ceil(seconds / ph2), peaks = new Float32Array(pn);
    for (let i = 0; i < pn; i++) {
      const a = Math.floor(i * ph2 * dm.sr), b = Math.min(x.length, Math.floor((i + 1) * ph2 * dm.sr)); let m = 0;
      for (let j = a; j < b; j++) { const v = Math.abs(x[j]); if (v > m) m = v; }
      peaks[i] = m;
    }
    let pm = 0; for (let i = 0; i < pn; i++) if (peaks[i] > pm) pm = peaks[i];
    if (pm > 0) for (let i = 0; i < pn; i++) peaks[i] /= pm;
    let kmax = 0; kv.forEach(v => { if (v > kmax) kmax = v; });
    for (let i = 0; i < kv.length; i++) kv[i] = kv[i];
    const kstr = Float32Array.from(kv.map(v => kmax ? v / kmax : 0)), ks = Array.from(kstr).sort((a, b) => a - b), kbig = ks.length ? Math.max(0.6, ks[Math.floor(ks.length * 0.6)]) : 1;
    return { bpm: 60 / period, period, first, bar, kicks: Float32Array.from(kicks), kstr, kbig, kind: Uint8Array.from(kind), seconds, energy, energyHop: eh, peaks, peaksHop: ph2 };
  }

  function analyze(buf) {
    const chs = []; for (let c = 0; c < buf.numberOfChannels; c++) chs.push(buf.getChannelData(c));
    return analyzeSamples(chs, buf.sampleRate);
  }
  // The same analysis beside the page, so the screen never stands still while a song is read. Any trouble: it runs here, as before.
  let code = null;
  async function analyzeAside(buf) {
    let w = null, url = '';
    try {
      if (!code) code = fetch('music.js').then(r => { if (!r.ok && r.status) throw new Error('no code'); return r.text(); });
      const src = await code; if (src.indexOf('CutlineMusic') < 0) throw new Error('no code');
      url = URL.createObjectURL(new Blob([src + '\nonmessage = e => postMessage(CutlineMusic.analyzeSamples([e.data.x], e.data.sr));'], { type: 'text/javascript' }));
      w = new Worker(url);
      const chs = []; for (let c = 0; c < buf.numberOfChannels; c++) chs.push(buf.getChannelData(c));
      const dm = downmix(chs, buf.sampleRate);
      return await new Promise((res, rej) => { const to = setTimeout(() => rej(new Error('late')), 15000); w.onmessage = e => { clearTimeout(to); res(e.data); }; w.onerror = e => { clearTimeout(to); rej(new Error('worker')); }; w.postMessage({ x: dm.x, sr: dm.sr }, [dm.x.buffer]); });
    } catch (e) { code = null; return analyze(buf); }
    finally { if (w) w.terminate(); if (url) URL.revokeObjectURL(url); }
  }

  function energyAt(m, t) { if (!m) return 0.5; const i = Math.max(0, Math.min(m.energy.length - 1, Math.floor(t / m.energyHop))); return m.energy[i]; }

  // pick the start (a downbeat) of the most energetic window of `len` seconds
  function bestStart(m, len) {
    const bars = m.period * 4;
    if (m.seconds <= len + bars) return m.first + (m.bar % 4) * m.period - Math.floor((m.first + (m.bar % 4) * m.period) / bars) * bars; // song shorter than film: start at its first downbeat
    let best = 0, bs = -1;
    const first = m.first + m.bar * m.period;
    for (let t = first - Math.floor(first / bars) * bars; t + len <= m.seconds - 0.2; t += bars) {
      let s = 0, c = 0; for (let u = t; u < t + len; u += 0.5) { s += energyAt(m, u); c++; }
      s = s / c - t * 0.0006; // slight preference for earlier sections
      if (s > bs) { bs = s; best = t; }
    }
    return best;
  }

  const api = { analyzeSamples, analyze, analyzeAside, energyAt, bestStart };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CutlineMusic = api;
})(typeof window !== 'undefined' ? window : globalThis);
