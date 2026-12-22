// The part of the phone editor that touches pictures and sound: reading files, exact frames, the look of a clip, and the export.
// Everything happens on the phone. Files are read and written with Mediabunny (MPL-2.0, mediabunny.js) on top of the browser's own codecs.
import * as MB from './mediabunny.js';
const SR = 48000, COMMON = [23.976, 24, 25, 29.97, 30, 47.952, 48, 50, 59.94, 60, 119.88, 120, 240];

/* ---- files ---- */
const open = new Map();                                          // media id -> its tracks
export async function tracks(m) {
  if (open.has(m.id)) return open.get(m.id);
  const p = (async () => {
    const input = new MB.Input({ source: new MB.BlobSource(m.blob), formats: MB.ALL_FORMATS });
    const video = await input.getPrimaryVideoTrack().catch(() => null), audio = await input.getPrimaryAudioTrack().catch(() => null);
    return { input, video, audio, frames: video && new MB.VideoSampleSink(video) };
  })();
  open.set(m.id, p); p.catch(() => open.delete(m.id)); return p;
}
export function forget(id) { open.get(id)?.then(t => t.input.dispose()).catch(() => {}); open.delete(id); }
export async function probe(m) {
  const { input, video, audio } = await tracks(m);
  const sound = !!audio && await audio.canDecode().catch(() => false);
  if (!video) { if (!sound) throw Error('unreadable'); return { kind: 'audio', dur: await input.computeDuration([audio]), fps: 30, audio: true }; }
  if (!await video.canDecode()) throw Error('unreadable');
  const { averagePacketRate: r } = await video.computePacketStats(240), close = COMMON.reduce((a, b) => Math.abs(b - r) < Math.abs(a - r) ? b : a), near = Math.abs(close - r) / close < .004 && close, fps = near === 23.976 ? 24000 / 1001 : near === 29.97 ? 30000 / 1001 : near === 59.94 ? 60000 / 1001 : near || Math.max(1, Math.round(r * 100) / 100);
  return { kind: 'video', dur: Math.floor(await input.computeDuration([video]) * fps + .01) / fps, fps, w: await video.getDisplayWidth(), h: await video.getDisplayHeight(), audio: sound };
}
// the frame on screen at a moment of the file; the export picks its frames the same way
export async function frame(m, at) { const { frames } = await tracks(m); return await frames.getSample(at) || await frames.getSample(await (await tracks(m)).input.getFirstTimestamp()); }
export async function thumbs(m, each) {
  const { video } = await tracks(m), n = Math.min(60, Math.max(1, Math.ceil(m.dur))), k = 96 / Math.min(m.w, m.h), list = [];
  const sink = new MB.CanvasSink(video, { width: Math.round(m.w * k), height: Math.round(m.h * k), fit: 'fill', poolSize: 1 });
  const times = Array.from({ length: n }, (_, i) => (i + .5) * m.dur / n); let i = 0;
  for await (const c of sink.canvasesAtTimestamps(times)) { if (c) list.push([times[i], c.canvas.toDataURL ? c.canvas.toDataURL('image/jpeg', .7) : await blobUrl(c.canvas)]); i++; if (i % 4 === 0) each?.(list); }
  return list;
}
const blobUrl = async c => { const b = await c.convertToBlob({ type: 'image/jpeg', quality: .7 }); return new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(b); }); };
export async function peaks(m) {                                 // loudest value in every hundredth of a second, 0 to 255
  const { audio } = await tracks(m), out = new Uint8Array(Math.ceil(m.dur * 100) + 1); let n = 0;
  for await (const { buffer, timestamp } of new MB.AudioBufferSink(audio).buffers()) {
    const d = buffer.getChannelData(0), r = buffer.sampleRate;
    for (let i = 0; i < d.length; i += 4) { const k = Math.floor((timestamp + i / r) * 100), v = Math.min(255, Math.abs(d[i]) * 255); if (k >= 0 && k < out.length && v > out[k]) out[k] = v; }
    if (++n % 40 === 0) await new Promise(r => setTimeout(r));
  }
  return out;
}

