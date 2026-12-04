#!/usr/bin/env node
// Downscale + recompress every raster photo in photos/ to web size.
//   - Resizes so the longest edge is <= MAX_WIDTH (never upscales)
//   - Re-encodes to WebP at QUALITY
//   - Replaces the original file with the .webp version (git keeps the original
//     in history, so this is reversible)
// SVG placeholders are left untouched. Re-runnable: a photo already at/below the
// target that's already .webp is skipped unless --force is passed.
//
// Usage:  node scripts/optimize-photos.js [--force] [--dry]
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const DIR = path.join(__dirname, '..', 'photos');
const MAX_WIDTH = 1280;   // 2x the ~540px desktop frame / covers high-DPR mobile
const QUALITY = 80;
const RASTER = /\.(jpe?g|png|webp)$/i;

const force = process.argv.includes('--force');
const dry = process.argv.includes('--dry');

const kb = n => (n / 1024).toFixed(0) + 'K';
const mb = n => (n / 1024 / 1024).toFixed(1) + 'M';

(async () => {
  const files = fs.readdirSync(DIR).filter(f => RASTER.test(f)).sort();
  let inTotal = 0, outTotal = 0, converted = 0, skipped = 0, removed = [];

  for (const file of files) {
    const src = path.join(DIR, file);
    const inBuf = fs.readFileSync(src);
    inTotal += inBuf.length;

    const meta = await sharp(inBuf).metadata();
    const alreadyWebp = /\.webp$/i.test(file);
    const alreadySmall = (meta.width || 0) <= MAX_WIDTH;
    if (alreadyWebp && alreadySmall && !force) {
      outTotal += inBuf.length; skipped++;
      continue;
    }

    const outBuf = await sharp(inBuf)
      .rotate()                                   // bake in EXIF orientation
      .resize({ width: MAX_WIDTH, withoutEnlargement: true })
      .webp({ quality: QUALITY })
      .toBuffer();

    const outName = file.replace(RASTER, '.webp');
    const outPath = path.join(DIR, outName);
    outTotal += outBuf.length;
    converted++;

    const tag = outBuf.length < inBuf.length ? '' : '  (grew — kept anyway)';
    console.log(`  ${file}  ${kb(inBuf.length)} -> ${outName} ${kb(outBuf.length)}${tag}`);

    if (!dry) {
      fs.writeFileSync(outPath, outBuf);
      if (outName !== file) { fs.unlinkSync(src); removed.push(file); }  // drop the old .jpg/.png
    }
  }

  console.log(`\n${converted} converted, ${skipped} already optimized`);
  console.log(`Total: ${mb(inTotal)} -> ${mb(outTotal)}  (${(100 * (1 - outTotal / inTotal)).toFixed(0)}% smaller)`);
  if (removed.length) console.log(`Removed ${removed.length} original raster file(s) — recoverable via git.`);
  if (dry) console.log('(dry run — nothing written)');
})().catch(e => { console.error(e); process.exit(1); });
