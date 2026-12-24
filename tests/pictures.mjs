// Redraws the README pictures from the tool itself: node tests/pictures.mjs
import { writeFileSync } from 'node:fs';
import { launch } from './browser.mjs';
const PAGE = new URL('../index.html', import.meta.url).href, out = n => new URL('../docs/' + n, import.meta.url), wait = ms => new Promise(r => setTimeout(r, ms));
const b = await launch(), p = await b.page({ width: 1440, height: 900 });
await p.open(PAGE); await p.until(() => App.ready(), 40000);
const styles = await p.evaluate(async () => {
  const W = 1280, H = 720, w = 800, h = 450, c = Engine.mk(w * 2, h * 3), x = c.getContext('2d'), g = await App.state.src.grab(1.02, W, H), o = { ...App.options, focus: { x: .5, y: .415 } };
  [['Demo scene'], ['Negative', 'negative', 7], ['Ink', 'ink', 4, 1], ['Speed', 'speed', 12], ['Burst', 'burst', 27], ['Slash', 'slash', 6]].forEach(([label, style, seed, flip], i) => {
    const X = i % 2 * w, Y = (i / 2 | 0) * h; x.drawImage(style ? Engine.render(g, { style, seed, flip: !!flip }, o, W, H) : g, X, Y, w, h);
    x.font = '600 26px "Segoe UI",system-ui,sans-serif'; const m = x.measureText(label).width; x.fillStyle = '#fff'; x.fillRect(X + 16, Y + 16, m + 28, 42); x.fillStyle = '#111418'; x.fillText(label, X + 30, Y + 46);
  });
  x.fillStyle = '#fff'; x.fillRect(w - 4, 0, 8, h * 3); x.fillRect(0, h - 4, w * 2, 8); x.fillRect(0, h * 2 - 4, w * 2, 8); return c.toDataURL('image/jpeg', .86);
});
writeFileSync(out('styles.jpg'), Buffer.from(styles.split(',')[1], 'base64'));
await p.evaluate(() => App.hold(3)); await wait(700); writeFileSync(out('desktop.png'), await p.shot());
const m = await b.page({ width: 390, height: 844, mobile: true, scale: 2 }); await m.open(PAGE); await m.until(() => App.ready(), 40000); await m.evaluate(() => App.hold(6)); await wait(700); writeFileSync(out('phone.png'), await m.shot());
await b.close(); console.log('docs/styles.jpg, docs/desktop.png, docs/phone.png');
