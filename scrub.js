// Moving back and forth on the timeline. Small ready-made frames of every shot in the film are kept in memory (JPEG, 15 per second),
// so the picture follows the finger without waiting for the video player to seek. When the finger rests, the exact full-quality frame takes over.
(function () {
  var FPS = 15, EDGE = 640, KEEP = 48, MAXB = 90e6;
  function Store() { this.clips = {}; this.dec = new Map(); this.bytes = 0; this.act = 0; this.pool = []; this.edge = EDGE; this.keep = KEEP; this.max = MAXB; }
  // a computer shows the player much larger than a phone: bigger pictures, with the memory to match. Ones made at a smaller size are made again.
  Store.prototype.size = function (edge) {
    if (edge <= this.edge) return; var self = this; Object.keys(this.clips).forEach(function (s) { self.drop(s); });
    this.edge = edge; this.keep = 36; this.max = 400e6; this.pool = [];
  };
  Store.prototype.clip = function (src) { return this.clips[src] || (this.clips[src] = { j: [], bad: 0 }); };
  Store.prototype.idx = function (t) { return Math.max(0, Math.round(t * FPS)); };
  // nearest decoded picture for this moment, or null when this part has not been prepared yet
  Store.prototype.get = function (src, t) {
    var c = this.clips[src]; if (!c) return null; var i = this.idx(t), best = null;
    for (var o = 0; o <= 4 && !best; o++) best = this.dec.get(src + '#' + (i - o)) || this.dec.get(src + '#' + (i + o)) || null;
    var j = c.j[i] ? i : c.j[i - 1] ? i - 1 : c.j[i + 1] ? i + 1 : -1; if (j < 0 && !best) return null;
    if (j >= 0) this.load(src, j);
    return best;
  };
  Store.prototype.has = function (src, t) { var c = this.clips[src]; if (!c) return false; var i = this.idx(t); return !!(c.j[i] || c.j[i - 1] || c.j[i + 1]); };
  Store.prototype.load = function (src, i) {
    var self = this, key = src + '#' + i, c = this.clips[src], had = this.dec.get(key);
    if (had) { this.dec.delete(key); this.dec.set(key, had); return; }
    if (!c || !c.j[i] || c.j[i].ld) return; if (this.act >= 3) return;
    var rec = c.j[i]; rec.ld = 1; this.act++;
    var done = function () { rec.ld = 0; self.act--; };
    createImageBitmap(rec.b).then(function (bm) {
      var cv = self.pool.pop() || document.createElement('canvas'); if (cv.width !== bm.width || cv.height !== bm.height) { cv.width = bm.width; cv.height = bm.height; }
      cv.getContext('2d', { alpha: false }).drawImage(bm, 0, 0); if (bm.close) bm.close();
      self.dec.set(key, cv);
      while (self.dec.size > self.keep) { var k0 = self.dec.keys().next().value; self.pool.push(self.dec.get(k0)); self.dec.delete(k0); }
      done();
    }, function () { c.j[i] = undefined; self.bytes -= rec.b.size; done(); });   // the picture is gone from memory: it is made again
  };
  // first run of missing frames in a stretch of a clip
  Store.prototype.missing = function (src, a, b) {
    var c = this.clip(src); if (c.bad > 1) return null; var i0 = this.idx(a), i1 = this.idx(b), s = -1, e = -1;
    for (var i = i0; i <= i1; i++) { if (!c.j[i]) { if (s < 0) s = i; e = i; } else if (s >= 0) break; }
    return s < 0 ? null : [s, e];
  };
  Store.prototype.fill = function (src, file, asp, m, cancelled) {
    var self = this, c = this.clip(src), n = m[1] - m[0] + 1, W = asp >= 1 ? this.edge : Math.round(this.edge * asp), H = asp >= 1 ? Math.round(this.edge / asp) : this.edge; W += W % 2; H += H % 2;
    var got = 0, wait = [];
    return window.CutlineExport.render({
      segs: [{ clip: 0, start: 0, off: m[0] / FPS, len: n / FPS }], trans: ['none'], srcs: [src], blobs: [file || null], fps: FPS, W: W, H: H, isCancelled: cancelled,
      sink: function (k, cv) { var i = m[0] + k; got++; wait.push(new Promise(function (ok) { cv.toBlob(function (b) { if (b && !c.j[i]) { c.j[i] = { b: b }; self.bytes += b.size; } ok(); }, 'image/jpeg', 0.8); })); }
    }).then(function () { if (!got) c.bad++; }, function (e) { if (!(e && e.message === 'cancelled')) c.bad++; }).then(function () { return Promise.all(wait); });
  };
  Store.prototype.drop = function (src) {
    var c = this.clips[src], self = this; if (!c) return; c.j.forEach(function (r) { if (r) self.bytes -= r.b.size; }); delete this.clips[src];
    Array.from(this.dec.keys()).forEach(function (k) { if (k.indexOf(src + '#') === 0) { self.pool.push(self.dec.get(k)); self.dec.delete(k); } });
  };
  // forget clips that are no longer in the film when memory gets tight
  Store.prototype.trim = function (used) {
    if (this.bytes < this.max) return true; var self = this;
    Object.keys(this.clips).forEach(function (s) { if (!used[s]) { self.clips[s].j.forEach(function (r) { if (r) self.bytes -= r.b.size; }); delete self.clips[s]; } });
    return this.bytes < this.max;
  };
  window.CutlineScrub = { Store: Store, FPS: FPS };
})();
