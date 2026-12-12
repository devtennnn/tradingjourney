// Renders academy/src/*.svg -> academy/*.png at 2x with the site fonts (Inter + Kantumruy Pro from Google Fonts).
// Run after tools/academy_diagrams.py:  node tools/academy_render.js [name ...]   (names: render only those, e.g. news news-km)
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const DIR = path.join(__dirname, '..', 'academy'), SRC = path.join(DIR, 'src');
(async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 760, height: 460 }, deviceScaleFactor: 2 });
  const only = process.argv.slice(2);
  for (const f of fs.readdirSync(SRC).filter((x) => x.endsWith('.svg') && (!only.length || only.includes(x.slice(0, -4))))) {
    await p.setContent(`<html><head><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Kantumruy+Pro:wght@400;500;600;700&display=block"></head>
      <body style="margin:0;background:#05080c">${fs.readFileSync(path.join(SRC, f), 'utf8')}</body></html>`, { waitUntil: 'networkidle' });
    await p.evaluate(() => document.fonts.ready);
    await p.locator('svg').first().screenshot({ path: path.join(DIR, f.replace(/\.svg$/, '.png')), omitBackground: true });
    console.log(f);
  }
  await b.close();
})();
