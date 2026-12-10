// Bağımlılık geçersiz kılmaları (package.json → overrides) exceljs'i bozmasın (8 Aralık 2026).
// unzipper 0.12.5'e yükseltildi (Zip Slip açığı); archiver 6+ akış yazıcısını bozduğu için 5'te bırakıldı.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const ExcelJS = require('exceljs');

test('exceljs akış yazıcısı (archiver) ve akış okuyucusu (unzipper) çalışıyor', async () => {
  const dosya = join(mkdtempSync(join(tmpdir(), 'sirdas-')), 'a.xlsx');
  const wb = new ExcelJS.stream.xlsx.WorkbookWriter({ filename: dosya });
  wb.addWorksheet('Sayfa1').addRow(['Ayşe', 42]).commit();
  await wb.commit();
  const degerler = [];
  for await (const ws of new ExcelJS.stream.xlsx.WorkbookReader(dosya)) for await (const satir of ws) degerler.push(...satir.values.slice(1));
  assert.deepEqual(degerler, ['Ayşe', 42]);
});

test('unzipper Zip Slip düzeltmesini içeren sürümde', () => {
  const [a, b, c] = require('unzipper/package.json').version.split('.').map(Number);
  assert.ok(a > 0 || b > 12 || (b === 12 && c >= 5), 'unzipper >= 0.12.5 olmalı');
});

test('glob, ignore deseni atlanma açığını kapatan sürümde (archiver-utils üzerinden, 10 Aralık 2026)', () => {
  const [a, b, c] = require('glob/package.json').version.split('.').map(Number);
  assert.ok(a > 14 || (a === 14 && (b > 0 || c >= 6)), 'glob >= 14.0.6 olmalı');
  assert.equal(typeof require('glob').sync, 'function', 'archiver-utils glob.sync kullanır');
});
