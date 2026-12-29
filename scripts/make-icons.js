'use strict';

// Renders every model in public/shared/3d/models3d.js to public/shared/icons/<game id>.webp.
// Run after changing or adding a model:   npm run assets:icons  [id …]

const fs = require('fs');
const path = require('path');
const express = require('express');
const { chromium } = require('@playwright/test');

(async () => {
  const root = path.join(__dirname, '..', 'public');
  const out = path.join(root, 'shared', 'icons');
  const app = express();
  app.use(express.static(root));
  app.get('/blank', (req, res) => res.send('<!DOCTYPE html><title>icons</title>'));
  const server = app.listen(0);
  const browser = await chromium.launch({ args: ['--ignore-gpu-blocklist'] });
  try {
    const page = await browser.newPage();
    await page.goto('http://localhost:' + server.address().port + '/blank');
    await page.addStyleTag({ url: 'https://fonts.googleapis.com/css2?family=Inter:wght@900&display=swap' }).catch(() => {});
    await page.evaluate(() => document.fonts.load('900 40px Inter').catch(() => {}));
    for (const f of ['three.min.js', 'kit3d.js', 'models3d.js']) await page.addScriptTag({ url: '/shared/3d/' + f });
    const all = await page.evaluate(() => window.Models3D.ids);
    const wanted = process.argv.slice(2);
    fs.mkdirSync(out, { recursive: true });
    for (const id of all.filter((x) => !wanted.length || wanted.includes(x))) {
      const url = await page.evaluate((x) => window.Models3D.picture(x, 384, 'image/webp'), id);
      const file = Buffer.from(url.split(',')[1], 'base64');
      fs.writeFileSync(path.join(out, id + '.webp'), file);
      console.log(id + '.webp', Math.round(file.length / 1024) + ' KB');
    }
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
