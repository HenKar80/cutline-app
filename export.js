// Cutline offline renderer: fixed 30 fps timeline, exact seeks, WebCodecs H.264 + MP4 mux.
window.CutlineExport = (function () {
  const FPS = 30;
  function effect(tr, into) {
    const hit = into < (tr === 'flash' ? 0.09 : 0.2) ? tr : '';
    let k = 1, f = 'none';
    if (hit === 'flash') f = 'invert(1) contrast(1.2)';
    else if (hit === 'punch') k = 1.22;
    else if (hit === 'whip') { f = 'blur(10px)'; k = 1.1; }
    else if (hit === 'glitch') f = 'hue-rotate(140deg) saturate(3)';
    else if (hit === 'leak') f = 'brightness(1.7) sepia(0.6)';
    else if (hit === 'ramp') { f = 'blur(2px)'; k = 1.08; }
    return { k, f };
  }
  function loadVideo(src) {
    return new Promise((res, rej) => {
      const v = document.createElement('video');
      v.muted = true; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous';
      let done = false; const ok = () => { if (!done) { done = true; res(v); } };
      v.addEventListener('loadeddata', ok, { once: true });
      v.addEventListener('error', () => { if (!done) { done = true; rej(new Error('clip failed to load')); } }, { once: true });
      setTimeout(ok, 10000);
      v.src = src;
    });
  }
  function seek(v, t) {
    return new Promise(res => {
      let fin = false; const done = () => { if (fin) return; fin = true; v.removeEventListener('seeked', done); res(); };
      if (Math.abs(v.currentTime - t) < 0.0005 && v.readyState >= 2) return res();
      v.addEventListener('seeked', done);
      try { v.currentTime = t; } catch (e) { done(); }
      setTimeout(done, 3500);
    });
  }
  const nap = ms => new Promise(r => setTimeout(r, ms));
  // never wait forever: a step that does not answer in time becomes an error the caller can recover from
  const within = (p, ms, label) => new Promise((res, rej) => { const t = setTimeout(() => rej(new Error(label + ' timed out')), ms); Promise.resolve(p).then(v => { clearTimeout(t); res(v); }, e => { clearTimeout(t); rej(e); }); });
  const raf = () => new Promise(r => requestAnimationFrame(() => r()));

  // ---------- demux + WebCodecs decode (fast, frame accurate, works on 4K HEVC/H.264) ----------
  // reads byte ranges of a cutline:// clip without pulling the whole 4K file into memory
  async function rangeBlob(url) {
    const r = await within(fetch(url, { headers: { Range: 'bytes=0-0' } }), 12000, 'opening the original');
    const cr = r.headers.get('Content-Range'); const m = cr && /\/(\d+)$/.exec(cr);
    if (!m) throw new Error('no range');
    await r.arrayBuffer(); let win = null;
    return { size: Number(m[1]), slice: (a, b) => ({ arrayBuffer: async () => {
      // read 4 MB windows so decoding a clip is a few requests, not one per frame
      if (b - a > 4194304 || a < 0) { const q = await within(fetch(url, { headers: { Range: 'bytes=' + a + '-' + (b - 1) } }), 15000, 'reading the original'); return within(q.arrayBuffer(), 20000, 'reading the original'); }
      if (!(win && a >= win.a && b <= win.b)) { const e = Math.min(Number(m[1]), Math.max(b, a + 4194304)); const q = await within(fetch(url, { headers: { Range: 'bytes=' + a + '-' + (e - 1) } }), 15000, 'reading the original'); const buf = await within(q.arrayBuffer(), 20000, 'reading the original'); win = { a, b: a + buf.byteLength, buf }; }
      return win.buf.slice(a - win.a, b - win.a);
    } }) };
  }
  const rd = async (blob, a, b) => new Uint8Array(await blob.slice(a, b).arrayBuffer());
  async function openClip(blob) {
    if (!window.MP4Box || !window.VideoDecoder) throw new Error('no demux');
    if (blob.remote) blob = await rangeBlob(blob.url);   // a clip that stays in the app and is read piece by piece
    const size = blob.size; let pos = 0, ftyp = null, moov = null;
    while (pos < size && !(ftyp && moov)) {
      const h = await rd(blob, pos, pos + 16); const dv = new DataView(h.buffer);
      let sz = dv.getUint32(0); const type = String.fromCharCode(h[4], h[5], h[6], h[7]);
      if (sz === 1) sz = Number(dv.getBigUint64(8)); else if (sz === 0) sz = size - pos;
      if (sz < 8) break;
      if (type === 'ftyp') ftyp = await rd(blob, pos, pos + sz);
      else if (type === 'moov') moov = await rd(blob, pos, pos + sz);
      pos += sz;
    }
    if (!moov) throw new Error('no moov');
    const head = new Uint8Array((ftyp ? ftyp.length : 0) + moov.length);
    if (ftyp) head.set(ftyp, 0); head.set(moov, ftyp ? ftyp.length : 0);
    const mp4 = MP4Box.createFile(); let ready = null; mp4.onError = e => { throw new Error('mp4 ' + e); }; mp4.onReady = i => { ready = i; };
    const ab = head.buffer; ab.fileStart = 0; mp4.appendBuffer(ab); mp4.flush();
    if (!ready) throw new Error('mp4 not ready');
    const vt = ready.videoTracks && ready.videoTracks[0]; if (!vt) throw new Error('no video track');
    const trak = mp4.getTrackById(vt.id); const samples = trak.samples;
    let desc = null;
    for (const e of trak.mdia.minf.stbl.stsd.entries) { const bx = e.avcC || e.hvcC || e.vpcC || e.av1C; if (bx) { const st = new MP4DataStream(undefined, 0, 1); bx.write(st); desc = new Uint8Array(st.buffer, 8, st.position - 8); break; } }
    // HDR detection from the file itself (colr box: transfer 18 = HLG, 16 = PQ; Dolby Vision entries): Safari's frame colour info is not reliable
    let hdr = false, cinfo = '';
    for (const e of trak.mdia.minf.stbl.stsd.entries) {
      const cb = e.colr || (e.colrs && e.colrs[0]) || (e.boxes && e.boxes.find && e.boxes.find(q => q.type === 'colr'));
      if (cb && cb.transfer_characteristics !== undefined) { cinfo = cb.colour_primaries + '/' + cb.transfer_characteristics + '/' + cb.matrix_coefficients; if (cb.transfer_characteristics === 18 || cb.transfer_characteristics === 16 || cb.colour_primaries === 9) hdr = true; }
      if (/^dv(h1|he|a1|av)/.test(e.type || '')) { hdr = true; cinfo = (cinfo ? cinfo + ' ' : '') + 'dv'; }
    }
    const m = trak.tkhd.matrix || [65536, 0, 0, 0, 65536, 0, 0, 0, 1 << 30];
    let rot = Math.round(Math.atan2(m[1], m[0]) * 180 / Math.PI); rot = ((rot % 360) + 360) % 360;
    const ts = trak.mdia.mdhd.timescale, n = samples.length;
    const dur = n ? (samples[n - 1].cts + samples[n - 1].duration) / ts : 0;
    return { hdr, cinfo, blob, samples, desc, rot, ts, codec: vt.codec, w: vt.video.width, h: vt.video.height, dur, fps: dur ? n / dur : 30, n };
  }
  const decCfg = c => ({ codec: c.codec, codedWidth: c.w, codedHeight: c.h, description: c.desc || undefined });
  async function canDecode(c) { try { const r = await VideoDecoder.isConfigSupported(decCfg(c)); return !!(r && r.supported); } catch (e) { return false; } }
  // decode source frames covering [t0, t1]; calls onFrame(frame, tsSeconds) in presentation order; the callee must close frames
  async function decodeRange(c, t0, t1, onFrame) {
    const S = c.samples, ts = c.ts;
    let want = 0; for (let i = 0; i < S.length; i++) { if (S[i].cts / ts <= t0 + 1e-4) { if (S[i].cts > S[want].cts || S[want].cts / ts > t0) want = i; } }
    if (S[want].cts / ts > t0) { want = 0; for (let i = 1; i < S.length; i++) if (S[i].cts < S[want].cts) want = i; }
    let s0 = want; while (s0 > 0 && !S[s0].is_sync) s0--;
    let e = want; while (e < S.length - 1 && S[e].cts / ts < t1 + 0.2) e++;
    let top = e; for (let i = want; i < Math.min(S.length, e + 8); i++) if (S[i].cts / ts <= t1 + 0.2 && i > top) top = i;
    e = Math.min(S.length - 1, Math.max(e, top) + 2);
    const queue = []; let err = null, lastOut = Date.now();
    const dec = new VideoDecoder({ output: f => { lastOut = Date.now(); queue.push(f); }, error: x => { err = x; } });
    dec.configure(decCfg(c));
    const flushQ = async () => { while (queue.length) { const f = queue.shift(); await onFrame(f, f.timestamp / 1e6); lastOut = Date.now(); } };   // a slow consumer is not a stalled decoder
    const drop = () => { while (queue.length) { try { queue.shift().close(); } catch (e) {} } try { dec.close(); } catch (e) {} };
    try {
      for (let i = s0; i <= e; i++) {
        if (err) throw err;
        const sm = S[i]; const data = await rd(c.blob, sm.offset, sm.offset + sm.size);
        dec.decode(new EncodedVideoChunk({ type: sm.is_sync ? 'key' : 'delta', timestamp: Math.round(sm.cts / ts * 1e6), duration: Math.round(sm.duration / ts * 1e6), data }));
        // keep draining finished frames while waiting: a hardware decoder has few output buffers and stops dead when they are all held
        while (dec.decodeQueueSize > 4 && !err) { await flushQ(); if (Date.now() - lastOut > 8000) throw new Error('decoder stalled'); await nap(2); }
        await flushQ();
      }
      await within(dec.flush(), 12000, 'decoder'); await flushQ(); dec.close();
      if (err) throw err;
    } catch (ex) { drop(); throw ex; }
  }
  async function probe(blob) { const c = await openClip(blob); return { w: c.w, h: c.h, rot: c.rot, fps: c.fps, dur: c.dur, codec: c.codec, n: c.n }; }
  function pickFps(list) {
    const snap = f => { const c = [24, 25, 30, 50, 60]; let b = 30, d = 1e9; c.forEach(x => { const e = Math.abs(f - x * (x === 24 || x === 30 || x === 60 ? 1 : 1)); if (e < d) { d = e; b = x; } }); return Math.abs(f - b) < 1.2 ? b : (f > 45 ? 60 : f > 27 ? 30 : 24); };
    const w = {}; list.forEach(x => { if (!x || !x.fps) return; const k = snap(x.fps); w[k] = (w[k] || 0) + (x.dur || 1); });
    let best = 30, bw = -1; Object.keys(w).forEach(k => { if (w[k] > bw || (w[k] === bw && Number(k) > best)) { bw = w[k]; best = Number(k); } });
    return best;
  }
  async function pickConfig(vertical, maxEdge, fr) {
    const sizes = maxEdge >= 3840 ? [[3840, 2160], [1920, 1080], [1280, 720]] : maxEdge >= 1920 ? [[1920, 1080], [1280, 720]] : [[1280, 720]];
    for (const [a, b] of sizes) {
      const W = vertical ? b : a, H = vertical ? a : b;
      const big = W * H > 2200000, mid = W * H > 1000000;
      const codecs = (big ? ['avc1.640033', 'avc1.640032'] : fr > 30 && mid ? ['avc1.64002a', 'avc1.640032'] : []).concat(['avc1.640028', 'avc1.4d0028', 'avc1.42001f']);
      for (const codec of codecs) {
        const cfg = { codec, width: W, height: H, bitrate: big ? 55e6 : mid ? 18e6 : 10e6, framerate: fr || FPS, latencyMode: 'quality' };
        try { const r = await VideoEncoder.isConfigSupported(cfg); if (r && r.supported) return cfg; } catch (e) {}
      }
    }
    return null;
  }
  // opts: segs [{clip,start,len,off}], trans [], srcs [url per clip], blobs [Blob|File per clip], fps, vertical, onProgress(0..1), isCancelled()
  let prevGL = null;   // previews share one GPU context: phones only allow a handful, and making one is slow
  async function render(opts) {
    if (!window.VideoEncoder || !window.VideoFrame || !window.Mp4Muxer) throw new Error('unsupported');
    const FP = opts.fps || FPS;
    const tStart = performance.now(); const SINK = typeof opts.sink === 'function';
    const cfg = SINK ? { width: opts.W, height: opts.H } : await pickConfig(opts.vertical, opts.maxEdge || 1920, FP);
    if (!cfg) throw new Error('no encoder');
    const W = cfg.width, H = cfg.height;
    const segs = opts.segs, total = segs[segs.length - 1].start + segs[segs.length - 1].len;
    const frames = Math.max(1, Math.round(total * FP));
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const cx = cv.getContext('2d', { alpha: false });
    const target = new Mp4Muxer.ArrayBufferTarget();
    // optional music track: AAC through WebCodecs, only when this browser can encode it
    let aud = null, pcm = null; const SR = 48000;
    if (opts.audio && opts.audio.buffer && window.AudioEncoder && window.AudioData) {
      try {
        const sup = await AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: SR, numberOfChannels: 2, bitrate: 192000 });
        if (sup && sup.supported) {
          const oc = new OfflineAudioContext(2, Math.ceil(total * SR), SR);
          const bs = oc.createBufferSource(); bs.buffer = opts.audio.buffer; bs.connect(oc.destination);
          bs.start(0, Math.max(0, Math.min(opts.audio.offset || 0, opts.audio.buffer.duration - 0.05)));
          pcm = await oc.startRendering();
          const fo = Math.min(Math.floor(0.9 * SR), pcm.length), fi = Math.floor(0.02 * SR);
          for (let c = 0; c < 2; c++) { const d = pcm.getChannelData(c); for (let i = 0; i < fi && i < d.length; i++) d[i] *= i / fi; for (let i = 0; i < fo; i++) d[d.length - 1 - i] *= i / fo; }
          aud = true;
        }
      } catch (e) { aud = null; pcm = null; }
    }
    const muxer = SINK ? null : new Mp4Muxer.Muxer({ target, video: { codec: 'avc', width: W, height: H }, ...(aud ? { audio: { codec: 'aac', numberOfChannels: 2, sampleRate: SR } } : {}), fastStart: 'in-memory' });
    let err = null;
    const enc = SINK ? null : new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: e => { err = e; } });
    if (enc) enc.configure(Object.assign({}, cfg, { latencyMode: 'realtime' }));
    const stats = { decoded: 0, seeked: 0, stale: 0, stuck: 0 };
    const smc = document.createElement('canvas'); smc.width = 48; smc.height = 27; const sm = smc.getContext('2d', { willReadFrequently: true });
    const clips = {}, vids = {}, useAlt = {}, hdrSeen = {};
    // Safari's WebCodecs path does not always colour-manage iPhone footage the way its <video> player does (pale / flat shots).
    // Ground truth = what the <video> element shows for the same moment; if the decoded frame differs clearly, the editing copy is used instead.
    const px48 = (src, sw, sh) => { const cc = document.createElement('canvas'); cc.width = 48; cc.height = 48; const x = cc.getContext('2d', { willReadFrequently: true }); x.drawImage(src, 0, 0, sw, sh, 0, 0, 48, 48); const d = x.getImageData(0, 0, 48, 48).data; let n = 0, sL = 0, sL2 = 0, sS = 0; for (let i = 0; i < d.length; i += 4) { const r = d[i], g = d[i + 1], b = d[i + 2], l = 0.2126 * r + 0.7152 * g + 0.0722 * b, mx = Math.max(r, g, b), mn = Math.min(r, g, b); sL += l; sL2 += l * l; sS += (mx - mn) / (mx + 8); n++; } const m = sL / n; return { m, sd: Math.sqrt(Math.max(0, sL2 / n - m * m)), sat: sS / n }; };
    const colourCheck = async (c, idx) => {
      let v = null; try {
        const tm = Math.max(0.1, c.dur * 0.4); let got = null;
        await within(decodeRange(c, tm, tm, async (f, ts) => { if (!got && ts >= tm - 0.02) { try { got = px48(f, f.displayWidth, f.displayHeight); } catch (e) {} } f.close(); }), 9000, 'colour check decode').catch(() => {});
        if (!got) return null;
        v = await within(loadVideo(opts.srcs[idx]), 12000, 'colour check video'); await within(seek(v, tm), 8000, 'colour check seek'); await nap(120);
        const ref = px48(v, v.videoWidth, v.videoHeight); try { v.removeAttribute('src'); v.load(); } catch (e) {}
        const dL = got.m - ref.m, rs = got.sat / Math.max(0.01, ref.sat), rd = got.sd / Math.max(1, ref.sd);
        const bad = Math.abs(dL) > 7 || rs < 0.85 || rs > 1.18 || rd < 0.88 || rd > 1.14;
        stats.chk = (stats.chk ? stats.chk + ' ; ' : '') + 'c' + idx + ' dL' + Math.round(dL) + ' sat' + Math.round((rs - 1) * 100) + '% ct' + Math.round((rd - 1) * 100) + '%' + (bad ? ' BAD' : ' ok');
        return bad;
      } catch (e) { try { if (v) { v.removeAttribute('src'); v.load(); } } catch (e2) {} return null; }
    };
    const getClip = async idx => {
      if (clips[idx] !== undefined) return clips[idx];
      let c = null;
      try { let b = (useAlt[idx] && opts.alt && opts.alt[idx]) || (opts.blobs && opts.blobs[idx]); if (!b && !/^blob:|^data:/.test(opts.srcs[idx])) { try { b = await rangeBlob(opts.srcs[idx]); } catch (e0) { b = null; } } if (!b) b = await (await fetch(opts.srcs[idx])).blob(); c = await openClip(b); if (!(await canDecode(c))) c = null; else if (c.hdr && !useAlt[idx] && opts.alt && opts.alt[idx]) { useAlt[idx] = true; stats.altUsed = (stats.altUsed || 0) + 1; stats.altWhy = 'HDR ' + c.cinfo; c = null; return getClip(idx); } else if (c.hdr) stats.hdrKept = (stats.hdrKept || 0) + 1; else if (!useAlt[idx] && opts.alt && opts.alt[idx] && (await colourCheck(c, idx))) { useAlt[idx] = true; stats.altUsed = (stats.altUsed || 0) + 1; stats.altWhy = 'colour differs from the player'; c = null; return getClip(idx); } } catch (e) { c = null; }
      if (!c && !useAlt[idx] && opts.alt && opts.alt[idx]) { useAlt[idx] = true; stats.altUsed = (stats.altUsed || 0) + 1; stats.altWhy = 'cannot open original'; return getClip(idx); }
      return (clips[idx] = c);
    };
    const stage = (txt) => { if (opts.onStage) { try { opts.onStage(txt); } catch (e) {} } };
    let lcv = null;
    const encodeNow = async (j) => {
      const tE0 = performance.now(); try {
      if (SINK) { opts.sink(j, cv); if (j % 4 === 0) await nap(0); if (opts.isCancelled && opts.isCancelled()) throw new Error('cancelled'); return; }
      // the logo goes on a copy: the picture itself may be used for more than one frame
      let pic = cv; const lg = opts.logo, la = lg ? lg.alpha(j / FP) : 0;
      const ov = opts.over && opts.over.has(j / FP) ? opts.over : null;
      if (la > 0 || ov) { if (!lcv) { lcv = document.createElement('canvas'); lcv.width = W; lcv.height = H; } const lx = lcv.getContext('2d'); lx.globalAlpha = 1; lx.drawImage(cv, 0, 0); lx.imageSmoothingQuality = 'high'; if (ov) ov.draw(lx, W, H, j / FP); lx.globalAlpha = la; if (la > 0) lx.drawImage(lg.img, (lg.x - lg.w / 2) * W, (lg.y - lg.h / 2) * H, lg.w * W, lg.h * H); pic = lcv; }
      const vf = new VideoFrame(pic, { timestamp: Math.round(j * 1e6 / FP), duration: Math.round(1e6 / FP) });
      enc.encode(vf, { keyFrame: j % (FP * 2) === 0 }); vf.close();
      { const w0 = Date.now(); while (enc.encodeQueueSize > 6) { await nap(3); if (Date.now() - w0 > 15000) throw new Error('encoder stalled'); } }
      if (err) throw err;
      if (j % 6 === 0) stage(curStage + ' · frame ' + (j + 1) + '/' + frames);
      if (opts.onProgress && j % 3 === 0) { opts.onProgress((j + 1) / frames); await nap(0); }
      if (opts.isCancelled && opts.isCancelled()) { try { enc.close(); } catch (e) {} throw new Error('cancelled'); }
      } finally { stats.tEnc = (stats.tEnc || 0) + performance.now() - tE0; }
    };
    // eff = params from CutlineFX.at. Single-clip transitions draw the clip being decoded; two-clip transitions (slide) also draw the neighbouring clip's frozen edge frame
    let curStage = 'starting';
    const edges = {};
    let curOy = 0; const oyOf = si => (opts.oy && segs[si] && opts.oy[segs[si].clip]) || 0;   // which part of a clip taller than the film is shown
    const mkSrc = (draw, dw, dh, rot, oy) => { const q = rot === 90 || rot === 270; const rw = q ? dh : dw, rh = q ? dw : dh; const sc = Math.max(W / rw, H / rh); return { draw: c2 => { c2.save(); c2.translate(0, -(oy || 0) * (rh * sc - H) / 2); c2.rotate(rot * Math.PI / 180); draw(c2, -dw * sc / 2, -dh * sc / 2, dw * sc, dh * sc); c2.restore(); } }; };
    const still = (s, w, h) => window.CutlineGL && CutlineGL.still ? CutlineGL.still(s, w, h) : createImageBitmap(s);   // HDR clips in normal colours, see gl.js
    const edgeSrc = ed => ed && mkSrc((c2, x, y, w, h) => c2.drawImage(ed.bmp, x, y, w, h), ed.dw, ed.dh, ed.rot, ed.oy);
    // GPU path for Zoom Flow and Whip Pan: multi-tap blur on the GPU with sub-frame accumulation (a 180 degree shutter), drawn into the export canvas
    let glx;
    const glPaint = (src, dw, dh, rot, eff, j) => {
      if (glx === undefined) { glx = null; try { if (window.CutlineGL && CutlineGL.supported()) { if (SINK && prevGL && !prevGL.gl.isContextLost()) glx = prevGL; else { const gc = document.createElement('canvas'); gc.width = W; gc.height = H; glx = CutlineGL.create(gc); if (SINK) prevGL = glx; } if (glx) { glx._n = 0; glx._s = 0; } } } catch (e) { glx = null; } }
      if (!glx) return false;
      const t0g = performance.now();
      glx.clear('out'); glx.clear('in');
      if (eff.dual) {
        const E = edges[eff.ci] || {}, cur = eff.rel < 0 ? 'out' : 'in', oth = eff.rel < 0 ? 'in' : 'out';
        glx.set(cur, src, dw, dh, rot, curOy); if (eff.cut) glx.setCut(eff.cut.m); const e2 = E[oth]; if (e2) glx.set(oth, e2.bmp, e2.dw, e2.dh, e2.rot, e2.oy);
      } else glx.set('out', src, dw, dh, rot, curOy);
      const big = W * H > 2.5e6, prev = typeof opts.sink === 'function', M = !prev && (eff.vel || 0) > 0.03 ? (big ? 3 : 4) : 1; let n = 0;
      for (let m = 0; m < M; m++) {
        let pe = eff; if (M > 1) { const q = CutlineFX.at(segs, opts.trans, (j + ((m + 0.5) / M - 0.5) * 0.5) / FP); if (q && q.zc && q.L && q.L.length <= 2 && q.ty === eff.ty && q.L[0].w === eff.L[0].w) pe = q; }
        if (!glx.draw(pe, W, H, prev ? 16 : big ? 20 : 28, 1 / (n + 1), n === 0)) return false; n++;
      }
      // speed guard: if the GPU path is slow on this device, hand the rest of the export to the 2D renderer
      const tg = performance.now(); try { glx.gl.finish(); } catch (e) {} const dt = performance.now() - tg + (glx._t || 0); glx._n = (glx._n || 0) + 1; glx._s = (glx._s || 0) + (performance.now() - t0g);
      if (glx._n >= 3 && glx._s / glx._n > 700) { glx = null; opts.noGL = true; return false; }
      cx.drawImage(glx.canvas, 0, 0); return true;
    };
    const paintSrc = (draw, dw, dh, rot, eff, gsrc, gj) => { const tP0 = performance.now(); try { return paintSrc0(draw, dw, dh, rot, eff, gsrc, gj); } finally { stats.tPaint = (stats.tPaint || 0) + performance.now() - tP0; } };
    const paintSrc0 = (draw, dw, dh, rot, eff, gsrc, gj) => {
      if (gsrc && !opts.noGL && eff.zc && eff.L && eff.L.length <= 2 && window.CutlineGL && CutlineGL.TYPES[eff.ty] && glPaint(gsrc, dw, dh, rot, eff, gj)) return;
      const one = mkSrc(draw, dw, dh, rot, curOy);
      if (!window.CutlineFX || !eff.zc || !eff.L) { cx.save(); cx.translate(W / 2, H / 2); one.draw(cx); cx.restore(); return; }   // cover-fit always fills the frame, no need to clear it first
      let so = one, si_ = one;
      if (eff.dual) { const E = edges[eff.ci] || {}; if (eff.rel < 0) si_ = edgeSrc(E.in) || one; else so = edgeSrc(E.out) || one; }
      CutlineFX.paint(cx, W, H, eff, { out: so, in: si_ }, 40);
    };
    const isDual = ci => { const ty = opts.trans[ci]; const sp = window.CutlineFX && CutlineFX.spec(ty); return !!(ty && ci > 0 && ci < segs.length && ['slide', 'flick', 'pop'].indexOf(ty) >= 0 && sp); };
    const grabFirst = async ci => {
      const g2 = segs[ci], c2 = await getClip(g2.clip); let bmp = null, dw = 0, dh = 0, rot = 0;
      try {
        if (c2) {
          const t0 = Math.max(0, Math.min(c2.dur - 1.5 / FP, g2.off)); let keep = null;
          await decodeRange(c2, t0, t0, async (f, ts) => { if (ts <= t0 + 0.0005 || !keep) { if (keep) keep.close(); keep = f; } else f.close(); });
          if (keep) { bmp = await still(keep, keep.displayWidth, keep.displayHeight); dw = keep.displayWidth; dh = keep.displayHeight; rot = c2.rot; keep.close(); }
        } else {
          if (!vids[g2.clip]) vids[g2.clip] = await loadVideo(opts.srcs[g2.clip]);
          const v = vids[g2.clip]; await seek(v, Math.max(0, g2.off)); bmp = await still(v, v.videoWidth || 1, v.videoHeight || 1); dw = v.videoWidth || 1; dh = v.videoHeight || 1;
        }
      } catch (e) { bmp = null; }
      if (bmp) edges[ci] = Object.assign(edges[ci] || {}, { in: { bmp, dw, dh, rot, oy: oyOf(ci) } });
    };
    // Reverse: each picture is the average of up to 5 moments of the clip (motion blur). The clip is decoded forwards a few pictures at a time, whichever way the picture moves.
    const reversePart = async (si, g, from, to, eff) => {
      const STEP = 8; let c = opts.forceSeek ? null : await getClip(g.clip); curStage = 'shot ' + (si + 1) + '/' + segs.length + ' · reverse'; stage(curStage);
      for (let j0 = from; j0 < to; j0 += STEP) {
        const pics = [], want = [];
        for (let j = j0; j < Math.min(to, j0 + STEP); j++) {
          const sp = CutlineFX.revSpan(segs, opts.trans, si, Math.min(j / FP, segs[si + 1].start - 1e-4)), n = Math.max(1, Math.min(5, Math.round((sp[1] - sp[0]) * 30) + 1)), pc = document.createElement('canvas'); pc.width = W; pc.height = H;
          pics.push({ j, x: pc.getContext('2d', { alpha: false }), cv: pc, n: 0 }); for (let q = 0; q < n; q++) want.push({ p: pics[pics.length - 1], t: Math.max(0, n > 1 ? sp[0] + (sp[1] - sp[0]) * q / (n - 1) : sp[0]) });
        }
        want.sort((a, b) => a.t - b.t);
        const put = (p, src, w, h, rot) => { const s1 = mkSrc((c2, x, y, ww, hh) => c2.drawImage(src, x, y, ww, hh), w, h, rot, curOy); p.x.save(); p.x.globalAlpha = 1 / (++p.n); p.x.translate(W / 2, H / 2); s1.draw(p.x); p.x.restore(); };
        let done = false;
        for (let a = 0; a < 2 && c && !done; a++) {
          let prev = null; const q = want.slice(); pics.forEach(p => { p.n = 0; });
          const flush = async lim => { if (!q.length || q[0].t >= lim) return; const w = prev.displayWidth, h = prev.displayHeight, b = await still(prev, w, h); while (q.length && q[0].t < lim) put(q.shift().p, b, w, h, c.rot); if (b.close) b.close(); };
          try {
            await decodeRange(c, q[0].t, q[q.length - 1].t, async (f, ts) => { if (prev) { try { await flush(ts - 5e-4); } finally { prev.close(); prev = null; } } prev = f; });
            if (prev) { await flush(Infinity); prev.close(); prev = null; } done = !q.length && pics.every(p => p.n);
          } catch (e) { try { if (prev) prev.close(); } catch (e2) {} if (e && e.message === 'cancelled') throw e; stats.decErr = (stats.decErr || 0) + 1; stats.lastErr = (e && e.message) || String(e); await nap(150); }
          if (!done && a === 1 && opts.alt && opts.alt[g.clip] && !useAlt[g.clip]) { useAlt[g.clip] = true; delete clips[g.clip]; c = await getClip(g.clip); a = -1; }
        }
        if (!done) {
          if (opts.strict && !opts.forceSeek) throw new Error(stats.lastErr || 'reverse part');
          if (!vids[g.clip]) vids[g.clip] = await loadVideo(opts.srcs[g.clip]); const v = vids[g.clip]; pics.forEach(p => { p.n = 0; });
          for (const k of want) { await seek(v, Math.min((v.duration || 8) - 0.04, k.t)); put(k.p, v, v.videoWidth || 1, v.videoHeight || 1, 0); }
        }
        const oy = curOy; for (const p of pics) { curOy = 0; paintSrc((c2, x, y, w, h) => c2.drawImage(p.cv, x, y, w, h), W, H, 0, eff(p.j), p.cv, p.j); curOy = oy; await encodeNow(p.j); stats.decoded++; }
      }
    };
    // Boxes: the old shot plays on after its end while the next one fills the boxes. Its pictures are decoded a few at a time and put where the two-clip transitions look for the old picture
    let tail = { si: -1, pics: {} }, tailV = {};
    const tailDrop = () => { Object.values(tail.pics).forEach(b => { if (b.bmp.close) b.bmp.close(); }); tail.pics = {}; };
    const boxTail = async (si, j, w) => {
      if (tail.si !== si) { tailDrop(); tail = { si, pics: {} }; }
      const end = Math.ceil(w.t1 * FP - 1e-6); if (j >= end) { if (Object.keys(tail.pics).length) { tailDrop(); delete (edges[si] || {}).out; } return; }
      const o = segs[si - 1], sp = o.slow > 1 ? o.slow : 1, at = q => Math.max(0, o.off + (Math.max(q / FP, segs[si].start) - o.start) * sp);
      if (!tail.pics[j]) {
        tailDrop(); const want = []; for (let q = j; q < Math.min(end, j + 6); q++) want.push(q);
        const c = opts.forceSeek ? null : await getClip(o.clip), keep = (b, dw, dh, rot) => ({ bmp: b, dw, dh, rot, oy: oyOf(si - 1) });
        if (c) {
          const lim = c.dur - 1.5 / FP, tt = q => Math.min(lim, at(q)); let prev = null; const q = want.slice();
          const flush = async to => { while (q.length && tt(q[0]) < to) { tail.pics[q.shift()] = keep(await still(prev, prev.displayWidth, prev.displayHeight), prev.displayWidth, prev.displayHeight, c.rot); } };
          try { await decodeRange(c, tt(want[0]), tt(want[want.length - 1]), async (f, ts) => { if (prev) { try { await flush(ts - 5e-4); } finally { prev.close(); prev = null; } } prev = f; }); if (prev) await flush(Infinity); }
          catch (e) { if (e && e.message === 'cancelled') throw e; stats.decErr = (stats.decErr || 0) + 1; stats.lastErr = (e && e.message) || String(e); }
          finally { try { if (prev) prev.close(); } catch (e2) {} }
        }
        if (!tail.pics[j]) { const v = tailV[o.clip] || (tailV[o.clip] = await loadVideo(opts.srcs[o.clip])); await seek(v, Math.min((v.duration || 8) - 0.04, at(j))); tail.pics[j] = keep(await still(v, v.videoWidth || 1, v.videoHeight || 1), v.videoWidth || 1, v.videoHeight || 1, 0); }
      }
      edges[si] = Object.assign(edges[si] || {}, { out: tail.pics[j] });
    };
    for (let si = 0; si < segs.length; si++) {
      const g = segs[si]; curOy = oyOf(si);
      let fa = Math.round(g.start * FP), fb = si === segs.length - 1 ? frames : Math.min(frames, Math.round((g.start + g.len) * FP));
      if (opts.range) { fa = Math.max(fa, Math.round(opts.range[0] * FP)); fb = Math.min(fb, Math.round(opts.range[1] * FP)); }
      if (fb <= fa) continue;
      if (isDual(si + 1) && (!opts.range || Math.round(opts.range[1] * FP) > fb - 1)) await grabFirst(si + 1);
      const needOut = isDual(si + 1);
      const spd = g.slow > 1 ? g.slow : 1;   // a fast shot (200%)
      const shiftOf = j => (window.CutlineFX && CutlineFX.srcShift ? CutlineFX.srcShift(segs, opts.trans, si, j / FP) : 0);
      const eff = j => {
        const p = eff0(j); if (!p.pop || !opts.cutAt || !window.CutlineCutout) return p;
        if ((p.rel < 0) !== (si < p.ci)) return Object.assign({}, p, { pop: null, dual: 0, flash: 0, L: [{ w: si < p.ci ? 'out' : 'in', tx: 0, ty: 0, k: 1, a: 1 }] });   // the frame right at the cut belongs to the other shot: no shape on it
        const q = CutlineCutout.apply(p, opts.cutAt(p.ci, j / FP)); q.L.forEach(l => { if (l.cut) l.oy = oyOf(l.w === 'out' ? p.ci - 1 : p.ci); }); return q;
      };
      // White Flash is one film frame long: it is counted from the first frame of the shot, which can lie up to half a frame before or after the cut
      const eff0 = j => { const p = eff1(j); if (p.ty === 'rev' && p.ci === si + 1) return Object.assign({}, p, { flash: 0, expo: 0 }); if (!window.CutlineFX || (['white', 'rev'].indexOf(opts.trans[si]) < 0 && p.ty !== 'white')) return p; const q = CutlineFX.at(segs, opts.trans, (j + 0.5) / FP + 1e-6, FP); return p.ty === 'white' || q.ty === 'white' || (opts.trans[si] === 'rev' && (p.ty === 'rev' && p.ci === si || q.ty === 'rev' && q.ci === si)) ? q : p; };
      const eff1 = j => (window.CutlineFX ? CutlineFX.at(segs, opts.trans, opts.trans[si] === 'box' || opts.trans[si] === 'one' ? Math.max(j / FP, g.start) : j / FP, FP) : { k: 1, tx: 0, blur: 0, br: 1, sep: 0, inv: 0, hue: 0, sat: 1, zb: 0 });
      curStage = 'shot ' + (si + 1) + '/' + segs.length + ' · opening'; stage(curStage);
      let c = await getClip(g.clip);
      curStage = 'shot ' + (si + 1) + '/' + segs.length + (c && !opts.forceSeek ? ' · decoding' : ' · slow seek');
      stats.srcInfo = (stats.srcInfo ? stats.srcInfo + ', ' : '') + (si + 1) + ':' + (c ? (useAlt[g.clip] ? 'copy ' : 'orig ') + c.w + 'x' + c.h + '@' + Math.round(c.fps) : 'seek');
      // Reverse: the end of the shot runs forwards and backwards. Those pictures are made separately, below; the normal path does the part before
      const rw = window.CutlineFX && CutlineFX.revWin && si + 1 < segs.length ? CutlineFX.revWin(segs, opts.trans, si + 1) : null, fEnd = fb; let revC = null;
      if (rw) fb = Math.max(fa, Math.min(fb, Math.ceil(rw.t0 * FP - 1e-3)));
      const boxW = si > 0 && (opts.trans[si] === 'box' || opts.trans[si] === 'one') && window.CutlineFX ? CutlineFX.win(segs, opts.trans, si) : null;
      let j = fa, useSeek = !c || !!opts.forceSeek;
      if (c && fb > fa) {
        const sj = j => Math.max(0, Math.min(c.dur - 1.5 / FP, g.off + (j / FP - g.start) * spd + shiftOf(j)));
        let prev = null, prev0 = null;
        let blendCv = null;
        const emitTo = async (lim, nf) => {
          while (j < fb && (lim === Infinity || sj(j) < lim)) {
            if (boxW) await boxTail(si, j, boxW);
            let f = prev, bw = 0, bsrc = null;
            // slow motion: the source has fewer frames than the output needs, so blend the two neighbouring source frames
            if (nf && lim !== Infinity && (sj(j + 1) - sj(j)) * Math.min(FP, c.fps || FP) < 0.95) { const t0p = prev.timestamp / 1e6, span = lim - t0p; if (span > 1e-4) bw = Math.max(0, Math.min(1, (sj(j) - t0p) / span)); }
            const fastGap = (sj(j + 1) - sj(j)) * FP / spd;
            if (!(bw > 0.04 && nf) && prev0 && fastGap > 1.2) {
              // fast part of a ramp: source frames are skipped, so smear in the frame before (a motion-blur trail) instead of strobing
              if (!blendCv) { blendCv = document.createElement('canvas'); blendCv.width = W; blendCv.height = H; }
              const bx = blendCv.getContext('2d', { alpha: false }); const q = c.rot === 90 || c.rot === 270, rw = q ? f.displayHeight : f.displayWidth, rh = q ? f.displayWidth : f.displayHeight, sc = Math.max(W / rw, H / rh);
              const dr = (fr, al) => { bx.save(); bx.globalAlpha = al; bx.translate(W / 2, H / 2); bx.rotate(c.rot * Math.PI / 180); bx.drawImage(fr, -f.displayWidth * sc / 2, -f.displayHeight * sc / 2, f.displayWidth * sc, f.displayHeight * sc); bx.restore(); };
              dr(prev0, 1); dr(prev, Math.min(0.75, 0.45 + 0.15 * (fastGap - 1.2)));
              paintSrc((c2, x, y, w, h) => c2.drawImage(blendCv, -W / 2, -H / 2, W, H), W, H, 0, eff(j), blendCv, j);
            } else if (bw > 0.04 && nf) {
              if (!blendCv) { blendCv = document.createElement('canvas'); blendCv.width = W; blendCv.height = H; }
              const bx = blendCv.getContext('2d', { alpha: false }); const q = c.rot === 90 || c.rot === 270, rw = q ? f.displayHeight : f.displayWidth, rh = q ? f.displayWidth : f.displayHeight, sc = Math.max(W / rw, H / rh);
              const dr = (fr, a) => { bx.save(); bx.globalAlpha = a; bx.translate(W / 2, H / 2); bx.rotate(c.rot * Math.PI / 180); bx.drawImage(fr, -f.displayWidth * sc / 2, -f.displayHeight * sc / 2, f.displayWidth * sc, f.displayHeight * sc); bx.restore(); };
              dr(prev, 1); dr(nf, bw);
              paintSrc((c2, x, y, w, h) => c2.drawImage(blendCv, -W / 2, -H / 2, W, H), W, H, 0, eff(j), blendCv, j);
            } else paintSrc((c2, x, y, w, h) => c2.drawImage(f, x, y, w, h), f.displayWidth, f.displayHeight, c.rot, eff(j), f, j);
            if (needOut && j === fb - 1) { try { edges[si + 1] = Object.assign(edges[si + 1] || {}, { out: { bmp: await still(f, f.displayWidth, f.displayHeight), dw: f.displayWidth, dh: f.displayHeight, rot: c.rot, oy: oyOf(si) } }); } catch (e3) {} }
            await encodeNow(j); j++; stats.decoded++;
          }
        };
        // one retry with a fresh decoder, then hand this shot to the slower but reliable <video> path (never fail the whole export)
        for (let attempt = 0; attempt < 2 && !useSeek; attempt++) {
          try {
            j = Math.max(j, fa); prev = null; prev0 = null;
            await decodeRange(c, sj(j), sj(fb - 1), async (f, tsec) => {
              if (!hdrSeen[g.clip + (useAlt[g.clip] ? 'a' : '')]) {
                // iPhone HDR (HLG / PQ, BT.2020) frames are not tone-mapped by this canvas path and come out pale: use the SDR editing copy for such clips
                hdrSeen[g.clip + (useAlt[g.clip] ? 'a' : '')] = 1; let cs = null; try { cs = f.colorSpace; } catch (e8) {}
                const tag = cs ? [cs.primaries, cs.transfer, cs.matrix, cs.fullRange ? 'full' : 'limited'].join('/') : 'unknown'; stats.cs = (stats.cs ? stats.cs + ' ; ' : '') + (useAlt[g.clip] ? 'copy ' : '') + tag;
                const isH = cs && (cs.transfer === 'hlg' || cs.transfer === 'pq' || cs.primaries === 'bt2020');
                if (isH && opts.alt && opts.alt[g.clip] && !useAlt[g.clip]) { try { f.close(); } catch (e8) {} throw Object.assign(new Error('HDR original'), { hdr: 1 }); }
                if (isH) stats.hdrKept = (stats.hdrKept || 0) + 1;
              }
              if (!prev) { prev = f; return; }
              try { await emitTo(tsec, f); } catch (e9) { try { f.close(); } catch (e8) {} throw e9; } try { if (prev0) prev0.close(); } catch (e9) {} prev0 = prev; prev = f;
            });
            if (prev) { await emitTo(Infinity); prev.close(); prev = null; try { if (prev0) prev0.close(); } catch (e9) {} prev0 = null; }
            else throw new Error('decoder produced no frames');
            break;
          } catch (e) {
            if (e && e.message === 'cancelled') { [prev, prev0].forEach(x => { try { if (x) x.close(); } catch (e2) {} }); throw e; }
            try { if (prev) prev.close(); } catch (e2) {} prev = null; try { if (prev0) prev0.close(); } catch (e2) {} prev0 = null; stats.decErr = (stats.decErr || 0) + 1;
            stats.lastErr = (e && e.message) || String(e);
            if (e && e.hdr) attempt = 1;
            if (attempt === 1) {
              // the full-quality original cannot be decoded here: use this clip's editing copy for the rest of the export instead of failing everything
              if (opts.alt && opts.alt[g.clip] && !useAlt[g.clip]) { useAlt[g.clip] = true; delete clips[g.clip]; stats.altUsed = (stats.altUsed || 0) + 1; stats.altWhy = stats.lastErr; const c2 = await getClip(g.clip); if (c2) { c = c2; curStage = 'shot ' + (si + 1) + '/' + segs.length + ' · using copy'; stage(curStage); attempt = -1; continue; } }
              if (opts.strict) throw e; useSeek = true;
            } else await nap(150);
          }
        }
      }
      if (rw) { revC = { from: fb, to: fEnd }; if (fb <= fa) useSeek = false; }
      if (useSeek) {
        // fallback: per-frame seeking on a <video> element (slow, used only if WebCodecs cannot decode this file)
        if (!vids[g.clip]) vids[g.clip] = await loadVideo(opts.srcs[g.clip]);
        const v = vids[g.clip]; let prevPx = null, prevSrc = -1;
        for (; j < fb; j++) {
          const srcT = Math.max(0, Math.min((v.duration || 8) - 0.04, g.off + (j / FP - g.start) * spd + shiftOf(j)));
          if (boxW) await boxTail(si, j, boxW);
          await seek(v, srcT);
          const paint = () => { paintSrc((c2, x, y, w, h) => c2.drawImage(v, x, y, w, h), v.videoWidth || 1, v.videoHeight || 1, 0, eff(j), v, j); sm.drawImage(cv, 0, 0, 48, 27); return sm.getImageData(0, 0, 48, 27).data; };
          let px = paint();
          if (prevPx && Math.abs(srcT - prevSrc) > 0.02) {
            const same = () => { let d = 0; for (let q = 0; q < px.length; q += 4) d += Math.abs(px[q] - prevPx[q]) + Math.abs(px[q + 1] - prevPx[q + 1]); return d / (px.length / 4) < 0.15; };
            let tries = 0; while (same() && tries < 4) { tries++; await raf(); await nap(25 * tries); px = paint(); }
            if (tries) { stats.stale++; if (same()) stats.stuck++; }
          }
          prevPx = new Uint8ClampedArray(px); prevSrc = srcT; stats.seeked++;
          if (needOut && j === fb - 1) { try { edges[si + 1] = Object.assign(edges[si + 1] || {}, { out: { bmp: await still(v, v.videoWidth || 1, v.videoHeight || 1), dw: v.videoWidth || 1, dh: v.videoHeight || 1, rot: 0, oy: oyOf(si) } }); } catch (e3) {} }
          await encodeNow(j);
        }
      }
      if (revC) await reversePart(si, g, revC.from, revC.to, eff);
    }
    tailDrop(); Object.values(tailV).forEach(v => { v.removeAttribute('src'); v.load(); });
    if (SINK) { Object.values(vids).forEach(v => { v.removeAttribute('src'); v.load(); }); return { stats }; }
    await within(enc.flush(), 60000, 'encoder'); enc.close();
    if (aud && pcm) {
      try {
        let aerr = null;
        const ae = new AudioEncoder({ output: (ch, meta) => muxer.addAudioChunk(ch, meta), error: e => { aerr = e; } });
        ae.configure({ codec: 'mp4a.40.2', sampleRate: SR, numberOfChannels: 2, bitrate: 192000 });
        const L = pcm.getChannelData(0), R = pcm.getChannelData(1), step = 4096;
        for (let i = 0; i < pcm.length && !aerr; i += step) {
          const n = Math.min(step, pcm.length - i); const buf = new Float32Array(n * 2);
          buf.set(L.subarray(i, i + n), 0); buf.set(R.subarray(i, i + n), n);
          const ad = new AudioData({ format: 'f32-planar', sampleRate: SR, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(i / SR * 1e6), data: buf });
          ae.encode(ad); ad.close();
          if (ae.encodeQueueSize > 8) await new Promise(r => setTimeout(r, 0));
        }
        await ae.flush(); ae.close();
        if (aerr) throw aerr;
      } catch (e) { aud = null; throw new Error('audio: ' + ((e && e.message) || 'failed')); }
    }
    muxer.finalize();
    Object.values(vids).forEach(v => { v.removeAttribute('src'); v.load(); });
    return { blob: new Blob([target.buffer], { type: 'video/mp4' }), width: W, height: H, frames, fps: FP, seconds: frames / FP, stale: stats.stale, stuck: stats.stuck, decoded: stats.decoded, decErr: stats.decErr || 0, tEnc: Math.round(stats.tEnc || 0), tPaint: Math.round(stats.tPaint || 0), ms: Math.round(performance.now() - tStart), lastErr: stats.lastErr || '', seeked: stats.seeked, altUsed: stats.altUsed || 0, cs: stats.cs || '', chk: stats.chk || '', srcInfo: stats.srcInfo || '', hdrKept: stats.hdrKept || 0, altWhy: stats.altWhy || '', audio: !!aud };
  }
  return { render, probe, pickFps, FPS, rangeBlob };
})();
