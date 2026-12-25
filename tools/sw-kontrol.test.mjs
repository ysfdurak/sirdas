// tools/sw-kontrol.mjs kırmızı/yeşil kararı (25 Aralık 2026, sessiz yeşil): geçici git deposunda gerçek akış.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BETIK = fileURLToPath(new URL('./sw-kontrol.mjs', import.meta.url));
const git = (d, ...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: d, encoding: 'utf8' }).trim();
const kos = (d, ...a) => spawnSync(process.execPath, [BETIK, ...a], { cwd: d, encoding: 'utf8' });

function depo() {
  const d = mkdtempSync(join(tmpdir(), 'sw-kontrol-'));
  git(d, 'init', '-q');
  writeFileSync(join(d, 'sw.js'), "const CACHE = 'a-1';\nconst CORE = ['./', './app.js'];\n");
  writeFileSync(join(d, 'app.js'), '1\n');
  git(d, 'add', '-A'); git(d, 'commit', '-qm', 'ilk');
  return { d, taban: git(d, 'rev-parse', 'HEAD') };
}

test('taban okunamazsa kırmızı (eskiden "atlandı" deyip 0 ile çıkıyordu)', () => {
  const { d } = depo();
  const r = kos(d, '1234567890abcdef1234567890abcdef12345678');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /okunamadı/);
});

test('önbellekteki dosya değişti, CACHE aynı: kırmızı; CACHE değişince yeşil', () => {
  const { d, taban } = depo();
  writeFileSync(join(d, 'app.js'), '2\n'); git(d, 'commit', '-qam', 'degisti');
  assert.equal(kos(d, taban).status, 1);
  writeFileSync(join(d, 'sw.js'), "const CACHE = 'a-2';\nconst CORE = ['./', './app.js'];\n"); git(d, 'commit', '-qam', 'cache');
  assert.equal(kos(d, taban).status, 0);
});

test('sıfır SHA (yeni dal) HEAD~1 ile denetlenir, atlanmaz', () => {
  const { d } = depo();
  writeFileSync(join(d, 'app.js'), '3\n'); git(d, 'commit', '-qam', 'degisti');
  assert.equal(kos(d, '0000000000000000000000000000000000000000').status, 1);
});
