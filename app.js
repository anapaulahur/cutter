import * as E from './engine.js';
const VERSION = 1;                                               // deploy.sh raises it
const $ = id => document.getElementById(id), len = E.len, uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const icon = d => `<svg viewBox="0 0 24 24">${d}</svg>`;

/* ================= what is kept on the phone ================= */
const db = () => new Promise((ok, no) => { const r = indexedDB.open('cutter', 1); r.onupgradeneeded = () => { for (const s of ['media', 'extra', 'projects']) r.result.createObjectStore(s, { keyPath: 'id' }); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const store = async (name, mode, fn) => { const d = await db(); return new Promise((ok, no) => { const t = d.transaction(name, mode), r = fn(t.objectStore(name)); t.oncomplete = () => { d.close(); ok(r?.result); }; t.onerror = t.onabort = () => { d.close(); no(t.error); }; }); };
const get = (n, id) => store(n, 'readonly', s => s.get(id)), all = n => store(n, 'readonly', s => s.getAll()), put = (n, v) => store(n, 'readwrite', s => s.put(v)), del = (n, id) => store(n, 'readwrite', s => s.delete(id));

/* ================= messages ================= */
let toastT, back = null, forget = null;
function toast(text, undo, done) {
  clearTimeout(toastT); forget?.(); back = undo || null; forget = done || null; const [s, b] = $('toast').children; s.textContent = text; b.hidden = !undo; $('toast').hidden = false;
  toastT = setTimeout(() => { $('toast').hidden = true; const f = forget; back = forget = null; f?.(); }, undo ? 7000 : 3200);
}
$('toast').children[1].onclick = () => { clearTimeout(toastT); $('toast').hidden = true; const b = back; back = forget = null; b?.(); };

/* ================= projects ================= */
let doc = null;                                                  // { id, name, updated, ratio, fill, clips, sounds, cover }
const media = new Map();                                         // the files used by the open project: { id, name, blob, url, dur, fps, w, h, audio, thumbs, peaks }
const total = () => doc.clips.reduce((n, c) => n + len(c), 0);
const clock = (t, f) => { t = Math.max(0, t + 1e-6); const m = Math.floor(t / 60), s = t - m * 60; return f ? `${m}:${(Math.floor(s * 100) / 100).toFixed(2).padStart(5, '0')}` : `${m}:${String(Math.floor(s)).padStart(2, '0')}`; };
let slid = null;
function slide(li, row, name, wipe) {                            // swipe left: a little shows Delete, all the way deletes
  const b = document.createElement('button'); b.className = 'wipe'; b.textContent = 'Delete'; b.tabIndex = -1; b.setAttribute('aria-label', 'Delete ' + name); b.onclick = () => { slid = null; wipe(); }; li.append(b, row);
  let x0 = null, y0 = 0, from = 0, x = 0, going = false, moved = false;
  function to(v) { x = v; row.style.transform = v ? `translateX(${v}px)` : ''; if (v) li.classList.add('swiped'); else setTimeout(() => { if (!x) li.classList.remove('swiped'); }, 230); } to.row = row;
  row.addEventListener('pointerdown', e => { if (e.button) return; moved = false; if (slid && !slid.row.isConnected) slid = null; if (slid && slid !== to) { slid(0); slid = null; moved = true; return; } x0 = e.clientX; y0 = e.clientY; from = x; going = false; });
  row.addEventListener('pointermove', e => { if (x0 === null) return; const dx = e.clientX - x0; if (!going) { if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(e.clientY - y0)) return; going = moved = true; row.setPointerCapture(e.pointerId); row.classList.add('drag'); } to(Math.min(0, from + dx)); });
  const end = e => { if (x0 === null) return; x0 = null; row.classList.remove('drag'); if (!going) { if (x && e.type === 'pointerup') { moved = true; to(0); slid = null; } return; } if (e.type === 'pointerup' && x < -li.clientWidth * .6) { to(-li.clientWidth); slid = null; setTimeout(wipe, 180); } else if (x < -44) { to(-96); slid = to; } else { to(0); slid = null; } };
  row.addEventListener('pointerup', end); row.addEventListener('pointercancel', end); row.addEventListener('click', e => { if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; } }, true);
}
async function home() {
  let rows = []; try { rows = (await all('projects')).filter(p => !p.gone).sort((a, b) => b.updated - a.updated); } catch { $('note').textContent = 'This browser does not let the app keep projects. Open it in Safari, outside a private tab.'; }
  $('empty').hidden = !!rows.length;
  $('list').replaceChildren(...rows.map(p => { const li = document.createElement('li'), r = document.createElement('button'), c = document.createElement('span'), d = document.createElement('span'), b = document.createElement('b'), i = document.createElement('i');
    r.className = 'row'; c.className = 'cover'; if (p.cover) c.style.backgroundImage = `url(${p.cover})`; b.textContent = p.name; i.textContent = `${clock(p.clips.reduce((n, c) => n + len(c), 0))} · ${new Date(p.updated).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`; d.append(b, i); r.append(c, d); r.onclick = () => openProject(p.id);
    slide(li, r, p.name, async () => { await put('projects', { ...p, gone: true }); home(); toast('Project deleted', async () => { await put('projects', p); home(); }, () => erase(p.id)); }); return li; }));
}
async function erase(id) { await del('projects', id); await tidy(); }
async function tidy() {                                          // files no project uses any more leave the phone
  const used = new Set((await all('projects')).flatMap(p => [...p.clips, ...p.sounds, ...(p.keep || []).map(m => ({ m }))].map(c => c.m)));
  if (doc) for (const id of media.keys()) used.add(id);
  for (const id of await store('media', 'readonly', s => s.getAllKeys())) if (!used.has(id)) { await del('media', id); await del('extra', id); }
}
let saveT, unsaved = false;
function save(now) {
  if (!doc) return; clearTimeout(saveT); const d = doc;
  const go = async () => { try { await put('projects', JSON.parse(JSON.stringify(d))); if (unsaved) unsaved = false; } catch { if (!unsaved) toast('Not saved: this phone is full'); unsaved = true; } };
  if (now) return go(); saveT = setTimeout(go, 250);
}
async function openProject(id) {
  const p = await get('projects', id); if (!p) return; const lost = [];
  for (const mid of new Set([...p.clips, ...p.sounds].map(c => c.m))) { const m = await get('media', mid).catch(() => null), x = m && await get('extra', mid).catch(() => null); if (m) add({ ...m, thumbs: x?.thumbs || [], peaks: x?.peaks }); else lost.push(mid); }
  p.clips = p.clips.filter(c => !lost.includes(c.m)); p.sounds = p.sounds.filter(c => !lost.includes(c.m)); start(p); if (lost.length) toast('Some videos of this project are no longer on the phone');
}
const add = m => { m.url = URL.createObjectURL(m.blob); media.set(m.id, m); if (!m.thumbs?.length && m.kind === 'video' || m.audio && !m.peaks) prepare(m); return m; };
function start(p) {
  doc = p; past = [snap()]; pos = 0; t = view = 0; sel.clear(); multi = false; pps = 0; $('home').hidden = $('foot').hidden = true; $('edit').hidden = false; layout(); refresh(); show();
}
async function leave() { pause(); shut(); if (doc) { if (doc.clips[0]) doc.cover = coverOf(); await save(true); } for (const m of media.values()) { E.forget(m.id); URL.revokeObjectURL(m.url); } players.forEach(p => { p.el.removeAttribute('src'); p.el.load(); p.m = p.c = null; }); media.clear(); doc = null; $('edit').hidden = true; $('home').hidden = $('foot').hidden = false; await home(); if (!back) tidy().catch(() => {}); }
const coverOf = () => { const c = doc.clips[0], th = media.get(c.m)?.thumbs || []; return th.reduce((a, b) => !a || Math.abs(b[0] - c.in) < Math.abs(a[0] - c.in) ? b : a, null)?.[1] || doc.cover || ''; };
$('back').onclick = leave;

/* ---- undo ---- */
let past = [], pos = 0; const snap = () => JSON.stringify([doc.clips, doc.sounds, doc.ratio, doc.fill]);
function commit() { const s = snap(); if (s === past[pos]) return refresh(); past = past.slice(Math.max(0, pos - 150), pos + 1); past.push(s); pos = past.length - 1; doc.updated = Date.now(); doc.keep = [...media.keys()]; save(); refresh(); show(); }
function go(n) { if (!past[pos + n]) return; pause(); pos += n; [doc.clips, doc.sounds, doc.ratio, doc.fill] = JSON.parse(past[pos]); for (const id of [...sel]) if (!find(id)) sel.delete(id); doc.updated = Date.now(); save(); shut(); t = Math.min(t, total()); layout(); refresh(); show(); }
$('undo').onclick = () => go(-1); $('redo').onclick = () => go(1);

/* ================= adding files ================= */
const work = []; let working = false;
async function prepare(m) {                                      // small pictures and sound waves, one file at a time, never while exporting
  work.push(m); if (working) return; working = true;
  while (work.length) { const m = work.shift(); await idle(); if (!media.has(m.id)) continue;
    try { if (m.kind === 'video' && !m.thumbs.length) m.thumbs = await E.thumbs(m, l => { m.thumbs = l; draw(); }); } catch {}
    try { if (m.audio && !m.peaks) m.peaks = await E.peaks(m); } catch {}
    draw(); if (media.has(m.id)) put('extra', { id: m.id, thumbs: m.thumbs, peaks: m.peaks }).catch(() => {}); }
  working = false;
}
const idle = async () => { while (playing || job) await new Promise(r => setTimeout(r, 300)); };
async function bring(files, kind) {
  if (!files.length) return; const list = [...files]; navigator.storage?.persist?.().catch(() => {});
  if (!doc) start({ id: uid('p'), name: list[0].name.replace(/\.\w+$/, '').slice(0, 60) || 'New project', updated: Date.now(), ratio: 'source', fill: false, clips: [], sounds: [] });
  let full = false, bad = [], where = place(), at = t, last; $('toast').hidden = true;
  for (const [n, f] of list.entries()) {
    busy(list.length > 1 ? `Adding ${n + 1} of ${list.length}` : 'Adding');
    const m = { id: uid('m'), name: f.name, blob: f, thumbs: [] };
    try { Object.assign(m, await E.probe(m)); } catch { bad.push(f.name); E.forget(m.id); continue; }
    if (kind === 'video' && m.kind === 'audio' || kind === 'audio' && !m.audio) { bad.push(f.name); E.forget(m.id); continue; }
    const { url, thumbs, peaks, ...keep } = m; try { await put('media', keep); } catch { full = true; }
    add(m); const c = { id: uid('c'), m: m.id, in: 0, out: m.dur, speed: 1, vol: 1, fi: 0, fo: 0 }; last = m;
    if (kind === 'audio') { doc.sounds.push({ ...c, at }); sel.clear(); sel.add(c.id); } else { doc.clips.splice(where++, 0, { ...c, fh: false, fv: false, k: { b: 0, c: 0, s: 0, w: 0 } }); if (n === 0) t = starts()[where - 1]; }
    layout(); commit();
  }
  busy(''); if (!doc.clips.length && !doc.sounds.length && past.length === 1) { const d = doc; await leave(); await erase(d.id); }
  if (full) toast('Added, but this phone has no room to keep it. Export before you close the app'); else if (bad.length) toast(`Could not read ${bad.length > 1 ? bad.length + ' files' : bad[0]}`); else if (last?.w) toast(`Added at ${last.w} × ${last.h}`);
}
const busy = s => { if (s) { clearTimeout(toastT); $('toast').hidden = false; $('toast').children[0].textContent = s + '…'; $('toast').children[1].hidden = true; } else $('toast').hidden = true; };
for (const [id, kind] of [['pickV', 'video'], ['pickA', 'audio']]) $(id).onchange = async e => { const f = [...e.target.files]; e.target.value = ''; await bring(f, kind); };
const choose = id => { pause(); $(id).click(); };
$('new').onclick = () => { doc = null; choose('pickV'); }; $('more').onclick = () => choose('pickV');
function place() { let s = 0; for (let i = 0; i < doc.clips.length; i++) { const d = len(doc.clips[i]); if (t < s + d / 2) return i; s += d; } return doc.clips.length; }

/* ================= where things are ================= */
let t = 0, view = 0, pps = 0, multi = false; const sel = new Set();
const starts = () => { let s = 0; return doc.clips.map(c => { const a = s; s += len(c); return a; }); };
const fps = () => media.get(doc.clips[0]?.m)?.fps || 30, mfps = c => media.get(c.m)?.fps || 30;
const toFrame = (v, f) => Math.round(v * f) / f, find = id => doc.clips.find(c => c.id === id) || doc.sounds.find(c => c.id === id);
function locate(at) { const st = starts(); let i = st.length - 1; while (i > 0 && at < st[i] - 1e-6) i--; const c = doc.clips[i]; return c && { i, c, start: st[i], src: clamp(c.in + (at - st[i]) * c.speed, c.in, c.out - .5 / mfps(c)) }; }
const dims = () => { const f = media.get(doc.clips[0]?.m); return { source: [f?.w || 1080, f?.h || 1920], '9:16': [1080, 1920], '4:5': [1080, 1350], '1:1': [1080, 1080], '16:9': [1920, 1080] }[doc.ratio]; };

/* ================= preview ================= */
const painter = new E.Painter($('view'));
function layout() {
  if (!doc) return; const box = $('screen').getBoundingClientRect(), [w, h] = dims(), k = Math.min(box.width / w, (box.height - 8) / h), d = Math.min(3, devicePixelRatio || 1); if (k <= 0) return;
  $('view').style.width = w * k + 'px'; $('view').style.height = h * k + 'px'; const W = Math.round(w * k * d), H = Math.round(h * k * d); if ($('view').width !== W || $('view').height !== H) painter.size(W, H);
  const l = $('line').getBoundingClientRect(); tl.width = Math.round(l.width * d); tl.height = Math.round(l.height * d); draw();
}
addEventListener('resize', () => { layout(); if (doc && !playing) show(); });
let showing = false, again = false;
async function show() {                                          // a paused picture is the exact frame the export will use
  if (!doc || playing) return; if (showing) { again = true; return; } showing = true;
  do { again = false; const edge = trimming, at = edge ? { c: edge.c, src: edge.src } : locate(t); if (!at) { painter.clear(); break; } const m = media.get(at.c.m);
    try { const s = await E.frame(m, at.src + .5 / m.fps * (at.src + .6 / m.fps < m.dur ? 1 : 0)); if (s) { if (!playing && doc) painter.paint((p, x, y, w, h) => s.draw(p, x, y, w, h), s.displayWidth, s.displayHeight, at.c, doc.fill); s.close(); } } catch {}
  } while (again && doc && !playing); showing = false; clearTimeout(warmT); warmT = setTimeout(warm, 160);
}
let warmT;

/* ---- playing. The sound is mixed here, by the same code as the export, and keeps the time; the pictures follow it.
   Two silent video players take turns, so the next clip is already moving when the cut comes. (A video with its own sound makes Safari stop for a moment each time it starts.) ---- */
let ctx = null, playing = false, a = 0, ci = 0, raf = 0, rolling = false, late = .08, run1 = 0, zero = null, from = 0, mixer = null, queue = [], tuned = 0;
const player = () => { const el = document.createElement('video'); el.muted = el.defaultMuted = el.playsInline = true; el.setAttribute('playsinline', ''); el.setAttribute('muted', ''); el.preload = 'auto'; el.disablePictureInPicture = true; $('screen').prepend(el); return { el, m: null, c: null }; };
const players = [player(), player()], rate = (p, r) => { if (Math.abs(p.el.playbackRate - r) > .004) p.el.playbackRate = r; };
function cue(p, c, src) { const m = media.get(c.m); if (p.m !== m.id) { p.m = m.id; p.el.src = m.url; } p.c = c; rate(p, c.speed); if (Math.abs(p.el.currentTime - src) > .004) p.el.currentTime = src; }
const same = (x, y) => E.joined(x, y, media.get(x?.m)), lead = c => Math.min(.3, c.in / c.speed);
function warm() { if (!doc || playing) return; const at = locate(t); if (!at) return; cue(players[a], at.c, at.src); ready(at.i); }
function ready(i) { rolling = false; let j = i + 1; while (same(doc.clips[j - 1], doc.clips[j])) j++; const c = doc.clips[j]; if (c) cue(players[1 - a], c, c.in - lead(c) * c.speed); }
function play() {
  if (playing || !total()) return; if (t >= total() - .5 / fps()) t = 0;
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; ctx ||= new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }); ctx.resume().catch(() => {}); } catch {}
  const at = locate(t), me = ++run1; ci = at.i; from = t; zero = null; playing = true; clearTimeout(warmT); cue(players[a], at.c, at.src); ready(ci);
  players[a].el.play().catch(e => { if (e.name !== 'AbortError' && me === run1) { pause(); toast('Tap play once more'); } }); awake(true); button(); sound(me); raf = requestAnimationFrame(tick);
}
async function sound(me) {                                       // pieces of half a second, always about a second ahead
  const mix = mixer = new E.Mixer({ clips: doc.clips, sounds: doc.sounds, media, from }), live = () => me === run1 && playing; let first = null;
  try { first = await mix.block(12000); } catch { mix.pieces = []; }
  for (let i = 0; i < 25 && live() && ctx?.state !== 'running'; i++) await new Promise(r => setTimeout(r, 20));
  const p = players[a], src = p.el.currentTime; for (let i = 0; i < 25 && live() && p === players[a] && p.el.currentTime <= src + .001 && p.el.currentTime < locate(from).src + .02; i++) await new Promise(r => setTimeout(r, 12));      // both start together
  if (!live()) return mix.close(); const heard = ctx?.state === 'running' && first; zero = heard ? { at: ctx.currentTime + .05, ctx: true } : { at: performance.now() / 1000 }; if (!heard) return mix.close();
  let at = zero.at; const say = b => { const s = ctx.createBufferSource(); s.buffer = b; s.connect(ctx.destination); s.start(Math.max(at, ctx.currentTime)); at += b.duration; queue.push(s); s.onended = () => { queue = queue.filter(x => x !== s); }; }; say(first);
  try { while (live() && mix.at / 48000 < mix.end - from + .1) { if (at - ctx.currentTime > 1.2) { await new Promise(r => setTimeout(r, 120)); continue; } const b = await mix.block(24000); if (live()) say(b); } } catch {} mix.close();
}
const heardAt = () => zero ? Math.max(0, zero.ctx ? ctx.currentTime - zero.at - Math.min(.3, ctx.outputLatency || 0) : performance.now() / 1000 - zero.at) : 0;
function tick() {
  if (!playing || !doc) return; raf = requestAnimationFrame(tick); const st = starts(), end = total(), now = from + heardAt(); if (zero?.ctx && ctx.state !== 'running') return pause();
  if (now >= end - .001) { t = end; return pause(); }
  while (ci < doc.clips.length - 1 && now >= st[ci + 1] - .001) { const join = same(doc.clips[ci], doc.clips[ci + 1]); ci++; if (join) players[a].c = doc.clips[ci]; else { players[a].el.pause(); a = 1 - a; const p = players[a], c = doc.clips[ci]; if (p.c !== c) cue(p, c, c.in); p.el.play().catch(() => {}); ready(ci); } }
  const c = doc.clips[ci], p = players[a], next = doc.clips[ci + 1]; t = view = now; draw(); clockNow();
  if (next && !same(c, next) && !rolling && st[ci + 1] - now <= lead(next) + late) roll(players[1 - a]);
  if (p.el.seeking || p.el.readyState < 2) return; const off = c.in + (now - st[ci]) * c.speed - p.el.currentTime;      // how far the picture is behind the sound, in the file's own time
  if (zero) { if (p.el.paused && !p.el.ended) p.el.play().catch(() => {}); if (Math.abs(off) > .5 * Math.max(1, c.speed)) p.el.currentTime = Math.min(c.out, c.in + (now - st[ci] + .1) * c.speed); else if (performance.now() - tuned > 200) { tuned = performance.now(); const o = off / c.speed; if (Math.abs(o) > .045) rate(p, c.speed * clamp(1 + o * 2, .8, 1.25)); else if (Math.abs(o) < .02) rate(p, c.speed); } }
  if (p.el.currentTime < c.out + .5 / mfps(c)) painter.paint((g, x, y, w, h) => g.drawImage(p.el, x, y, w, h), p.el.videoWidth, p.el.videoHeight, c, doc.fill);
}
function roll(q) { rolling = true; const t0 = performance.now(), at = q.el.currentTime; q.el.play().then(() => { const see = () => { if (!playing) return; if (q.el.currentTime > at + .001) late = clamp(late * .6 + .4 * ((performance.now() - t0) / 1000 - (q.el.currentTime - at) / q.el.playbackRate), .02, .3); else requestAnimationFrame(see); }; see(); }).catch(() => {}); }
function pause() { if (!playing) return; playing = false; rolling = false; run1++; cancelAnimationFrame(raf); for (const s of queue) try { s.onended = null; s.stop(); } catch {} queue = []; for (const p of players) p.el.pause(); awake(false); if (doc) { t = view = clamp(toFrame(t, fps()), 0, total()); button(); draw(); clockNow(); show(); } }
let lock = null; async function awake(on) { try { if (on) lock ||= await navigator.wakeLock?.request('screen'); else { await lock?.release(); lock = null; } } catch {} }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { pause(); save(true); lock = null; } else { update(); if (doc) { layout(); show(); } if (job) awake(true); } }); addEventListener('pagehide', () => save(true));
$('go').onclick = () => playing ? pause() : play(); $('view').onclick = () => playing ? pause() : play();
const step = n => { pause(); seek(toFrame(t, fps()) + n / fps()); }; $('prev').onclick = () => step(-1); $('next').onclick = () => step(1);
for (const [id, n] of [['prev', -1], ['next', 1]]) { let h; const b = $(id), off = () => { clearTimeout(h); clearInterval(h); }; b.addEventListener('pointerdown', () => { h = setTimeout(() => { h = setInterval(() => step(n), 90); }, 400); }); for (const e of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(e, off); }
function seek(v) { stopGlide(); t = view = clamp(toFrame(v, fps()), 0, total()); draw(); clockNow(); show(); }
const button = () => { $('go').innerHTML = icon(playing ? '<path d="M7.500 5.500v13M16.500 5.500v13" stroke-width="3.600"/>' : '<path d="M8 5l11 7-11 7z"/>'); $('go').setAttribute('aria-label', playing ? 'Pause' : 'Play'); };
const clockNow = () => { const h = `<b>${clock(t, true)}</b> <span>/ ${clock(total(), true)}</span>`; if ($('time').innerHTML !== h) $('time').innerHTML = h; };

/* ================= timeline ================= */
const tl = $('tl'), pen = tl.getContext('2d'), VY = 34, VH = 62, AY = VY + VH + 10, AH = 32, AG = 5; let queued = false, trimming = null, lift = null, down = 0; const pics = new Map();
const width = () => tl.clientWidth, X = at => width() / 2 + (at - view) * pps, T = x => view + (x - width() / 2) / pps;
const lanes = () => { const ends = []; return new Map([...doc.sounds].sort((a, b) => a.at - b.at).map(s => { let i = ends.findIndex(e => e <= s.at + 1e-6); if (i < 0) i = ends.length; ends[i] = s.at + len(s); return [s.id, i]; })); };
function pic(src) { let i = pics.get(src); if (!i) { i = new Image(); i.onload = draw; i.src = src; pics.set(src, i); if (pics.size > 600) pics.delete(pics.keys().next().value); } return i.complete && i.naturalWidth ? i : null; }
const draw = () => { if (!queued) { queued = true; requestAnimationFrame(paint); } };
function paint() {
  queued = false; if (!doc) return; const d = tl.width / (width() || 1), W = width(), H = tl.clientHeight; if (!W) return; if (!pps) pps = clamp(W * .8 / Math.max(1, total()), 14, 90);
  const g = pen; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H); const st = starts(), F = fps(), end = total();
  // ruler: seconds, and single frames once there is room for them
  g.font = '11px Helvetica Neue, Helvetica, Arial, sans-serif'; g.textBaseline = 'middle'; const steps = [1 / F, 2 / F, 5 / F, 10 / F, .5, 1, 2, 5, 10, 15, 30, 60, 120, 300], big = steps.find(s => s * pps >= 62) || 600, small = big <= 5 / F + 1e-6 ? 1 / F : big / 5;
  for (let k = Math.max(0, Math.floor(T(0) / small)); k * small <= T(W); k++) { const x = X(k * small), main = Math.abs(k * small / big - Math.round(k * small / big)) < 1e-3; g.fillStyle = main ? 'rgba(255,255,255,.62)' : 'rgba(255,255,255,.22)'; g.fillRect(x - .5, main ? 20 : 23, 1, main ? 8 : 5); if (main) { const v = k * small, f = Math.round((v % 1) * F); g.fillText(big === .5 && f % F ? clock(v) + '.5' : big < .5 && f % F ? f + 'f' : clock(v), x + 4, 13); } }
  const round = (x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, Math.min(r, w / 2)); };
  const wave = (c, x, y, w, h, colour) => { const m = media.get(c.m); if (!m.peaks || c.det) return; g.fillStyle = colour; const a = Math.max(0, x), b = Math.min(W, x + w); for (let i = Math.floor(a); i < b; i += 2) { const s0 = c.in + (i - x) / pps * c.speed, s1 = s0 + 2 / pps * c.speed; let v = 0; for (let k = Math.floor(s0 * 100), e = Math.max(k + 1, Math.ceil(s1 * 100)), j = Math.max(1, Math.floor((e - k) / 24)); k < e; k += j) v = Math.max(v, m.peaks[k] || 0); const q = Math.max(1, Math.sqrt(v / 255) * h * Math.min(1, .35 + .65 * Math.min(1, c.vol))) * (c.vol ? 1 : .1); g.fillRect(i, y + h - q, 1.2, q); } };
  if (lift) tiles(g, W, round); else doc.clips.forEach((c, i) => {
    const x = X(st[i]) + (i ? .5 : 0), w = len(c) * pps - 1; if (x > W || x + w < 0) return; const m = media.get(c.m); g.save(); round(x, VY, w, VH, 5); g.clip(); g.fillStyle = '#242424'; g.fillRect(x, VY, w, VH);
    const th = m.thumbs || [], tw = clamp(VH * m.w / m.h, 24, 110); if (th.length) for (let k = Math.max(0, Math.floor(-x / tw)); k * tw < w && x + k * tw < W; k++) { const s = c.in + (k + .5) * tw / pps * c.speed, best = th.reduce((a, b) => Math.abs(b[0] - s) < Math.abs(a[0] - s) ? b : a), im = pic(best[1]); if (im) { const z = Math.max(tw / im.naturalWidth, VH / im.naturalHeight), sw = tw / z, sh = VH / z; g.save(); if (c.fh) { g.translate(2 * (x + k * tw) + tw, 0); g.scale(-1, 1); } g.drawImage(im, (im.naturalWidth - sw) / 2, (im.naturalHeight - sh) / 2, sw, sh, x + k * tw, VY, tw + .5, VH); g.restore(); } }
    g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x, VY + VH - 20, w, 20); wave(c, x, VY + VH - 18, w, 17, 'rgba(255,255,255,.8)');
    const tag = [c.speed !== 1 && `${+c.speed.toFixed(2)}×`, !m.audio || c.det ? '' : c.vol === 0 && 'Muted'].filter(Boolean).join(' · '); if (tag && w > 34) { g.font = '600 11px Helvetica Neue, Arial, sans-serif'; const q = g.measureText(tag).width + 10, lx = Math.max(x, 0) + 4; g.fillStyle = 'rgba(0,0,0,.7)'; round(lx, VY + 4, q, 17, 5); g.fill(); g.fillStyle = '#fff'; g.fillText(tag, lx + 5, VY + 13); }
    g.restore();
  });
  const lane = lanes(), rows = Math.max(0, ...[...lane.values()].map(v => v + 1)); down = clamp(down, 0, Math.max(0, AY + rows * (AH + AG) - H)); g.save(); g.beginPath(); g.rect(0, AY - 3, W, H); g.clip();
  for (const s of doc.sounds) { const x = X(s.at), w = len(s) * pps, y = AY + lane.get(s.id) * (AH + AG) - down; if (x > W || x + w < 0) continue; g.save(); round(x, y, w, AH, 5); g.clip(); g.fillStyle = '#3a4440'; g.fillRect(x, y, w, AH); wave(s, x, y + 12, w, AH - 13, 'rgba(255,255,255,.75)'); g.fillStyle = '#fff'; g.font = '11px Helvetica Neue, Arial, sans-serif'; g.fillText(media.get(s.m).name, Math.max(x, 0) + 6, y + 8); if (s.at + len(s) > end) { g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(X(Math.max(end, s.at)), y, w, AH); } g.restore(); }
  g.restore();
  // the selection: a thin frame outside the clip and two grips beside it, so nothing covers the cut itself
  if (!lift) for (const id of sel) { const b = box(id, st, lane); if (!b) continue; g.strokeStyle = '#fff'; g.lineWidth = 2; round(b.x - 1, b.y - 1, b.w + 2, b.h + 2, 6); g.stroke(); if (!multi && sel.size === 1) for (const [gx, r] of [[b.x - 17, [7, 0, 0, 7]], [b.x + b.w + 1, [0, 7, 7, 0]]]) { g.fillStyle = '#fff'; g.beginPath(); g.roundRect(gx, b.y - 2, 16, b.h + 4, r); g.fill(); g.fillStyle = '#000'; g.fillRect(gx + 7, b.y + b.h / 2 - 8, 2, 16); } }
  if (trimming) { const s = `${clock(len(trimming.c), true)}`; g.font = '600 12px Helvetica Neue, Arial, sans-serif'; const q = g.measureText(s).width + 16, bx = clamp(trimming.x - q / 2, 4, W - q - 4); g.fillStyle = '#fff'; round(bx, 4, q, 22, 11); g.fill(); g.fillStyle = '#000'; g.fillText(s, bx + 8, 15.500); }
  else if (!lift) { g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(W / 2 - 1.5, 0, 3, H); g.fillStyle = '#fff'; g.fillRect(W / 2 - .5, 0, 1, H); g.beginPath(); g.moveTo(W / 2 - 6, 0); g.lineTo(W / 2 + 6, 0); g.lineTo(W / 2 + 6, 5); g.lineTo(W / 2, 11); g.lineTo(W / 2 - 6, 5); g.fill(); }
}
const TILE = 58;
function tiles(g, W, round) {
  const tile = (c, x, big) => { const h = VH + (big ? 14 : 0), y = VY - (big ? 7 : 0), w = TILE - 4 + (big ? 8 : 0), im = pic(coverAt(c)); g.save(); round(x - w / 2, y, w, h, 8); g.clip(); g.fillStyle = '#3a3a3a'; g.fillRect(x - w / 2, y, w, h); if (im) { const z = Math.max(w / im.naturalWidth, h / im.naturalHeight); g.drawImage(im, x - im.naturalWidth * z / 2, y + h / 2 - im.naturalHeight * z / 2, im.naturalWidth * z, im.naturalHeight * z); } g.restore(); if (big) { g.strokeStyle = '#fff'; g.lineWidth = 2; round(x - w / 2, y, w, h, 8); g.stroke(); } };
  const rest = doc.clips.filter(c => c !== lift.c); rest.forEach((c, k) => { const x = lift.left + (k + (k >= lift.to ? 1 : 0)) * TILE; if (x > -TILE && x < W + TILE) tile(c, x); }); tile(lift.c, lift.x, true);
}
function carry() { if (!lift) return; const W = width(), n = doc.clips.length, v = lift.x < 36 ? 5 : lift.x > W - 36 ? -5 : 0; if (v) lift.left = clamp(lift.left + v, Math.min(lift.left, W - 40 - (n - 1) * TILE), Math.max(lift.left, 40)); lift.to = clamp(Math.round((lift.x - lift.left) / TILE), 0, n - 1); draw(); requestAnimationFrame(carry); }
const coverAt = c => (media.get(c.m).thumbs || []).reduce((a, b) => !a || Math.abs(b[0] - c.in) < Math.abs(a[0] - c.in) ? b : a, null)?.[1] || '';
function box(id, st = starts(), lane = lanes()) { const i = doc.clips.findIndex(c => c.id === id); if (i >= 0) return { c: doc.clips[i], i, x: X(st[i]), y: VY, w: len(doc.clips[i]) * pps, h: VH }; const s = doc.sounds.find(s => s.id === id); return s && { c: s, x: X(s.at), y: AY + lane.get(id) * (AH + AG) - down, w: len(s) * pps, h: AH }; }
function hit(x, y) {
  if (!multi && sel.size === 1) { const b = box([...sel][0]); if (b && y > b.y - 8 && y < b.y + b.h + 8) { const L = b.x - x, R = x - (b.x + b.w), inside = Math.min(6, b.w / 4); if (L <= 30 && L >= -inside) return { side: 'in', b }; if (R <= 30 && R >= -inside) return { side: 'out', b }; } }
  for (const c of [...doc.sounds, ...doc.clips]) { const b = box(c.id); if (x >= b.x && x <= b.x + b.w && y >= b.y - 2 && y <= b.y + b.h + 2 && (b.i !== undefined || y > AY - 3)) return { b }; } return null;
}
const fingers = new Map(); let mode = null, g0 = null, holdT, glide = 0; const stopGlide = () => { cancelAnimationFrame(glide); glide = 0; };
const at = e => { const r = tl.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
tl.addEventListener('pointerdown', e => {
  if (!doc) return; tl.setPointerCapture(e.pointerId); const [x, y] = at(e); fingers.set(e.pointerId, [x, y]); stopGlide(); clearTimeout(holdT);
  if (fingers.size === 2) { if (mode === 'trim' || mode === 'lift' || mode === 'move') return; pause(); const [p, q] = [...fingers.values()]; mode = 'pinch'; g0 = { d: Math.max(30, Math.hypot(p[0] - q[0], p[1] - q[1])), pps }; return; }
  if (fingers.size > 2) return; const h = hit(x, y); g0 = { x, y, h, t, was: playing, v: 0, lx: x, lt: e.timeStamp, down }; mode = h?.side ? 'grip' : 'tap'; if (playing) pause();
  if (h && !h.side && !multi) holdT = setTimeout(() => { if (mode !== 'tap') return; if (h.b.i !== undefined && doc.clips.length > 1) { mode = 'lift'; lift = { c: h.b.c, x, to: h.b.i, left: x - h.b.i * TILE }; buzz(); carry(); } else if (h.b.i === undefined) { sel.clear(); sel.add(h.b.c.id); beginMove(h); buzz(); refresh(); } }, 380);
});
const buzz = () => navigator.vibrate?.(12); const beginMove = h => { mode = 'move'; g0.at = h.b.c.at; };
tl.addEventListener('pointermove', e => {
  if (!fingers.has(e.pointerId) || !doc) return; const [x, y] = at(e); fingers.set(e.pointerId, [x, y]);
  if (mode === 'pinch') { const [p, q] = [...fingers.values()]; if (q) { pps = clamp(g0.pps * Math.hypot(p[0] - q[0], p[1] - q[1]) / g0.d, Math.min(14, width() * .8 / Math.max(1, total())), fps() * 26); draw(); } return; }
  const dx = x - g0.x, dy = y - g0.y;
  if (mode === 'tap' && Math.hypot(dx, dy) > 7) { clearTimeout(holdT); const s = g0.h?.b; mode = s && s.i === undefined && sel.has(s.c.id) && !multi && Math.abs(dx) > Math.abs(dy) ? (beginMove(g0.h), 'move') : Math.abs(dy) > Math.abs(dx) * 1.5 && g0.y > AY ? 'rows' : 'scrub'; }
  if (mode === 'grip' && Math.abs(dx) > 3) { const b = g0.h.b, c = b.c; mode = 'trim'; g0.o = { in: c.in, out: c.out, at: c.at, view }; }
  if (mode === 'scrub') { const dt = e.timeStamp - g0.lt; if (dt > 0) g0.v = .6 * g0.v + .4 * (g0.lx - x) / dt; g0.lx = x; g0.lt = e.timeStamp; t = view = clamp(g0.t - dx / pps, 0, total()); draw(); clockNow(); show(); }
  else if (mode === 'rows') { down = g0.down - dy; draw(); }
  else if (mode === 'trim') { const { b: { c, i }, side } = g0.h, o = g0.o, f = mfps(c), m = media.get(c.m), one = 1 / f, ds = dx / pps * c.speed;
    if (side === 'in') { c.in = clamp(toFrame(o.in + ds, f), i === undefined ? Math.max(0, o.in - o.at * c.speed) : 0, o.out - one); if (i !== undefined) view = o.view + (o.in - c.in) / c.speed; else c.at = o.at + (c.in - o.in) / c.speed; } else c.out = clamp(toFrame(o.out + ds, f), o.in + one, m.dur);
    const b = box(c.id); trimming = { c: c, src: side === 'in' ? c.in : c.out - one, x: side === 'in' ? b.x : b.x + b.w }; draw(); if (m.kind === 'video' && i !== undefined) show(); }
  else if (mode === 'move') { const s = g0.h.b.c, d = len(s), marks = [0, t, ...starts(), total()], near = 9 / pps; let v = Math.max(0, g0.at + dx / pps), best = near; for (const k of marks) for (const w of [k, k - d]) if (Math.abs(g0.at + dx / pps - w) < best && w >= 0) { best = Math.abs(g0.at + dx / pps - w); v = w; } s.at = v; draw(); }
  else if (mode === 'lift') lift.x = x;
});
function up(e) {
  if (!fingers.delete(e.pointerId) || !doc) return; clearTimeout(holdT); const m = mode; if (m === 'pinch') { if (!fingers.size) mode = null; return; } if (fingers.size) return; mode = null;
  if (m === 'tap' && e.type === 'pointerup') { const c = g0.h?.b.c; if (!c) { if (!multi) sel.clear(); } else if (multi) sel.has(c.id) ? sel.delete(c.id) : sel.add(c.id); else if (sel.has(c.id)) sel.clear(); else { sel.clear(); sel.add(c.id); } refresh(); }
  if (m === 'scrub') { let v = e.timeStamp - g0.lt > 80 ? 0 : clamp(g0.v, -4, 4), last = performance.now(); const run = now => { const dt = Math.min(40, now - last); last = now; t = view = clamp(t + v * dt / pps, 0, total()); v *= Math.exp(-dt / 260); draw(); clockNow(); show(); if (Math.abs(v) > .02 && t > 0 && t < total()) glide = requestAnimationFrame(run); else { glide = 0; seek(t); } }; if (Math.abs(v) > .08) glide = requestAnimationFrame(run); else seek(t); }
  if (m === 'trim') { const { b: { c, i }, side } = g0.h; trimming = null; if (i !== undefined) { const s = starts()[i], to = side === 'in' ? s : s + len(c) - 1 / fps(); t = clamp(toFrame(to, fps()), 0, total()); const from = view, t0 = performance.now(), ease = now => { const k = Math.min(1, (now - t0) / 180); view = from + (t - from) * (1 - (1 - k) ** 3); draw(); if (k < 1) glide = requestAnimationFrame(ease); else view = t; }; glide = requestAnimationFrame(ease); } commit(); }
  if (m === 'move') commit();
  if (m === 'lift') { const i = doc.clips.indexOf(lift.c), to = lift.to; doc.clips.splice(i, 1); doc.clips.splice(to, 0, lift.c); const c = lift.c; lift = null; sel.clear(); sel.add(c.id); t = view = toFrame(starts()[to], fps()); commit(); }
}
tl.addEventListener('pointerup', up); tl.addEventListener('pointercancel', up);
tl.addEventListener('wheel', e => { e.preventDefault(); if (!doc) return; if (e.ctrlKey || e.metaKey) { pps = clamp(pps * Math.exp(-e.deltaY / 200), Math.min(14, width() * .8 / Math.max(1, total())), fps() * 26); draw(); } else { pause(); seek(t + (e.deltaX || e.deltaY) / pps); } }, { passive: false });
document.addEventListener('gesturestart', e => e.preventDefault());

/* ================= tools ================= */
const TOOLS = {
  video: ['Video', '<path d="M12 5v14M5 12h14"/>', () => choose('pickV')], audio: ['Audio', '<path d="M9 18V6l10-2v12"/><circle cx="6.500" cy="18" r="2.500"/><circle cx="16.500" cy="16" r="2.500"/>', () => choose('pickA')],
  split: ['Split', '<path d="M12 3v18M8 7H4v10h4M16 7h4v10h-4"/>', split], remove: ['Delete', '<path d="M5 7h14M10 7V4.500h4V7M7 7l1 13h8l1-13"/>', remove],
  speed: ['Speed', '<path d="M4.500 17a8.500 8.500 0 1 1 15 0M12 14l4-5"/>', () => sheet('speed')], volume: ['Volume', '<path d="M4 9.500v5h3.500L12 18V6L7.500 9.500zM15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11"/>', () => sheet('volume')],
  colour: ['Colour', '<circle cx="12" cy="12" r="8.500"/><path d="M12 3.500v17A8.500 8.500 0 0 0 12 3.500z" fill="currentColor"/>', () => sheet('colour')], mirror: ['Mirror', '<path d="M12 3v18M9 7l-6 10h6zM15 7l6 10h-6z"/>', () => each(c => { c.fh = !c.fh; })], flip: ['Upside down', '<path d="M3 12h18M7 9l10-6v6zM7 15l10 6v-6z"/>', () => each(c => { c.fv = !c.fv; })],
  before: ['Cut before', '<path d="M12 3v18M16 7h4v10h-4M9 8l-5 8M4 8l5 8"/>', () => cut('in')], after: ['Cut after', '<path d="M12 3v18M8 7H4v10h4M15 8l5 8M20 8l-5 8"/>', () => cut('out')], copy: ['Duplicate', '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>', copy],
  detach: ['Separate audio', '<path d="M4 8h16M4 8v-3h16v3M4 12v7M8 14v3M12 12v7M16 14v3M20 12v7"/>', detach], attach: ['Put sound back', '<path d="M4 8h16M4 8v-3h16v3M12 19v-7M9 15l3-3 3 3"/>', attach], format: ['Format', '<rect x="7" y="3.500" width="10" height="17" rx="2"/>', () => sheet('format')], many: ['Select', '<path d="M4 6h9M4 12h9M4 18h9M16 11.500l2 2 4-4.500"/>', () => { multi = !multi; if (!multi) sel.clear(); refresh(); }],
};
function tools() {
  const list = [...sel].map(find), one = list.length === 1 && list[0], clips = list.every(c => doc.clips.includes(c)), m = one && media.get(one.m);
  if (multi) return list.length ? ['many', 'remove', ...(clips ? ['speed', 'volume', 'colour', 'mirror'] : ['speed', 'volume']), 'copy'] : ['many'];
  if (!one) return ['split', 'audio', 'format', 'many', 'video']; if (!clips) return ['split', 'remove', 'volume', 'speed', 'before', 'after', 'copy'];
  return ['split', 'remove', 'before', 'after', 'speed', ...(m.audio && !one.det ? ['volume'] : []), 'colour', 'mirror', 'flip', 'copy', ...(one.det ? ['attach'] : m.audio ? ['detach'] : [])];
}
let shown = '';
function refresh() {
  if (!doc) return; $('name').textContent = doc.name; $('undo').disabled = pos < 1; $('redo').disabled = pos >= past.length - 1; $('export').disabled = !doc.clips.length; $('go').disabled = !doc.clips.length;
  const list = tools(), key = list.join() + multi; if (key !== shown) { const x = shown.split('split').length === key.split('split').length ? $('tools').scrollLeft : 0; shown = key; $('tools').replaceChildren(...list.map(k => { const [name, d, fn] = TOOLS[k], b = document.createElement('button'); b.className = 'tool'; b.dataset.tool = k; b.innerHTML = icon(d) + `<span>${k === 'many' && multi ? 'Done' : name}</span>`; if (k === 'many') b.setAttribute('aria-pressed', multi); b.onclick = fn; return b; })); $('tools').scrollLeft = x; }
  button(); clockNow(); draw();
}
const picked = () => [...sel].map(find).filter(Boolean);
function each(fn) { picked().forEach(fn); commit(); }
// what a cut works on: the selected clip under the white line, else the clip under it
function under() { const one = !multi && picked()[0]; if (one && doc.sounds.includes(one)) return t > one.at && t < one.at + len(one) ? { c: one, list: doc.sounds, i: doc.sounds.indexOf(one), start: one.at } : null; const l = locate(t); return l && { ...l, list: doc.clips }; }
function split() {
  pause(); const u = under(); if (!u) return toast('Move the white line over the clip first'); const f = mfps(u.c), s = toFrame(u.c.in + (t - u.start) * u.c.speed, f); if (s - u.c.in < .5 / f || u.c.out - s < .5 / f) return toast('There is already a cut here');
  const b = { ...structuredClone(u.c), id: uid('c'), in: s, fi: 0 }; u.c.out = s; u.c.fo = 0; if (u.list === doc.sounds) b.at = u.c.at + len(u.c); u.list.splice(u.i + 1, 0, b); sel.clear(); sel.add(b.id); if (u.list === doc.clips) t = view = u.start + len(u.c); buzz(); commit();
}
function cut(side) {
  pause(); const u = under(); if (!u) return toast('Move the white line over the clip first'); const f = mfps(u.c), s = toFrame(u.c.in + (t - u.start) * u.c.speed, f); if (s - u.c.in < .5 / f || u.c.out - s < .5 / f) return toast('Nothing to cut there');
  if (side === 'in') { if (u.list === doc.sounds) u.c.at = u.start + (s - u.c.in) / u.c.speed; u.c.in = s; if (u.list === doc.clips) t = view = u.start; } else u.c.out = s; commit();
}
function remove() { pause(); const n = sel.size; if (!n) return; const st = starts(), first = doc.clips.findIndex(c => sel.has(c.id)); doc.clips = doc.clips.filter(c => !sel.has(c.id)); doc.sounds = doc.sounds.filter(c => !sel.has(c.id)); sel.clear(); if (first >= 0 && t > st[first]) t = st[first]; multi = false; t = view = clamp(toFrame(t, fps()), 0, total()); layout(); commit(); }
function copy() { for (const c of picked()) { const n = { ...structuredClone(c), id: uid('c') }, list = doc.clips.includes(c) ? doc.clips : doc.sounds; if (list === doc.sounds) n.at = c.at + len(c); list.splice(list.indexOf(c) + 1, 0, n); if (!multi) { sel.clear(); sel.add(n.id); } } commit(); }
function detach() { const c = picked()[0], s = { id: uid('c'), m: c.m, in: c.in, out: c.out, speed: c.speed, vol: c.vol, fi: c.fi, fo: c.fo, at: starts()[doc.clips.indexOf(c)], of: c.id }; c.det = true; doc.sounds.push(s); sel.clear(); sel.add(s.id); commit(); }
function attach() { const c = picked()[0]; c.det = false; doc.sounds = doc.sounds.filter(s => s.of !== c.id); commit(); }

/* ================= sheets ================= */
function shut() { $('veil').hidden = $('sheet').hidden = true; $('sheet').innerHTML = ''; }
$('veil').onclick = () => { if (doc) commit(); shut(); };
const slider = (id, label, min, max, stepBy, value, text) => `<label class="sl"><span>${label}</span><output id="${id}o">${text(value)}</output><input type="range" id="${id}" min="${min}" max="${max}" step="${stepBy}" value="${value}"></label>`;
function open(title, html, reset) { $('sheet').innerHTML = `<div class="top"><button class="quiet" id="sReset" ${reset ? '' : 'style="visibility:hidden"'}>Reset</button><h2>${title}</h2><button id="sDone">${title === 'Export' ? 'Close' : 'Done'}</button></div>${html}`; $('sheet').hidden = $('veil').hidden = false; $('sDone').onclick = $('veil').onclick; $('sReset').onclick = reset || null; }
const chips = (id, items, on) => `<div class="chips" id="${id}">${items.map(([v, l]) => `<button data-v="${v}" aria-pressed="${String(v) === String(on)}">${l}</button>`).join('')}</div>`;
const press = (id, fn) => { $(id).onclick = e => { const b = e.target.closest('button'); if (!b) return; for (const x of $(id).children) x.setAttribute('aria-pressed', x === b); fn(b.dataset.v); }; };
const pct = v => Math.round(v * 100) + '%', sec = v => (+v).toFixed(1) + ' s', sgn = v => (v > 0 ? '+' : '') + Math.round(v);
let quick = 0; const lively = () => { cancelAnimationFrame(quick); quick = requestAnimationFrame(() => { draw(); clockNow(); show(); }); };
function sheet(kind) {
  pause(); const list = picked(), c = list[0];
  if (kind === 'speed') { const pos = s => Math.round(Math.log10(s) * 500 + 500), set = s => { const u = under(), inside = u && list.includes(u.c) ? (t - u.start) * u.c.speed : null; for (const x of list) x.speed = s; if (inside !== null && u.list === doc.clips) t = view = clamp(toFrame(starts()[u.i] + inside / s, fps()), 0, total()); $('spv').textContent = (+s.toFixed(2)) + '×'; $('sp').value = pos(s); for (const b of $('spc').children) b.setAttribute('aria-pressed', +b.dataset.v === s); $('spd').textContent = list.length > 1 ? `${list.length} clips` : `Lasts ${clock(len(c), true)}. The voice keeps its pitch.`; lively(); };
    open('Speed', `<p class="big" id="spv"></p><input type="range" id="sp" aria-label="Speed" min="0" max="1000">${chips('spc', [.25, .5, .75, 1, 1.25, 1.5, 2, 3].map(v => [v, v + '×']), c.speed)}<p class="lab" id="spd"></p>`, () => set(1)); set(c.speed); $('sp').oninput = e => { const s = 10 ** ((e.target.value - 500) / 500); set(Math.abs(s - 1) < .03 ? 1 : +s.toFixed(2)); }; press('spc', v => set(+v)); }
  if (kind === 'volume') { const d = Math.min(...list.map(len)), max = Math.max(.1, Math.min(5, Math.floor(d * 10) / 10)), build = () => { open('Volume', slider('v', 'Volume', 0, 2, .01, c.vol, pct) + slider('fi', 'Fade in', 0, max, .1, Math.min(max, c.fi || 0), sec) + slider('fo', 'Fade out', 0, max, .1, Math.min(max, c.fo || 0), sec), () => { for (const x of list) Object.assign(x, { vol: 1, fi: 0, fo: 0 }); build(); draw(); });
    for (const [id, key, f] of [['v', 'vol', pct], ['fi', 'fi', sec], ['fo', 'fo', sec]]) $(id).oninput = e => { for (const x of list) x[key] = +e.target.value; $(id + 'o').textContent = f(+e.target.value); draw(); }; }; build(); }
  if (kind === 'colour') { const build = () => { open('Colour', [['b', 'Brightness'], ['c', 'Contrast'], ['s', 'Saturation'], ['w', 'Warmth']].map(([k, l]) => slider('k' + k, l, -100, 100, 1, c.k[k], sgn)).join('') + (doc.clips.length > 1 && list.length < doc.clips.length ? '<button class="soft" id="kall" style="width:100%">Use on every clip</button>' : ''), () => { for (const x of list) x.k = { b: 0, c: 0, s: 0, w: 0 }; build(); show(); });
    for (const k of 'bcsw') $('k' + k).oninput = e => { for (const x of list) x.k[k] = +e.target.value; $(`k${k}o`).textContent = sgn(+e.target.value); lively(); }; if ($('kall')) $('kall').onclick = () => { for (const x of doc.clips) x.k = { ...c.k }; $('veil').onclick(); toast('Every clip has this look'); }; }; build(); }
  if (kind === 'format') { open('Format', '<p class="lab">Shape of the video</p>' + chips('fr', [['source', 'As filmed'], ['9:16', '9:16'], ['4:5', '4:5'], ['1:1', '1:1'], ['16:9', '16:9']], doc.ratio) + '<p class="lab">When a clip has another shape</p>' + chips('ff', [['false', 'Show all of it'], ['true', 'Fill the frame']], doc.fill)); press('fr', v => { doc.ratio = v; layout(); show(); }); press('ff', v => { doc.fill = v === 'true'; show(); }); }
}
$('time').onclick = () => { if (!doc.clips.length) return; pause(); const m = Math.floor(t / 60); open('Go to', `<div class="fields"><label>Minutes<input type="text" id="gm" inputmode="numeric" value="${m}"></label><label>Seconds<input type="text" id="gs" inputmode="decimal" enterkeyhint="go" value="${(t - m * 60).toFixed(2)}"></label></div><button class="main" id="gg">Go</button>`); const jump = () => { const v = (parseFloat($('gm').value) || 0) * 60 + (parseFloat($('gs').value.replace(',', '.')) || 0); shut(); seek(v); }; $('gg').onclick = jump; $('gs').onkeydown = $('gm').onkeydown = e => { if (e.key === 'Enter') jump(); }; $('gs').focus(); $('gs').setSelectionRange(0, 9); };
$('name').onclick = () => { pause(); open('Name', `<input type="text" id="pn" aria-label="Project name" maxlength="80" enterkeyhint="done" autocomplete="off">`); $('pn').value = doc.name; const ok = () => { doc.name = $('pn').value.trim() || doc.name; doc.updated = Date.now(); save(); shut(); refresh(); }; $('sDone').onclick = ok; $('pn').onkeydown = e => { if (e.key === 'Enter') ok(); }; $('pn').focus(); $('pn').select(); };

/* ================= export ================= */
let job = null, made = null; const prefs = () => { try { return { res: 'source', q: 'high', f: 'source', ...JSON.parse(localStorage.getItem('cutter.export') || '{}') }; } catch { return { res: 'source', q: 'high', f: 'source' }; } };
const size = n => n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : Math.max(1, Math.round(n / 1e6)) + ' MB';
$('export').onclick = async () => {
  pause(); const p = prefs(), [w, h] = dims(), min = Math.min(w, h), can = await E.support(); if (!can.video || !can.audio) return toast('Exporting needs iOS 26 or newer. Update your iPhone in Settings, General, Software Update');
  const plan = () => { const k = p.res === 'source' ? 1 : +p.res / min, W = Math.round(w * k / 2) * 2, H = Math.round(h * k / 2) * 2, f = p.f === 'source' ? fps() : +p.f; return { W, H, fps: f, bitrate: Math.round(clamp((p.q === 'max' ? 36e6 : 20e6) * (W * H / 2073600) ** .8 * Math.max(1, f / 30) ** .6, 6e6, 100e6)) }; };
  const tell = () => { const q = plan(); $('xs').textContent = `${q.W} × ${q.H}, ${+q.fps.toFixed(2)} frames a second, up to ${size(total() * (q.bitrate + 192e3) / 8)}`; try { localStorage.setItem('cutter.export', JSON.stringify(p)); } catch {} };
  open('Export', '<p class="lab">Resolution</p>' + chips('xr', [['source', 'As filmed'], ['720', '720p'], ['1080', '1080p'], ['2160', '4K']], p.res) + '<p class="lab">Quality</p>' + chips('xq', [['high', 'High'], ['max', 'Maximum']], p.q) + '<p class="lab">Frames a second</p>' + chips('xf', [['source', 'As filmed'], ['24', '24'], ['25', '25'], ['30', '30'], ['60', '60']], p.f) + '<p class="lab" id="xs" style="margin-bottom:16px"></p><button class="main" id="xg">Export video</button>');
  tell(); press('xr', v => { p.res = v; tell(); }); press('xq', v => { p.q = v; tell(); }); press('xf', v => { p.f = v; tell(); }); $('xg').onclick = () => { const q = plan(); shut(); run(q); };
};
async function run(q) {
  job = new AbortController(); made = null; const o = $('out'); o.hidden = false; awake(true); const t0 = performance.now(); let seen = 0, hid = false; const away = () => { if (document.visibilityState === 'hidden') hid = true; }; document.addEventListener('visibilitychange', away);
  o.innerHTML = '<div class="pic"><img alt=""></div><p class="big" id="op">0%</p><div class="prog"><i></i></div><p id="ow">Keep the app open until it is done.</p><button class="soft" id="ox">Cancel</button>'; o.style.gridTemplateRows = 'minmax(0, 1fr) auto auto auto auto'; $('ox').onclick = () => job?.abort();
  try {
    const name = doc.name.replace(/[^\p{L}\p{N} ,_-]+/gu, '').trim().slice(0, 60) || 'Video';
    const r = await E.render({ clips: doc.clips, sounds: doc.sounds, media, fill: doc.fill, name, ...q, signal: job.signal, onProgress: (v, pic) => { const now = performance.now(); if (now - seen < 250 && v < 1) return; seen = now; $('op').textContent = Math.floor(v * 100) + '%'; o.querySelector('.prog i').style.transform = `scaleX(${v})`; if (!run.at || now - run.at > 1500) { run.at = now; const s = document.createElement('canvas'), k = 400 / Math.max(pic.width, pic.height); s.width = pic.width * k; s.height = pic.height * k; s.getContext('2d').drawImage(pic, 0, 0, s.width, s.height); o.querySelector('img').src = s.toDataURL('image/jpeg', .7); } const left = (now - t0) / v * (1 - v) / 1000; if (now - t0 > 3000) $('ow').textContent = `About ${left > 90 ? Math.round(left / 60) + ' minutes' : Math.max(1, Math.round(left)) + ' seconds'} left. Keep the app open.`; } });
    made = r; finish(r, q);
  } catch (e) { if (e.name === 'AbortError') { o.hidden = true; o.innerHTML = ''; } else { o.innerHTML = `<div></div><p class="big">Not exported</p><p id="ow"></p><button class="main" id="oc">Back to the project</button>`; o.style.gridTemplateRows = '1fr auto auto auto'; $('ow').textContent = (hid ? 'The app was left while it was exporting. Keep it open and try again.' : e.name === 'QuotaExceededError' ? 'This phone is full. Free some space, or choose 1080p.' : 'Your project is safe. Try again, or choose 1080p.') + ` (${e.name}: ${String(e.message).slice(0, 120)})`; $('oc').onclick = () => { o.hidden = true; o.innerHTML = ''; }; } }
  document.removeEventListener('visibilitychange', away); job = null; awake(false); if (doc) { layout(); show(); }
}
function finish({ file, key }, q) {
  const o = $('out'), url = URL.createObjectURL(file); o.style.gridTemplateRows = 'minmax(0, 1fr) auto auto auto';
  o.innerHTML = `<div class="pic"><video controls playsinline></video></div><p id="ow" role="status"></p><a id="other" ${key && navigator.serviceWorker?.controller ? '' : 'hidden'}>Save it another way</a><div class="two"><button class="soft" id="oc">Close</button><button class="main" id="os">Save video</button></div>`;
  const v = o.querySelector('video'); v.src = url; $('ow').textContent = `${q.W} × ${q.H} · ${size(file.size)}`; $('other').href = `save/${key}/${encodeURIComponent(file.name)}`; $('oc').onclick = () => { v.pause(); v.removeAttribute('src'); URL.revokeObjectURL(url); o.hidden = true; o.innerHTML = ''; };
  let busy = false; $('os').onclick = async () => { if (busy) return; const say = m => { $('ow').textContent = m; }; if (!navigator.canShare?.({ files: [file] })) { const a = document.createElement('a'); a.href = url; a.download = file.name; document.body.append(a); a.click(); a.remove(); return say('Saved to your downloads.'); }
    busy = true; say('Choose "Save Video" to put it in Photos.'); try { await navigator.share({ files: [file] }); say('Done. If you chose "Save Video", it is in Photos.'); } catch (e) { say(e.name === 'AbortError' ? 'Not saved yet.' : `Not saved (${e.name}). Use "Save it another way".`); } busy = false; };
}

/* ================= start ================= */
async function update() {                                        // a newer version loads by itself, only from the list of projects
  if (document.visibilityState !== 'visible') return; try { const n = +(await (await fetch('./app.js?t=' + Date.now(), { cache: 'no-store' })).text()).match(/^const VERSION = (\d+)/m)[1]; if (n > VERSION && !doc && !job && sessionStorage.getItem('cutter.tried') !== String(n)) { sessionStorage.setItem('cutter.tried', n); location.replace('./?v=' + n); return; } $('version').textContent = `Version ${VERSION}` + (n > VERSION ? '. A newer one is ready: close the app and open it again.' : ', up to date'); } catch { $('version').textContent = `Version ${VERSION}, offline`; }
}
addEventListener('keydown', e => { if (!doc || /INPUT/.test(e.target.tagName) || !$('out').hidden) return; const k = e.key.toLowerCase(), m = e.metaKey || e.ctrlKey; const f = k === ' ' ? () => $('go').onclick() : m && k === 'z' ? () => go(e.shiftKey ? 1 : -1) : k === 's' && !m || m && k === 'b' ? split : k === 'backspace' || k === 'delete' ? remove : k === 'arrowleft' ? () => step(e.shiftKey ? -Math.round(fps()) : -1) : k === 'arrowright' ? () => step(e.shiftKey ? Math.round(fps()) : 1) : null; if (f) { e.preventDefault(); f(); } });
(async () => { try { for (const p of await all('projects')) if (p.gone) await del('projects', p.id); await tidy(); } catch {} await home(); update(); E.support().then(s => { if (!s.video || !s.audio) $('note').textContent = 'You can cut here, but exporting needs iOS 26 or newer.'; }); })();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
new ResizeObserver(() => layout()).observe($('screen'));
window.cutter = { get doc() { return doc; }, get t() { return t; }, get pps() { return pps; }, get playing() { return playing; }, get made() { return made; }, get ctx() { return ctx; }, get off() { const l = locate(t), p = players[a]; return l ? l.c.in + (t - l.start) * l.c.speed - p.el.currentTime : 0; }, media, box, seek, players };
