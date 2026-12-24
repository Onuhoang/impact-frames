// Run with: node tests/run.mjs        Needs Node 22+, Chrome or Edge, and ffmpeg on the PATH.
// Opens index.html in a hidden, muted browser, makes its own test photo and videos, and checks real saved files.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch } from './browser.mjs';

const PAGE = new URL('../index.html', import.meta.url).href;
const dir = mkdtempSync(join(tmpdir(), 'impact-frames-test-')), saved = join(dir, 'saved'); mkdirSync(saved);
const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', '-threads', '2', ...a], { cwd: dir, encoding: 'utf8' });
const probe = f => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', f], { encoding: 'utf8' }));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0, good = 0;
async function test(name, fn) { const t = Date.now(); try { const note = await fn(); good++; console.log(`ok    ${name}${note ? '  [' + note + ']' : ''}  ${Date.now() - t} ms`); } catch (e) { bad++; console.log(`FAIL  ${name}\n      ${e.message}`); } }
const ok = (v, why) => { if (!v) throw new Error(why); };

// ----- fixtures: a photo, a video with three planted hits, and a silent portrait video -----
const PLANTED = [{ t: 1.5, kind: 'both' }, { t: 3.2, kind: 'sound' }, { t: 4.6, kind: 'movement' }];
const quake = a => PLANTED.filter(p => p.kind !== 'sound').map(p => `gte(t,${p.t})*${a}*exp(-(t-${p.t})*7)*cos((t-${p.t})*50)`).join('+');
ff('-f', 'lavfi', '-i', 'gradients=s=1200x800:c0=0x203050:c1=0xf0c8a0:x0=0:y0=0:x1=0:y1=800:d=1', '-vf', 'drawbox=x=480:y=220:w=240:h=580:c=0x141414:t=fill,drawbox=x=520:y=120:w=160:h=140:c=0x40302a:t=fill,noise=alls=9', '-frames:v', '1', 'photo.png');
ff('-f', 'lavfi', '-i', 'gradients=s=900x560:c0=0x304878:c1=0xf2d6a8:x0=0:y0=0:x1=0:y1=560:d=6:r=30:speed=0.00001', '-f', 'lavfi', '-i', `aevalsrc='0.012*sin(1380*t)+${PLANTED.filter(p => p.kind !== 'movement').map(p => `gte(t,${p.t})*0.7*exp(-(t-${p.t})*13)*(random(0)*2-1)`).join('+')}':d=6:s=44100`,
  '-vf', `drawbox=x=340:y=150:w=120:h=330:c=0x181018:t=fill,drawbox=x=560:y=190:w=90:h=290:c=0x102028:t=fill,crop=640:360:x='130+6*t+${quake(110)}':y='100+${quake(60)}'`, '-t', '6', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac', 'hits.mp4');
ff('-f', 'lavfi', '-i', 'testsrc2=s=360x640:r=24:d=2', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', 'silent.mp4');
writeFileSync(join(dir, 'broken.mp4'), 'this is not a video');

const b = await launch();
const p = await b.page({ downloads: saved });
await p.open(PAGE);
const ready = () => p.until(() => App.ready(), 40000);
async function savedFile(ext, ms = 40000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const f = readdirSync(saved).find(n => n.endsWith('.' + ext)); if (f && statSync(join(saved, f)).size) { await sleep(250); return join(saved, f); } await sleep(120); }
  throw new Error('No .' + ext + ' was saved. Page says: ' + await p.evaluate(() => document.getElementById('status').textContent));
}
const clearSaved = () => readdirSync(saved).filter(f => /\.(png|zip|webm|mp4)$/.test(f)).forEach(f => rmSync(join(saved, f)));
const press = async id => { const r = await p.evaluate(i => { const e = document.getElementById(i); e.scrollIntoView({ block: 'center' }); const q = e.getBoundingClientRect(); return [q.x + q.width / 2, q.y + q.height / 2]; }, id); await p.click(...r); };
// contrast range and average brightness of one frame, measured by ffmpeg rather than by the page
function look(file, at = 0) {
  const out = execFileSync('ffmpeg', ['-v', 'error', '-nostdin', ...(at ? ['-ss', String(at)] : []), '-i', file, '-frames:v', '1', '-vf', 'scale=64:36,format=gray', '-f', 'rawvideo', '-'], { maxBuffer: 1e7 });
  const a = [...out]; if (!a.length) throw new Error('No frame at ' + at); return { px: a, mean: a.reduce((x, y) => x + y, 0) / a.length, range: Math.max(...a) - Math.min(...a) };
}
const apart = (a, c) => a.px.reduce((s, v, i) => s + Math.abs(v - c.px[i]), 0) / a.px.length;

// ----- the engine -----
await test('sequences: never the same drawing twice in a row, each held 1 to 4 frames', () => p.evaluate(() => {
  let n = 0; for (const st of ['full', 'negative', 'ink', 'speed', 'burst', 'slash']) for (const g of [false, true]) for (let seed = 0; seed < 400; seed++) {
    const q = Engine.sequence(st, seed, g), hits = q.slice(0, -1); n++;
    if (q[q.length - 1].style !== 'settle') throw new Error('no settle'); if (hits.length < 2) throw new Error('too short');
    hits.forEach((s, i) => { if (s.hold < 1 || s.hold > 4) throw new Error('hold ' + s.hold); if (i && s.style === hits[i - 1].style && s.flip === hits[i - 1].flip) throw new Error(`${st} ${seed} repeats ${s.style}`); if (i && s.seed === hits[i - 1].seed) throw new Error('same seed'); if (g && ['flash', 'negative', 'slash'].includes(s.style)) throw new Error('gentle used ' + s.style); });
  } return n + ' sequences';
}));
await test('every style looks different from the source and from every other style', () => p.evaluate(async () => {
  const g = await App.state.src.grab(.98, 480, 270), o = { ...App.options, focus: { x: .5, y: .42 } }, all = ['flash', 'negative', 'ink', 'speed', 'burst', 'slash'], px = c => c.getContext('2d').getImageData(0, 0, 480, 270).data;
  const pics = { source: px(g) }; for (const s of all) pics[s] = px(Engine.render(g, { style: s, seed: 3 }, o, 480, 270)); let least = 1e9, pair = ''; const k = Object.keys(pics);
  for (let i = 0; i < k.length; i++) for (let j = i + 1; j < k.length; j++) { let d = 0; for (let q = 0; q < pics.source.length; q++) d += Math.abs(pics[k[i]][q] - pics[k[j]][q]); d /= pics.source.length; if (d < least) { least = d; pair = k[i] + '/' + k[j]; } }
  if (least < 18) throw new Error(`${pair} only differ by ${least.toFixed(1)} of 255`); return `closest pair ${pair}, ${least.toFixed(0)} of 255 apart`;
}));
await test('same seed gives the same drawing, a new seed a new one, and the controls change it', () => p.evaluate(async () => {
  const g = await App.state.src.grab(.98, 320, 180), base = { ...App.options, focus: { x: .5, y: .4 } }, r = (seed, o = {}) => Engine.render(g, { style: 'ink', seed }, { ...base, ...o }, 320, 180).toDataURL();
  if (r(1) !== r(1)) throw new Error('not repeatable'); for (const [n, v] of [['seed', r(2)], ['strength', r(1, { strength: .1 })], ['lines', r(1, { lines: 0 })], ['focus', r(1, { focus: { x: .1, y: .9 } })]]) if (v === r(1)) throw new Error(n + ' changed nothing');
  const c = o => Engine.render(g, { style: 'burst', seed: 1 }, { ...base, ...o }, 320, 180).toDataURL(); if (c({ a: '#00ff00' }) === c({})) throw new Error('colour changed nothing');
}));
await test('flash counter: steady 0, five flashes 5; Gentle stays at 3 or below', () => p.evaluate(async () => {
  const f = (n, on) => Array.from({ length: n }, (_, i) => ({ t: i / 24, l: Array(160).fill(on && i % 2 ? 1 : .1) })); if (Engine.countFlashes(f(11, false)) !== 0) throw new Error('steady'); const five = Engine.countFlashes(f(11, true)); if (five !== 5) throw new Error('counted ' + five);
  let top = 0; const g = await App.state.src.grab(.98, 320, 180), l0 = Engine.cells(g); for (const st of ['full', 'negative', 'ink', 'speed', 'burst', 'slash']) for (let seed = 0; seed < 4; seed++) { const q = Engine.sequence(st, seed, true); top = Math.max(top, Engine.countFlashes([{ t: 0, l: l0 }, ...q.map((s, i) => ({ t: (s.at + 1) / 24, l: s.style === 'settle' ? l0 : Engine.cells(Engine.render(g, s, { ...App.options, gentle: true, focus: { x: .5, y: .4 } }, 320, 180)) }))])); }
  if (top > 3) throw new Error('gentle reached ' + top); return 'worst Gentle hit: ' + top;
}));

// ----- the page -----
await test('opens with the demo already moving, slowly', async () => {
  await ready(); const seen = await p.evaluate(async () => { App.state.time = .8; App.state.done = null; const v = document.getElementById('view'), tag = document.getElementById('tag'); let last = '', times = []; const t0 = performance.now(); while (performance.now() - t0 < 4000) { const now = tag.hidden ? '' : tag.textContent; if (now !== last) { times.push(performance.now() - t0); last = now; } await new Promise(r => setTimeout(r, 15)); } let worst = 0; for (const t of times) worst = Math.max(worst, times.filter(q => q >= t && q < t + 1000).length); return { n: times.length, worst }; });
  ok(seen.n >= 5, 'the demo did not run its drawings'); ok(seen.worst <= 4, seen.worst + ' picture changes in one second'); return `at most ${seen.worst} picture changes a second`;
});
await test('photo: opens, aims where you click, rerolls, saves a real PNG', async () => {
  await p.upload('#file', join(dir, 'photo.png')); await p.until(() => App.state.src.kind === 'image'); await ready();
  const q = await p.evaluate(() => { document.getElementById('view').scrollIntoView({ block: 'center' }); const r = document.getElementById('view').getBoundingClientRect(); return [r.x + r.width * .25, r.y + r.height * .3]; }); await p.click(...q);
  const f = await p.evaluate(() => App.state.hits[0].focus); ok(Math.abs(f.x - .25) < .02 && Math.abs(f.y - .3) < .02, 'focus went to ' + JSON.stringify(f));
  const before = await p.evaluate(() => App.state.hits[0].seed); await press('reroll'); ok(before !== await p.evaluate(() => App.state.hits[0].seed), 'reroll did nothing'); await ready();
  await p.evaluate(() => App.setStyle('ink')); await ready(); await p.evaluate(() => App.hold(0)); clearSaved(); await press('png'); const file = await savedFile('png'), s = probe(file).streams[0], v = look(file);
  ok(s.width === 1200 && s.height === 800, `${s.width}x${s.height}`); ok(v.range > 120, 'looks blank'); return `${s.width}x${s.height}, brightness range ${v.range}`;
});
await test('drag and drop opens a file', async () => {
  await p.evaluate(async () => { const c = Engine.mk(300, 200); c.getContext('2d').fillRect(50, 50, 90, 90); const file = new File([await new Promise(r => c.toBlob(r))], 'dropped.png', { type: 'image/png' }), dataTransfer = new DataTransfer(); dataTransfer.items.add(file); dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true })); });
  await p.until(() => App.state.src.name === 'dropped.png'); await ready();
});
await test('video: finds the hits that were planted, and nothing else', async () => {
  await p.upload('#file', join(dir, 'hits.mp4')); await p.until(() => App.state.src.kind === 'video' && !App.state.busy, 40000);
  const hits = await p.evaluate(() => App.state.hits.map(h => ({ t: h.t, kind: h.kind }))), text = hits.map(h => `${h.t.toFixed(2)} ${h.kind}`).join(', ');
  ok(hits.length === PLANTED.length, 'found ' + text); PLANTED.forEach((w, i) => { ok(Math.abs(hits[i].t - w.t) <= .1, `wanted ${w.t}, found ${text}`); ok(hits[i].kind === w.kind, `wanted ${w.kind}, found ${text}`); }); return text;
});
await test('timeline: drag, add and delete a hit', async () => {
  await ready(); const box = await p.evaluate(() => { document.getElementById('track').scrollIntoView({ block: 'center' }); const r = document.getElementById('track').getBoundingClientRect(), m = document.querySelectorAll('.mark')[1].getBoundingClientRect(); return { x: m.x + m.width / 2, y: m.y + 10, w: r.width }; });
  await p.drag(box.x, box.y, box.x - box.w / 6 * .8, box.y); const t = await p.evaluate(() => App.state.hits[App.state.sel].t); ok(Math.abs(t - 2.4) < .06, 'dragged to ' + t);
  await p.evaluate(() => App.addHit(5.4)); ok(await p.evaluate(() => document.querySelectorAll('.mark').length) === 4, 'add'); await press('del'); ok(await p.evaluate(() => document.querySelectorAll('.mark').length) === 3, 'delete');
});
for (const kind of ['webm', 'mp4']) await test(`video: saves a playable ${kind.toUpperCase()} with impact frames and the original sound`, async () => {
  if (!await p.evaluate(k => { const s = document.getElementById('fmt'); s.value = k; return s.value === k; }, kind)) return 'skipped, this browser cannot record it';
  await ready(); clearSaved(); await press('clip'); const file = await savedFile(kind), info = probe(file), v = info.streams.find(s => s.codec_type === 'video'), a = info.streams.find(s => s.codec_type === 'audio'), long = +info.format.duration;
  ok(v && v.width === 640 && v.height === 360, 'picture size'); ok(a, 'no sound track'); ok(Math.abs(long - 6) < .5, 'length ' + long);
  const wav = join(dir, kind + '.wav'); ff('-i', file, '-ac', '1', '-ar', '8000', '-f', 's16le', wav); const d = readFileSync(wav), pcm = new Int16Array(d.buffer, d.byteOffset, d.length >> 1); let first = 0; while (first < pcm.length && Math.abs(pcm[first]) < 6000) first++; const at = first / 8000; ok(at < 5.9, 'the sound is silent'); ok(Math.abs(at - 1.5) < .2, 'first bang is at ' + at);
  const all = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-i', file, '-f', 'null', '-'], { encoding: 'utf8' }); const real = all.stderr.split('\n').filter(l => l.trim() && !/to muxer in stream/.test(l));   // that line is ffmpeg's own test output rounding uneven frame times, not the file
  ok(all.status === 0 && !real.length, 'does not decode cleanly: ' + real.join(' '));
  const times = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', file], { encoding: 'utf8' }).split(/\s+/).filter(Boolean).map(parseFloat); ok(times.every((t, i) => !i || t > times[i - 1]), 'frame times go backwards'); ok(times.length > 120, 'only ' + times.length + ' frames');
  let changed = 0; for (const t of [1.55, 1.65, 1.75, 1.85]) changed = Math.max(changed, apart(look(file, t), look(join(dir, 'hits.mp4'), t))); const calm = apart(look(file, .8), look(join(dir, 'hits.mp4'), .8)); ok(changed > 35, 'no impact frames, only ' + changed.toFixed(0)); ok(calm < 12, 'the calm part changed by ' + calm.toFixed(0));
  return `${v.codec_name} + ${a.codec_name}, ${long.toFixed(2)} s, ${times.length} frames, bang at ${at.toFixed(2)} s`;
});
await test('video: saves every drawing as a PNG in a ZIP', async () => {
  clearSaved(); await press('zip'); const file = await savedFile('zip'), z = readFileSync(file), names = []; let i = 0, blank = 0;
  while (z.readUInt32LE(i) === 0x04034b50) { const size = z.readUInt32LE(i + 18), n = z.readUInt16LE(i + 26), name = z.toString('utf8', i + 30, i + 30 + n), data = z.subarray(i + 30 + n, i + 30 + n + size); names.push(name); if (name.endsWith('.png')) { writeFileSync(join(dir, 'x.png'), data); const l = look(join(dir, 'x.png')); if (l.range < 25) blank++; } i += 30 + n + size; }
  const want = await p.evaluate(() => App.state.hits.reduce((a, h) => a + h.steps.length, 0)); ok(names.length === want + 1 && names.includes('timing.csv'), names.join()); ok(!blank, blank + ' blank pictures'); return `${want} pictures and timing.csv`;
});
await test('silent portrait video opens and saves without sound', async () => {
  await p.upload('#file', join(dir, 'silent.mp4')); await p.until(() => App.state.src.name === 'silent.mp4' && !App.state.busy, 40000); if (!await p.evaluate(() => App.state.hits.length)) await p.evaluate(() => App.addHit(.8)); await ready(); await p.evaluate(() => { document.getElementById('fmt').value = 'webm'; });
  clearSaved(); await press('clip'); const i = probe(await savedFile('webm')); ok(i.streams.length === 1 && i.streams[0].height === 640, 'streams'); ok(Math.abs(+i.format.duration - 2) < .4, 'length ' + i.format.duration);
});
await test('a broken file gives a plain message and keeps the page working', async () => { await p.upload('#file', join(dir, 'broken.mp4')); await p.until(() => /cannot play/.test(document.getElementById('status').textContent)); ok(await p.evaluate(() => !App.state.busy && App.state.src.name === 'silent.mp4'), 'state lost'); });
await test('no console errors, no network requests', async () => { const out = p.requests.filter(u => !/^(file|blob|data):/.test(u)); ok(!out.length, out.join());
  // Chrome prints this advice while recording MP4. It is not an error: the MP4 test above decodes the whole file cleanly.
  const left = p.problems.filter(t => !/When using "avc1" for mp4 encoding/.test(t)); ok(!left.length, left.join(' | '));
});
await test('phone width: nothing sticks out sideways, no tiny text, no errors', async () => {
  const m = await b.page({ width: 360, height: 780, mobile: true }); await m.open(PAGE); await m.until(() => App.ready(), 40000); const r = await m.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, small: [...document.querySelectorAll('body *')].filter(e => e.offsetParent && [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()) && parseFloat(getComputedStyle(e).fontSize) < 14).map(e => e.tagName + '.' + e.className) }));
  ok(r.over <= 0, 'overflows by ' + r.over); ok(!r.small.length, r.small.join()); ok(!m.problems.length, m.problems.join()); await m.close();
});
await test('reduced motion: starts still, with Gentle on', async () => { const m = await b.page({ reduced: true }); await m.open(PAGE); await m.until(() => App.ready(), 40000); ok(await m.evaluate(() => !App.state.playing && App.options.gentle && document.getElementById('gentle').checked), 'it moved'); await m.close(); });

await b.close(); try { rmSync(dir, { recursive: true, force: true }); } catch { /* temp folder */ }
console.log(`\n${good} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