/* ---- the look: place, mirror and colour. Preview and export use the same code ---- */
export function matrix(k = {}) {                                 // same maths as the Mac editor
  const L = [.2126, .7152, .0722], s = 1 + (k.s || 0) / 100, w = (k.w || 0) / 100 * .15, br = 1 + (k.b || 0) / 100 * .6, ct = 1 + (k.c || 0) / 100 * .6, W = [1 + w, 1 + w * .15, 1 - w];
  return { m: [0, 1, 2].flatMap(r => [0, 1, 2].map(c => ct * br * W[r] * ((1 - s) * L[c] + (r === c ? s : 0)))), o: .5 * (1 - ct) };
}
export class Painter {
  constructor(canvas) {
    this.out = canvas; this.flat = document.createElement('canvas'); this.pen = this.flat.getContext('2d', { alpha: false });
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.gl = null; }); canvas.addEventListener('webglcontextrestored', () => { this.setup(); this.colour(this.last); }); this.setup();
  }
  setup() {
    const gl = this.gl = this.out.getContext('webgl', { alpha: false, antialias: false, preserveDrawingBuffer: true }); if (!gl) return;
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; }, p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, 'attribute vec2 a;varying vec2 v;void main(){v=vec2(a.x+1.,1.-a.y)*.5;gl_Position=vec4(a,0.,1.);}'));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, 'precision highp float;varying vec2 v;uniform sampler2D t;uniform mat3 m;uniform float o;void main(){gl_FragColor=vec4(clamp(texture2D(t,v).rgb*m+o,0.,1.),1.);}'));
    gl.linkProgram(p); gl.useProgram(p); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(p, 'a'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); for (const q of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, q, gl.CLAMP_TO_EDGE); for (const q of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, q, gl.LINEAR);
    this.um = gl.getUniformLocation(p, 'm'); this.uo = gl.getUniformLocation(p, 'o');
  }
  size(w, h) { for (const c of [this.flat, this.out]) if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } }
  // put(pen, x, y, w, h) draws the picture; w and h are its natural size
  paint(put, w, h, clip, fill) {
    const { pen, flat: { width: W, height: H } } = this, k = (fill ? Math.max : Math.min)(W / w, H / h), dw = w * k, dh = h * k;
    pen.setTransform(1, 0, 0, 1, 0, 0); pen.fillStyle = '#000'; pen.fillRect(0, 0, W, H);
    pen.setTransform(clip?.fh ? -1 : 1, 0, 0, clip?.fv ? -1 : 1, clip?.fh ? W : 0, clip?.fv ? H : 0); put(pen, (W - dw) / 2, (H - dh) / 2, dw, dh); this.colour(clip);
  }
  colour(clip) {
    this.last = clip; const gl = this.gl; if (!gl) return; const { m, o } = matrix(clip?.k);
    gl.viewport(0, 0, this.out.width, this.out.height); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, this.flat); gl.uniformMatrix3fv(this.um, false, m); gl.uniform1f(this.uo, o); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  clear() { this.pen.setTransform(1, 0, 0, 1, 0, 0); this.pen.fillStyle = '#000'; this.pen.fillRect(0, 0, this.flat.width, this.flat.height); this.colour(null); }
}

