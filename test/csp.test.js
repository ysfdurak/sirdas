// CSP: site sayfalarında satır içi betik yalnız özetiyle çalışır ('unsafe-inline' yok). Aralık 2026 portföy taraması.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const path = require('node:path');

for (const f of ['index.html', 'en/index.html']) {
  test(`${f}: script-src 'unsafe-inline' yok, her satır içi betiğin özeti CSP'de`, () => {
    const t = readFileSync(path.join(__dirname, '..', f), 'utf8');
    const csp = t.match(/Content-Security-Policy" content="([^"]+)"/)[1];
    const script = csp.match(/script-src([^;]*)/)[1];
    assert.ok(!script.includes("'unsafe-inline'"), script);
    for (const m of t.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
      const oz = `'sha256-${createHash('sha256').update(m[1], 'utf8').digest('base64')}'`;
      assert.ok(script.includes(oz), `özet eksik: ${m[1].slice(0, 40)}`);
    }
  });
}
