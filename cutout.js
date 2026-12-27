// Cutout Flash and Cutout Flicker in a browser: finds the person or thing in one frame of a clip (the iPhone app does this itself, in Cutout.swift).
// Works ahead in the background and remembers its answers. Only loaded outside the iPhone app.
window.CutlineCutout = (function () {
  const known = new Map(), jobs = new Map(), queue = []; let wk = null, bad = 0, busy = false, vid = null, vsrc = '', seq = 0; const wait = {};
  const EDGE = 720, PIC = 1440, keyOf = (src, sec) => src + '#' + Math.round(sec * 30);
  const ask = (msg, tr) => new Promise((ok, no) => {
    if (!wk) {
      wk = new Worker(new URL('./cutout/worker.mjs', document.baseURI), { type: 'module' });
      wk.onmessage = e => { const f = wait[e.data.id]; delete wait[e.data.id]; if (f) e.data.err ? f[1](new Error(e.data.err)) : f[0](e.data); };
      wk.onerror = e => { if (e.preventDefault) e.preventDefault(); const w = Object.keys(wait).map(k => { const f = wait[k]; delete wait[k]; return f; }); try { wk.terminate(); } catch (x) {} wk = null; w.forEach(f => f[1](new Error('cutout worker: ' + (e.message || 'could not start')))); };
    }
    const id = ++seq; wait[id] = [ok, no]; wk.postMessage(Object.assign({ id }, msg), tr || []);
  });
  const event = (v, name, ms) => new Promise((ok, no) => { const end = f => () => { clearTimeout(t); v.removeEventListener(name, a); v.removeEventListener('error', b); f(); }, a = end(ok), b = end(() => no(new Error('clip cannot be read'))), t = setTimeout(end(() => no(new Error(name + ' took too long'))), ms); v.addEventListener(name, a); v.addEventListener('error', b); });
  const shut = () => { if (vid) { vid.removeAttribute('src'); vid.load(); } vsrc = ''; };
  async function frame(src, sec) {
    if (!vid) { vid = document.createElement('video'); vid.muted = true; vid.playsInline = true; vid.preload = 'auto'; }
    if (vsrc !== src) { vsrc = src; const p = event(vid, 'loadeddata', 12000); vid.src = src; vid.load(); await p; }
    const at = Math.max(0.001, Math.min(sec + 0.001, (vid.duration || sec + 1) - 0.02));
    if (Math.abs(vid.currentTime - at) > 0.002) { const p = event(vid, 'seeked', 8000); vid.currentTime = at; await p; }
    const w = vid.videoWidth, h = vid.videoHeight; if (!w || !h) throw new Error('no picture');
    const cut = edge => { const k = Math.min(1, edge / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.max(2, Math.round(w * k)); c.height = Math.max(2, Math.round(h * k)); return c; };
    const pic = cut(PIC); pic.getContext('2d', { alpha: false }).drawImage(vid, 0, 0, pic.width, pic.height);
    const sm = cut(EDGE), x = sm.getContext('2d', { alpha: false, willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(pic, 0, 0, sm.width, sm.height);
    return { pic, w: sm.width, h: sm.height, d: x.getImageData(0, 0, sm.width, sm.height).data };
  }
  async function look(j) {
    const f = await frame(j.src, j.sec), r = await ask({ w: f.w, h: f.h, d: f.d }, [f.d.buffer]); bad = 0; let m = null;
    if (r.ok) { m = document.createElement('canvas'); m.width = r.w; m.height = r.h; m.getContext('2d').putImageData(new ImageData(r.out, r.w, r.h), 0, 0); }
    return { m, pic: m ? f.pic : null, part: r.part, sure: r.sure, ms: r.ms };
  }
  async function next() {
    if (busy) return; const j = queue.shift(); if (!j) { shut(); return; } busy = true; let e;
    try { e = await look(j); } catch (x) { api.err = String(x && x.message || x); if (/worker|wasm|fetch|onnx|backend|protobuf/i.test(api.err)) bad++; shut(); e = { m: null, pic: null, err: api.err }; }
    known.set(j.key, e); jobs.delete(j.key); if (e.err) setTimeout(() => { if (known.get(j.key) === e) known.delete(j.key); }, 10000);   // could not look: try again later
    // pictures are big: only the newest stay, the shapes are small and all stay
    let n = 0; Array.from(known.values()).reverse().forEach(q => { if (q.pic && ++n > 20) q.pic = null; });
    busy = false; j.done(e); next();
  }
  const api = {
    // 2 = like the newest iPhone app; 0 = this browser cannot do it, the transitions fall back to a plain flash
    get cutoutFlicker() { return bad >= 2 ? 0 : 2; },
    get idle() { return !busy && !queue.length; },
    // fetches the model ahead of time, so the first cutout does not have to wait for it
    warm() { if (!api._w) api._w = ask({}).catch(e => { api.err = String(e.message); bad++; }); return api._w; },
    // undefined: not looked at yet; otherwise { m: shape or null, pic: that frame }
    get(src, sec) { return known.get(keyOf(src, sec)); },
    want(src, sec, first) {
      const key = keyOf(src, sec), k = known.get(key); if (k) return Promise.resolve(k); const o = jobs.get(key); if (o) return o.pr;
      const j = { key, src, sec }; j.pr = new Promise(r => { j.done = r; }); jobs.set(key, j); if (first) queue.unshift(j); else queue.push(j); next(); return j.pr;
    },
    // turns the description from fx.js into layers that can be drawn; the same rules as Compositor.swift. shape: { m, pic, flip } or nothing
    apply(p, shape) {
      if (!p || !p.pop) return p; const fl = p.pop.mode > 10;
      if (!shape || !shape.m) return Object.assign({}, p, { pop: null }, fl ? { dual: 0, L: [p.L[0]] } : {});   // nobody there: Flicker is a clean cut, Cutout keeps its soft flash
      return Object.assign({}, p, { pop: null, dual: 1, neg: 0, bw: 0, flash: 0, cut: shape, L: [p.L[0], { w: shape.flip ? p.L[0].w : p.pop.w, tx: 0, ty: 0, k: 1, a: 1, cut: fl ? p.pop.mode - 10 : p.pop.mode }] });
    }
  };
  return api;
})();