/* ---- sound: read in small pieces, so a long video never fills the memory ---- */
class Reader {                                                   // one stretch of a file as 48 kHz stereo
  constructor(track, from, to) { this.it = new MB.AudioBufferSink(track).buffers(from, to); this.from = from; this.rate = 0; this.base = 0; this.len = 0; this.d = [new Float32Array(0), new Float32Array(0)]; this.done = false; }
  async need(upTo) {
    while (!this.done && (!this.rate || this.base + this.len < upTo)) {
      const { value, done } = await this.it.next(); if (done) { this.done = true; break; }
      const { buffer: b, timestamp } = value; this.rate ||= b.sampleRate; const end = this.base + this.len; let pos = Math.round((timestamp - this.from) * this.rate);
      if (Math.abs(pos - end) <= this.rate * .002 && end) pos = end;
      const skip = Math.max(0, end - pos), gap = Math.max(0, pos - end), n = b.length - skip; if (n <= 0) continue;
      const size = this.len + gap + n; if (size > this.d[0].length) this.d = this.d.map(o => { const x = new Float32Array(size * 2); x.set(o.subarray(0, this.len)); return x; });
      for (let c = 0; c < 2; c++) { this.d[c].fill(0, this.len, this.len + gap); this.d[c].set(b.getChannelData(Math.min(c, b.numberOfChannels - 1)).subarray(skip), this.len + gap); }
      this.len = size;
    }
  }
  drop(before) { const n = Math.min(this.len, Math.floor(before) - this.base); if (n < SR) return; for (const o of this.d) o.copyWithin(0, n, this.len); this.base += n; this.len -= n; }
  async pull(start, n) {                                         // n samples from a 48 kHz position
    if (!this.rate) await this.need(1); const r = (this.rate || SR) / SR; await this.need(Math.ceil((start + n) * r) + 3);
    const out = [new Float32Array(n), new Float32Array(n)], { base, len } = this;
    for (let c = 0; c < 2; c++) { const s = this.d[c], o = out[c];
      if (r === 1) for (let i = 0, j = start - base; i < n; i++, j++) o[i] = j >= 0 && j < len ? s[j] : 0;
      else for (let i = 0; i < n; i++) { const p = (start + i) * r - base, j = Math.floor(p), f = p - j, g = q => q >= 0 && q < len ? s[q] : 0, a = g(j - 1), b = g(j), e = g(j + 1), h = g(j + 2); o[i] = b + .5 * f * (e - a + f * (2 * a - 5 * b + 4 * e - h + f * (3 * (b - e) + h - a))); } }
    return out;
  }
  close() { this.it.return?.(); }
}
const N = 2048, HOP = 1024, SEEK = 512, WIN = Float32Array.from({ length: N }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / N));
class Piece {                                                    // a clip's sound at its own speed, volume and fades. Speed keeps the pitch
  constructor(track, c, from, dur, skip, join) { Object.assign(this, { r: new Reader(track, c.in + skip * c.speed, c.out), c, join, from: Math.round((from + skip) * SR), skip: Math.round(skip * SR), all: Math.round(dur * SR), len: Math.round((dur - skip) * SR), at: 0, k: 0, prev: 0, tail: null, ready: [[], []], have: 0 }); }
  async stretch() {
    const ideal = Math.round(this.k * HOP * this.c.speed); let pos = ideal;
    if (this.k) {
      const lo = Math.max(0, ideal - SEEK), want = await this.r.pull(this.prev + HOP, HOP), area = await this.r.pull(lo, HOP + 2 * SEEK); let best = -Infinity;
      for (let d = 0; d <= 2 * SEEK; d += 4) { let sum = 0, e = 1e-6; for (let i = 0; i < HOP; i += 4) { const a = area[0][d + i] + area[1][d + i]; sum += a * (want[0][i] + want[1][i]); e += a * a; } const v = sum / Math.sqrt(e); if (v > best) { best = v; pos = lo + d; } }
    }
    const x = await this.r.pull(pos, N), out = [new Float32Array(HOP), new Float32Array(HOP)], tail = [new Float32Array(HOP), new Float32Array(HOP)];
    for (let c = 0; c < 2; c++) for (let i = 0; i < HOP; i++) { out[c][i] = this.k ? this.tail[c][i] + x[c][i] * WIN[i] : x[c][i]; tail[c][i] = x[c][i + HOP] * WIN[i + HOP]; }
    this.tail = tail; this.prev = pos; this.k++; this.r.drop((Math.min(pos + HOP, ideal) - SEEK * 2) * (this.r.rate || SR) / SR); this.ready[0].push(out[0]); this.ready[1].push(out[1]); this.have += HOP;
  }
  async read(n) {
    if (this.c.speed === 1) { const o = await this.r.pull(this.at, n); this.r.drop((this.at + n - 8) * (this.r.rate || SR) / SR); return o; }
    while (this.have < n) await this.stretch();
    return this.ready.map((q, ch) => { const o = new Float32Array(n); let i = 0; while (i < n) { const a = q[0], m = Math.min(a.length, n - i); o.set(a.subarray(0, m), i); i += m; if (m === a.length) q.shift(); else q[0] = a.subarray(m); } if (ch) this.have -= n; return o; });
  }
  async mix(into, t0) {                                          // add this piece to a block that begins at sample t0
    const a = Math.max(0, this.from - t0), b = Math.min(into[0].length, this.from + this.len - t0); if (b <= a) return;
    const x = await this.read(b - a), { vol, fi, fo } = this.c, soft = SR * .003, I = Math.max(this.join[0] ? 0 : soft, (fi || 0) * SR), O = Math.max(this.join[1] ? 0 : soft, (fo || 0) * SR);   // 3 ms at a cut, so it never clicks
    for (let i = a, j = 0; i < b; i++, j++) { const p = this.skip + this.at + j; let g = vol; if (I && p < I) g *= p / I; if (O && p > this.all - O) g *= Math.max(0, (this.all - p) / O); into[0][i] += x[0][j] * g; into[1][i] += x[1][j] * g; }
    this.at += b - a;
  }
}
export const len = c => (c.out - c.in) / c.speed;
export const joined = (x, y, m) => !!x && !!y && x.m === y.m && x.speed === y.speed && Math.abs(y.in - x.out) < .5 / m.fps;
// everything that sounds, mixed from any moment of the project. The preview and the export both listen to this
export class Mixer {
  constructor({ clips, sounds, media, from = 0 }) {
    this.pieces = []; this.at = 0; this.gain = 1; let s = 0; const add = (m, c, at, join) => { const d = len(c); if (at + d <= from + 1e-4) return; const skip = Math.max(0, from - at); this.pieces.push(tracks(m).then(t => new Piece(t.audio, c, at - from, d, skip, join))); };
    clips.forEach((c, i) => { const m = media.get(c.m), near = o => joined(...(o < i ? [clips[o], c] : [c, clips[o]]), m) && !clips[o].det && clips[o].vol === c.vol; if (m.audio && !c.det && c.vol > 0) add(m, c, s, [near(i - 1), near(i + 1)]); s += len(c); }); this.end = s;
    for (const c of sounds) if (c.vol > 0 && c.at < s) add(media.get(c.m), c, c.at, [false, false]);
  }
  async block(n) {
    const b = [new Float32Array(n), new Float32Array(n)]; for (const p of await Promise.all(this.pieces)) await p.mix(b, this.at); this.at += n; let gain = this.gain;
    for (let i = 0; i < n; i++) { const k = Math.max(Math.abs(b[0][i]), Math.abs(b[1][i])) * gain; if (k > .97) gain *= .97 / k; else gain += (1 - gain) / 2400; b[0][i] *= gain; b[1][i] *= gain; }      // only peaks that would distort are held back
    this.gain = gain; const buf = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: SR }); buf.copyToChannel(b[0], 0); buf.copyToChannel(b[1], 1); return buf;
  }
  close() { for (const p of this.pieces) p.then(x => x.r.close()).catch(() => {}); }
}

