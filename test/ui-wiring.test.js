import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { packageExtension } from '../scripts/package.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readZipEntries(zipBuf) {
  const entries = [];
  let offset = 0;
  while (offset + 4 <= zipBuf.length && zipBuf.readUInt32LE(offset) === 0x04034b50) {
    const method = zipBuf.readUInt16LE(offset + 8);
    const compSize = zipBuf.readUInt32LE(offset + 18);
    const uncompSize = zipBuf.readUInt32LE(offset + 22);
    const nameLen = zipBuf.readUInt16LE(offset + 26);
    const extraLen = zipBuf.readUInt16LE(offset + 28);
    const name = zipBuf.subarray(offset + 30, offset + 30 + nameLen).toString('utf8');
    const dataStart = offset + 30 + nameLen + extraLen;
    const compData = zipBuf.subarray(dataStart, dataStart + compSize);
    const rawData = method === 8 ? zlib.inflateRawSync(compData) : compData;
    assert.equal(rawData.length, uncompSize, `Size mismatch for ${name}`);
    entries.push({ name, rawData });
    offset = dataStart + compSize;
  }
  return entries;
}

test('manifest.json is valid MV3, fits store length limits, and all referenced files and icon sizes exist', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.name.length > 0 && manifest.name.length <= 75);
  assert.ok(manifest.description.length > 0 && manifest.description.length <= 132);
  assert.ok(fs.existsSync(path.join(ROOT, manifest.side_panel.default_path)));
  assert.ok(fs.existsSync(path.join(ROOT, manifest.background.service_worker)));

  for (const [size, relPath] of Object.entries(manifest.icons)) {
    const buf = fs.readFileSync(path.join(ROOT, relPath));
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    assert.equal(width, Number(size), `${relPath} width`);
    assert.equal(height, Number(size), `${relPath} height`);
  }
});

test('every DOM id referenced by sidepanel.js exists in sidepanel.html with no inline handlers', () => {
  const html = fs.readFileSync(path.join(ROOT, 'sidepanel.html'), 'utf8');
  const js = fs.readFileSync(path.join(ROOT, 'sidepanel.js'), 'utf8');

  const ids = [...js.matchAll(/getElementById\('([^']+)'\)/g)].map((m) => m[1]);
  assert.ok(ids.length > 0);
  const missing = ids.filter((id) => !html.includes(`id="${id}"`));
  assert.deepEqual(missing, []);

  // Ensure MV3 CSP compliance: no inline event handler attributes
  assert.equal(/\son[a-z]+\s*=/i.test(html), false);
});

test('store assets have exact PNG dimensions and packageExtension produces a clean POSIX ZIP', () => {
  const icon300 = fs.readFileSync(path.join(ROOT, 'store-assets', 'icon-300.png'));
  assert.equal(icon300.readUInt32BE(16), 300);
  assert.equal(icon300.readUInt32BE(20), 300);

  const promo = fs.readFileSync(path.join(ROOT, 'store-assets', 'promo-small-440x280.png'));
  assert.equal(promo.readUInt32BE(16), 440);
  assert.equal(promo.readUInt32BE(20), 280);

  const largePromo = fs.readFileSync(path.join(ROOT, 'store-assets', 'promo-large-1400x560.png'));
  assert.equal(largePromo.readUInt32BE(16), 1400);
  assert.equal(largePromo.readUInt32BE(20), 560);

  const { outPath } = packageExtension();
  const zipBuf = fs.readFileSync(outPath);
  const entries = readZipEntries(zipBuf);
  const names = entries.map((e) => e.name);

  assert.ok(names.includes('manifest.json'));
  assert.ok(names.includes('background.js'));
  assert.ok(names.includes('sidepanel.html'));
  assert.ok(names.includes('core/planner.js'));
  assert.ok(names.includes('icons/icon-128.png'));

  // Strictly POSIX forward slashes and no dev/docs/test files shipped in store ZIP
  for (const entry of entries) {
    assert.equal(entry.name.includes('\\'), false, `Backslash in ZIP path: ${entry.name}`);
    assert.equal(entry.name.startsWith('test/'), false);
    assert.equal(entry.name.startsWith('store-assets/'), false);
    assert.equal(entry.name.startsWith('scripts/'), false);
    assert.equal(entry.name.endsWith('.md'), false);
    assert.notEqual(entry.name, 'package.json');

    const diskContent = fs.readFileSync(path.join(ROOT, entry.name));
    assert.deepEqual(entry.rawData, diskContent, `Byte mismatch for ${entry.name}`);
  }
});
