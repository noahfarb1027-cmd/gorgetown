// Renders the landing backdrop photos (client/public/landing/<season>-{day,dusk,night}.webp) at the attract camera's pose.
// WebP q80 (first-paint path: ~30 % smaller than the q80 JPEGs it replaced at the same look).
// usage: node scripts/qa/landing_backdrop.cjs <baseUrl> <outDir>   (needs python3 + PIL for the webp encode)
const { chromium } = require('playwright'); const { execFileSync } = require('child_process'); const path = require('path');
const [base = 'http://127.0.0.1:4173', out = 'client/public/landing'] = process.argv.slice(2);
const HOURS = { day: 13.5, dusk: 16.9, night: 21.5 };
// dusk = ~20 min before that date's sunset (Ithaca)
const DUSK = { winter: 16.95, spring: 19.85, summer: 20.35, fall: 18.1 };
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
// one date per season (Ithaca): matches index.html's month → season pick
const SEASONS = { winter: '2027-01-28', spring: '2027-05-05', summer: '2027-07-15', fall: '2026-10-14' };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  for (const [sn, date] of Object.entries(SEASONS)) for (const [kk, h] of Object.entries(HOURS)) {
    const k = `${sn}-${kk}`; if (ONLY.length && !ONLY.includes(k)) continue;
    const hour = kk === 'dusk' ? DUSK[sn] : h;
    const p = await b.newPage({ viewport: { width: 1600, height: 1000 } });
    await p.goto(`${base}/?shot=1&hour=${hour}&date=${date}&wx=clear`, { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(() => document.body.classList.contains('gt-live'), null, { timeout: 600000 });
    await p.waitForTimeout(6000);
    await p.addStyleTag({ content: '#ui{display:none!important}' });
    await p.waitForTimeout(1500);
    const png = path.join(out, k + '.png');
    await p.screenshot({ path: png });
    execFileSync('python3', ['-c', `from PIL import Image;im=Image.open('${png}').convert('RGB');im.save('${png.replace('.png', '.webp')}',quality=80,method=6)`]);
    require('fs').unlinkSync(png); console.log('wrote', k); await p.close();
  }
  await b.close();
})();