/* ---- export ---- */
export async function support() { try { return { video: await MB.canEncodeVideo('avc', { width: 1080, height: 1920, bitrate: 16e6 }), audio: await MB.canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: SR }) }; } catch { return { video: false, audio: false }; } }
export async function render({ clips, sounds, media, fill, W, H, fps, bitrate, name, onProgress, signal }) {
  const total = clips.reduce((n, c) => n + len(c), 0), frames = Math.max(1, Math.round(total * fps)), stop = () => { if (signal?.aborted) throw new DOMException('Stopped', 'AbortError'); };
  if (!await MB.canEncodeVideo('avc', { width: W, height: H, bitrate })) throw Error(`This phone cannot make a video of ${W} × ${H}.`);
  // written to the phone's storage as it goes; kept in memory only where that is not possible
  let dir, handle, target;
  try { dir = await navigator.storage.getDirectory(); for await (const k of dir.keys()) if (k.startsWith('out-')) await dir.removeEntry(k).catch(() => {}); handle = await dir.getFileHandle('out-' + Date.now() + '.mp4', { create: true }); target = new MB.StreamTarget(await handle.createWritable(), { chunked: true }); }
  catch { handle = null; target = new MB.BufferTarget(); }
  const out = new MB.Output({ format: new MB.Mp4OutputFormat({ fastStart: handle ? false : 'in-memory' }), target });
  const painter = new Painter(document.createElement('canvas')); painter.size(W, H); painter.clear(); if (!painter.gl) throw Error('The picture could not be prepared. Close other apps and try again.');
  const video = new MB.CanvasSource(painter.out, { codec: 'avc', bitrate, keyFrameInterval: 1, latencyMode: 'quality' }), mix = new Mixer({ clips, sounds, media });
  const audio = new MB.AudioBufferSource({ codec: 'aac', bitrate: 192e3 });
  out.addVideoTrack(video, { frameRate: fps }); out.addAudioTrack(audio); out.setMetadataTags({ title: name });
  try {
    await out.start(); const samples = Math.round(frames / fps * SR);
    const soundUpTo = async s => { while (mix.at < Math.min(samples, s)) { await audio.add(await mix.block(Math.min(SR / 2, samples - mix.at))); stop(); } };
    let n = 0, start = 0;
    for (const c of clips) {
      const m = media.get(c.m), end = start + len(c), last = c === clips.at(-1) ? frames : Math.min(frames, Math.round(end * fps)), first = n, half = .5 / m.fps;
      // the middle of each frame is looked up, so rounding can never land on the neighbour
      const times = function* () { for (let f = first; f < last; f++) yield Math.min(c.out - half, Math.max(c.in + half * .5, c.in + ((f + .5) / fps - start) * c.speed)); };
      const it = (await tracks(m)).frames.samplesAtTimestamps(times());
      try { for await (const s of it) { stop(); if (s) { painter.paint((p, x, y, w, h) => s.draw(p, x, y, w, h), s.displayWidth, s.displayHeight, c, fill); s.close(); } await video.add(n / fps, 1 / fps); n++; if (n % Math.ceil(fps / 2) === 0) await soundUpTo(n / fps * SR); onProgress?.(n / frames, painter.out); } } finally { it.return?.(); }
      start = end;
    }
    await soundUpTo(samples); await out.finalize();
  } catch (e) { await out.cancel().catch(() => {}); if (handle) await dir.removeEntry(handle.name).catch(() => {}); throw signal?.aborted ? new DOMException('Stopped', 'AbortError') : e; } finally { mix.close(); painter.gl?.getExtension('WEBGL_lose_context')?.loseContext(); }
  const body = handle ? await handle.getFile() : new Blob([target.buffer]);
  return { file: new File([body], name + '.mp4', { type: 'video/mp4' }), key: handle?.name, frames, secs: frames / fps };
}
