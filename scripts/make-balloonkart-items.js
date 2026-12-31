'use strict';

// Renders Balloon Kart's weapons (public/balloonkart/js/models.js) to public/balloonkart/img/<weapon>.webp,
// so the phones and the Host's panels show the same thing the karts carry.
// Run after changing a weapon:   npm run assets:balloonkart

const fs = require('fs');
const path = require('path');
const express = require('express');
const { chromium } = require('@playwright/test');

(async () => {
  const root = path.join(__dirname, '..', 'public'), out = path.join(root, 'balloonkart', 'img');
  const app = express();
  app.use(express.static(root));
  app.get('/blank', (_req, res) => res.send('<!DOCTYPE html><title>weapons</title>'));
  const server = app.listen(0), browser = await chromium.launch({ args: ['--ignore-gpu-blocklist'] });
  try {
    const page = await browser.newPage();
    await page.goto(`http://localhost:${server.address().port}/blank`);
    for (const f of ['shared/3d/three.min.js', 'shared/3d/kit3d.js', 'shared/3d/models3d.js', 'balloonkart/js/models.js']) await page.addScriptTag({ url: `/${f}` });
    fs.mkdirSync(out, { recursive: true });
    for (const type of await page.evaluate(() => Object.keys(window.BalloonModels.COLORS))) {
      const url = await page.evaluate((t) => window.BalloonModels.picture(t, 320), type);
      const file = Buffer.from(url.split(',')[1], 'base64');
      fs.writeFileSync(path.join(out, `${type}.webp`), file);
      console.log(`${type}.webp`, Math.round(file.length / 1024), 'KB');
    }
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
