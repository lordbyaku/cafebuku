// Buat / reset akun superadmin langsung di database (hanya pemilik akun Cloudflare yang bisa menjalankan).
//   node scripts/superadmin.mjs <email> [--local]
// Email harus ada di SUPERADMIN_EMAILS (wrangler.jsonc). Password diketik di terminal, tidak disimpan & tidak ditampilkan.
import { createInterface } from 'node:readline';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, unlinkSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashSecret } from '../src/lib/crypto.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const email = (process.argv[2] || '').trim().toLowerCase();
const local = process.argv.includes('--local');
const cfg = readFileSync(join(root, 'wrangler.jsonc'), 'utf8');
let list = (cfg.match(/"SUPERADMIN_EMAILS":\s*"([^"]*)"/) || [])[1] || '';
// --local: email superadmin uji dari .dev.vars juga diterima (mis. admin@relapos.local)
if (local) { try { list += ',' + ((readFileSync(join(root, '.dev.vars'), 'utf8').match(/^SUPERADMIN_EMAILS=(.*)$/m) || [])[1] || ''); } catch { /* tanpa .dev.vars */ } }
const allowed = list.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
if (!email || !allowed.includes(email)) { console.error(`Pakai: node scripts/superadmin.mjs <email>\nEmail harus salah satu dari SUPERADMIN_EMAILS: ${allowed.join(', ')}`); process.exit(1); }
const iter = Number((cfg.match(/"PBKDF2_ITERATIONS":\s*"(\d+)"/) || [])[1] || 60000);

// Baca jawaban (password disamarkan). Satu readline untuk semua pertanyaan agar stdin ditutup sekali saja.
const tty = !!process.stdin.isTTY;
const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: tty });
let hidden = false;
// Saat mengetik password, karakter yang di-echo diganti '*'
rl._writeToOutput = s => { process.stdout.write(hidden ? s.replace(/[^\r\n]/g, '*') : s); };
const lines = rl[Symbol.asyncIterator]();
async function ask(q, hide = false) {
    process.stdout.write(q);
    hidden = hide;
    const { value } = await lines.next();
    hidden = false;
    if (!tty || hide) process.stdout.write('\n');
    return value || '';
}

const name = (await ask('Nama: ')).trim() || 'Admin ReLa';
const pw = await ask('Password (min. 10 karakter): ', true);
const pw2 = await ask('Ulangi password: ', true);
rl.close();
if (pw.length < 10) { console.error('Password terlalu pendek'); process.exit(1); }
if (pw2 !== pw) { console.error('Password tidak sama'); process.exit(1); }

const hash = await hashSecret(pw, iter);
const q = s => "'" + String(s).replace(/'/g, "''") + "'";
const now = Date.now();
const sql = `INSERT INTO users (email, password_hash, name, tenant_id, role, created_at) VALUES (${q(email)}, ${q(hash)}, ${q(name)}, NULL, 'owner', ${now})
  ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash, is_active = 1;
UPDATE refresh_tokens SET revoked_at = ${now} WHERE user_id = (SELECT id FROM users WHERE email = ${q(email)}) AND revoked_at IS NULL;
`;

// SQL lewat file sementara (tanpa shell → aman dari pemotongan argumen di Windows; hash tidak tampil di layar)
const dir = mkdtempSync(join(tmpdir(), 'relapos-'));
const file = join(dir, 'superadmin.sql');
writeFileSync(file, sql, { mode: 0o600 });
let res;
try {
    res = spawnSync(process.execPath, [join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js'), 'd1', 'execute', 'relapos-core', local ? '--local' : '--remote', '--file', file, '--yes'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
} finally {
    try { unlinkSync(file); } catch { }
}
if (res.status !== 0) {
    console.error('Gagal menyimpan ke database:\n' + String(res.stderr || res.stdout || res.error || '').replace(/pbkdf2\$[^'\s]+/g, '[hash]').slice(-1500));
    process.exit(1);
}
console.log(`Superadmin ${email} siap (${local ? 'lokal' : 'produksi'}). Login di aplikasi dengan email & password tadi; sesi lama akun ini dicabut.`);
