// End-to-end test of the Vercel gate, run locally with Node.
// MOCKED: (1) Google's signing keys - ID tokens are signed by a local RSA key served as a JWKS,
//         but the server's real jose verification (issuer, audience, expiry, email_verified) runs;
//         (2) the Apps Script web app - the real OracleLabAccess.gs runs in a Node shim with an in-memory sheet.
// Real: every api/*.js handler, cookies/sessions, vercel.json rewrites, static gate files, the built private/lab bundle.
import http from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { generateKeyPair, exportJWK, SignJWT } from 'jose';
import { makeGas } from './gas-shim.mjs';

const ROOT = path.resolve(new URL('../..', import.meta.url).pathname);
const PORT = Number(process.env.GATE_TEST_PORT || 5000 + Math.floor(Math.random() * 3000)); const BASE = `http://127.0.0.1:${PORT}`;
const CLIENT_ID = 'test-client.apps.googleusercontent.com';
const SECRET = 'test-secret-' + Math.random().toString(36).slice(2);
Object.assign(process.env, {
  GOOGLE_CLIENT_ID: CLIENT_ID, ADMIN_EMAILS: 'cadmthakkar@gmail.com', SESSION_SECRET: 'x'.repeat(40) + 'session',
  APPS_SCRIPT_URL: `${BASE}/mock-script`, APPS_SCRIPT_SECRET: SECRET, SHEET_URL: 'https://docs.google.com/spreadsheets/d/TEST/edit',
  GOOGLE_JWKS_URL: `${BASE}/mock-jwks`, COOKIE_INSECURE: '1',
});
process.chdir(ROOT);

const gas = makeGas(SECRET);
const { publicKey, privateKey } = await generateKeyPair('RS256');
const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
const other = await generateKeyPair('RS256');
const vercel = JSON.parse(await readFile('vercel.json', 'utf8'));

async function idToken(email, name, opt = {}) {
  return new SignJWT({ email, name, email_verified: opt.verified ?? true })
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setIssuer('https://accounts.google.com').setAudience(opt.aud || CLIENT_ID)
    .setSubject(email).setIssuedAt().setExpirationTime(opt.exp || '1h').sign(opt.key || privateKey);
}

function rewrite(pathname, search) {
  if (pathname === '/lab') return { redirect: '/lab/' };
  if (pathname === '/lab/') return { api: '/api/lab', search: '?p=' };
  if (pathname.startsWith('/lab/')) return { api: '/api/lab', search: '?p=' + encodeURIComponent(pathname.slice(5)) };
  if (pathname.startsWith('/api/')) return { api: pathname, search };
  return { static: pathname };
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, BASE);
  const chunks = []; for await (const c of req) chunks.push(c); const raw = Buffer.concat(chunks).toString();
  if (u.pathname === '/mock-jwks') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ keys: [jwk] })); }
  if (u.pathname === '/mock-script') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify(gas.doPost(raw))); }
  const r = rewrite(u.pathname, u.search);
  if (r.redirect) { res.writeHead(307, { location: r.redirect }); return res.end(); }
  if (r.api) {
    const name = r.api.replace(/^\/api\//, '');
    if (name.split('/').some((p) => p.startsWith('_'))) { res.writeHead(404); return res.end(); }
    let mod; try { mod = await import(path.join(ROOT, 'api', name + '.js')); } catch { res.writeHead(404); return res.end('no fn'); }
    const fn = mod[req.method]; if (!fn) { res.writeHead(405); return res.end(); }
    const request = new Request(BASE + r.api + (r.search || ''), { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : raw });
    const out = await fn(request);
    const headers = {}; out.headers.forEach((v, k) => { if (k !== 'set-cookie') headers[k] = v; });
    const sc = out.headers.getSetCookie(); if (sc.length) headers['set-cookie'] = sc;
    res.writeHead(out.status, headers); return res.end(Buffer.from(await out.arrayBuffer()));
  }
  const file = path.normalize(path.join(ROOT, vercel.outputDirectory, r.static === '/' ? 'index.html' : r.static));
  try { const d = await readFile(file); res.writeHead(200); return res.end(d); } catch { res.writeHead(404); return res.end('404'); }
});
await new Promise((ok) => server.listen(PORT, '127.0.0.1', ok));

// ---- tiny client with a cookie jar per user ----
class Client {
  constructor() { this.jar = {}; }
  async req(p, opt = {}) {
    const headers = { ...(opt.headers || {}) };
    const ck = Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join('; '); if (ck) headers.cookie = ck;
    if (opt.json) { headers['content-type'] = 'application/json'; }
    const r = await fetch(BASE + p, { method: opt.method || (opt.json ? 'POST' : 'GET'), headers, body: opt.json ? JSON.stringify(opt.json) : undefined, redirect: 'manual' });
    for (const c of r.headers.getSetCookie()) { const [kv, ...attrs] = c.split(';'); const [k, v] = kv.split('='); if (/Max-Age=0/.test(attrs.join(';')) || !v) delete this.jar[k]; else this.jar[k] = v; }
    const text = await r.text(); let body; try { body = JSON.parse(text); } catch { body = text; }
    return { status: r.status, location: r.headers.get('location'), type: r.headers.get('content-type'), body };
  }
  signIn(email, name, opt) { return idToken(email, name, opt).then((t) => this.req('/api/auth/google', { json: { credential: t } })); }
}

let pass = 0, fail = 0; const results = [];
function check(name, cond, detail = '') { (cond ? pass++ : fail++); results.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  -> ' + detail}`); }
const tab = (n) => gas.sheets[n].rows;
const plus = (days) => { const d = new Date(Date.now() + days * 86400000 + 5.5 * 3600000); return d.toISOString().slice(0, 10); };

const assets = (await readdir('private/lab/assets'));
const js = assets.find((f) => f.endsWith('.js')); const css = assets.find((f) => f.endsWith('.css'));

// 1. Public surface / unauthenticated
const anon = new Client();
let r = await anon.req('/');
check('gate page is public', r.status === 200 && /Sign in/.test(r.body) && !r.body.includes('/lab/assets'));
r = await anon.req('/lab/'); check('/lab/ without auth redirects to /', r.status === 302 && r.location === '/', JSON.stringify(r));
r = await anon.req(`/lab/assets/${js}`); check('lab JS asset blocked without auth (401)', r.status === 401, r.status);
r = await anon.req(`/lab/assets/${css}`); check('lab CSS asset blocked without auth (401)', r.status === 401, r.status);
r = await anon.req(`/api/lab?p=assets/${js}`); check('direct /api/lab asset blocked (401)', r.status === 401);
r = await anon.req(`/assets/${js}`); check('bundle not in public output (/assets 404)', r.status === 404);
r = await anon.req('/private/lab/index.html'); check('private/ not public (404)', r.status === 404);
r = await anon.req('/lab/sample-files/Google_Sheet_Logger_Apps_Script.gs'); check('lab sample files blocked', r.status === 401);
r = await anon.req('/api/admin/codes'); check('admin API blocked without auth (403)', r.status === 403);
r = await anon.req('/api/me'); check('/api/me 401 without auth', r.status === 401);
r = await anon.req('/api/join', { json: { name: 'x', icai: 'x', city: 'x', code: 'x' } }); check('join without Google sign-in refused', r.status === 401);

// 2. Token verification
r = await anon.req('/api/auth/google', { json: { credential: await idToken('evil@gmail.com', 'E', { key: other.privateKey }) } });
check('forged Google token (wrong key) rejected', r.status === 401);
r = await anon.req('/api/auth/google', { json: { credential: await idToken('cadmthakkar@gmail.com', 'D', { aud: 'other-app' }) } });
check('token for another client ID rejected', r.status === 401);
r = await anon.req('/api/auth/google', { json: { credential: await idToken('x@gmail.com', 'X', { verified: false }) } });
check('unverified Google email rejected', r.status === 401);
r = await anon.req('/api/auth/google', { json: { credential: await idToken('x@gmail.com', 'X', { exp: Math.floor(Date.now() / 1000) - 60 }) } });
check('expired Google token rejected', r.status === 401);

// 3. Admin
const admin = new Client();
r = await admin.signIn('CadmThakkar@gmail.com', 'Darshak Thakkar');
check('admin login -> admin', r.status === 200 && r.body.status === 'admin', JSON.stringify(r.body));
r = await admin.req('/api/me'); check('admin /api/me has sheet link', r.body.role === 'admin' && !!r.body.sheetUrl);
r = await admin.req('/lab/'); check('admin opens /lab/ (200 html)', r.status === 200 && /\/lab\/assets\//.test(r.body));
r = await admin.req(`/lab/assets/${js}`); check('admin gets lab JS asset', r.status === 200 && /javascript/.test(r.type));
r = await admin.req('/api/admin/codes', { json: { action: 'create', batchNo: '32', endDate: plus(5), maxUses: 2 } });
const code1 = r.body.code?.code;
check('admin creates code, format B32-DDMMYYYY-XXXX', /^B32-\d{8}-[A-HJ-NP-Z2-9]{4}$/.test(code1 || ''), JSON.stringify(r.body));
const { dd, mm, yyyy } = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(new Date()).map((x) => [{ day: 'dd', month: 'mm', year: 'yyyy' }[x.type], x.value]));
check('code date part is today IST', code1?.split('-')[1] === `${dd}${mm}${yyyy}`);
check('Codes row written (Active Yes, Used 0, Max 2)', tab('Codes').some((x) => x[2] === code1 && x[6] === 'Yes' && x[5] === 0 && x[4] === 2));
r = await admin.req('/api/admin/codes', { json: { action: 'create', batchNo: '32', endDate: '2020-01-01' } });
check('past end date refused on create', r.status === 400);
let tails = new Set(); for (let i = 0; i < 5; i++) { const x = await admin.req('/api/admin/codes', { json: { action: 'create', batchNo: '99', endDate: plus(1) } }); tails.add(x.body.code.code.slice(-4)); }
check('random tails differ', tails.size >= 4);

// 4. Student: wrong code, then valid code
const asha = new Client();
r = await asha.signIn('asha.student@gmail.com', 'Asha Patel');
check('new student -> registration form', r.body.status === 'form' && r.body.email === 'asha.student@gmail.com');
r = await asha.req('/lab/'); check('pending student cannot open lab', r.status === 302);
r = await asha.req('/api/join', { json: { name: 'Asha Patel', icai: 'wro0123456', city: 'Rajkot', code: 'B32-28112026-ZZZZ' } });
check('wrong code -> "Code not valid - ask your tutor"', r.status === 403 && r.body.message === 'Code not valid - ask your tutor', JSON.stringify(r.body));
r = await asha.req('/api/join', { json: { name: 'Asha Patel', icai: 'wro0123456', city: 'Rajkot', code: code1.toLowerCase() } });
check('valid code -> approved', r.body.status === 'approved', JSON.stringify(r.body));
const srow = tab('Students').find((x) => x[0] === 'asha.student@gmail.com');
check('Students row: Gmail, Name, ICAI, City, Batch, Access Date, Code, Status', srow && srow[1] === 'Asha Patel' && srow[2] === 'WRO0123456' && srow[3] === 'Rajkot' && srow[4] === '32' && srow[6] === code1 && srow[7] === 'Approved' && srow[8] instanceof Date, JSON.stringify(srow));
check('Used incremented to 1', tab('Codes').find((x) => x[2] === code1)[5] === 1);
r = await asha.req('/lab/'); check('approved student opens lab', r.status === 200);
r = await asha.req(`/lab/assets/${css}`); check('approved student gets assets', r.status === 200);
r = await asha.req('/api/admin/codes'); check('student blocked from admin API', r.status === 403);
r = await admin.req('/api/admin/joined?code=' + code1); check('live joined count = 1 with name', r.body.joined === 1 && r.body.names[0] === 'Asha Patel');

// 5. Returning student goes straight in
const asha2 = new Client();
r = await asha2.signIn('asha.student@gmail.com', 'Asha P');
check('returning student -> approved directly', r.body.status === 'approved');

// 6. Max uses
const b = new Client(); await b.signIn('bhavin@gmail.com', 'Bhavin');
r = await b.req('/api/join', { json: { name: 'Bhavin Shah', icai: 'WRO1', city: 'Rajkot', code: code1 } }); check('2nd student joins (2/2)', r.body.status === 'approved');
const c = new Client(); await c.signIn('chirag@gmail.com', 'Chirag');
r = await c.req('/api/join', { json: { name: 'Chirag', icai: 'WRO2', city: 'Rajkot', code: code1 } }); check('3rd student refused when code full', r.status === 403);

// 7. Close code -> students blocked with "Your batch access has ended"
r = await admin.req('/api/admin/codes', { json: { action: 'close', code: code1 } }); check('admin closes code', r.status === 200);
r = await asha.req('/lab/'); check('closed batch: reopening lab -> /?ended=1', r.status === 302 && r.location === '/?ended=1', JSON.stringify(r));
r = await asha.req(`/lab/assets/${js}`); check('closed batch: session cookie cleared, assets blocked', r.status === 401);
r = await asha2.signIn('asha.student@gmail.com', 'Asha');
check('closed batch: sign-in -> "Your batch access has ended"', r.body.status === 'ended' && r.body.message === 'Your batch access has ended');
const d = new Client(); await d.signIn('dev@gmail.com', 'Dev');
r = await d.req('/api/join', { json: { name: 'Dev', icai: 'WRO3', city: 'Rajkot', code: code1 } }); check('closed code refused for new student', r.status === 403);

// 8. Expired code
r = await admin.req('/api/admin/codes', { json: { action: 'create', batchNo: '33', endDate: plus(2), maxUses: 60 } }); const code2 = r.body.code.code;
const e = new Client(); await e.signIn('esha@gmail.com', 'Esha');
r = await e.req('/api/join', { json: { name: 'Esha', icai: 'WRO4', city: 'Rajkot', code: code2 } }); check('B33 student joins', r.body.status === 'approved');
tab('Codes').find((x) => x[2] === code2)[3] = '01-01-2026'; // simulate the end date passing
r = await e.req('/lab/'); check('expired batch: reopening lab blocked', r.status === 302 && r.location === '/?ended=1');
const f = new Client(); await f.signIn('farhan@gmail.com', 'Farhan');
r = await f.req('/api/join', { json: { name: 'Farhan', icai: 'WRO5', city: 'Rajkot', code: code2 } }); check('expired code refused for new student', r.status === 403 && r.body.message === 'Code not valid - ask your tutor');
// ended student can join a NEW valid batch
r = await admin.req('/api/admin/codes', { json: { action: 'create', batchNo: '34', endDate: plus(3) } }); const code3 = r.body.code.code;
r = await e.signIn('esha@gmail.com', 'Esha'); check('ended student sees ended message + form', r.body.status === 'ended');
r = await e.req('/api/join', { json: { name: 'Esha', icai: 'WRO4', city: 'Rajkot', code: code3 } }); check('ended student re-joins with new batch code', r.body.status === 'approved');
check('no duplicate Students row', tab('Students').filter((x) => x[0] === 'esha@gmail.com').length === 1);

// 9. Regenerate
r = await admin.req('/api/admin/codes', { json: { action: 'regenerate', code: code3 } }); const code3b = r.body.code?.code;
check('regenerate makes a new B34 code', /^B34-\d{8}-[A-HJ-NP-Z2-9]{4}$/.test(code3b || '') && code3b !== code3);
r = await e.req('/lab/'); check('student of regenerated code keeps access', r.status === 200);
const g = new Client(); await g.signIn('gita@gmail.com', 'Gita');
r = await g.req('/api/join', { json: { name: 'Gita', icai: 'WRO6', city: 'Rajkot', code: code3 } }); check('old (replaced) code refused', r.status === 403);
r = await g.req('/api/join', { json: { name: 'Gita', icai: 'WRO6', city: 'Rajkot', code: code3b } }); check('new code works', r.body.status === 'approved');

// 10. Tampered cookie
const t = new Client(); t.jar.lab_session = asha.jar.lab_session || (await (async () => { const x = new Client(); await x.signIn('gita@gmail.com', 'G'); return x.jar.lab_session; })());
t.jar.lab_session = t.jar.lab_session.slice(0, -3) + 'abc';
r = await t.req(`/lab/assets/${js}`); check('tampered session cookie rejected', r.status === 401);

// 11. Brute-force lockout
const h = new Client(); await h.signIn('hacker@gmail.com', 'H');
for (let i = 0; i < 10; i++) await h.req('/api/join', { json: { name: 'H', icai: 'W', city: 'R', code: `B32-28112026-AA${i}A` } });
r = await h.req('/api/join', { json: { name: 'H', icai: 'W', city: 'R', code: code3b } }); check('10 wrong codes in an hour -> locked even with a valid code', r.status === 403 && /Too many/.test(r.body.message));

// 12. Lists and log
r = await admin.req('/api/admin/codes'); check('codes list with states', r.body.codes.length >= 8 && r.body.codes.some((x) => x.code === code1 && x.state === 'closed') && r.body.codes.some((x) => x.code === code2 && x.state === 'expired'));
r = await admin.req('/api/admin/logins'); check('recent logins list (newest first)', r.body.logins.length > 10 && r.body.logins[0].gmail === 'hacker@gmail.com');
const log = tab('Login Log');
check('Login Log has Allowed + Blocked rows with reasons', log.some((x) => x[4] === 'Allowed' && /Joined with code/.test(x[5])) && log.some((x) => x[4] === 'Blocked' && /Code not found/.test(x[5])) && log.some((x) => x[4] === 'Blocked' && /Batch access ended/.test(x[5])) && log.some((x) => /Admin/.test(x[5])));
check('Login Log times read back as IST date-time even when Sheets stores a Date', log[1][0] instanceof Date && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(r.body.logins[0].time), r.body.logins[0].time);
for (const row of log) if (row[1] === 'hacker@gmail.com') row[0] = new Date(row[0].getTime() - 2 * 3600000); // wrong tries now 2 h old
r = await h.req('/api/join', { json: { name: 'H', icai: 'W', city: 'R', code: code3b } }); check('wrong tries older than 1 hour no longer lock', r.body.status === 'approved', JSON.stringify(r.body));
r = await anon.req('/mock-script', { json: { action: 'listCodes', secret: 'wrong' } }); check('Apps Script rejects wrong secret', r.body.ok === false && r.body.error === 'unauthorised');

// 13. Admin cleanup. Still the in-memory sheet; nothing here talks to Google.
r = await anon.req('/api/admin/students'); check('student list blocked without auth', r.status === 403);
r = await anon.req('/api/admin/students', { json: { email: 'asha.student@gmail.com' } }); check('delete student blocked without auth', r.status === 403);
r = await anon.req('/api/admin/logins', { json: { action: 'clearAll' } }); check('clear logs blocked without auth', r.status === 403);
r = await anon.req('/api/admin/cleanup', { json: { action: 'clearTest' } }); check('clear TEST blocked without auth', r.status === 403);
r = await asha.req('/api/admin/students', { json: { email: 'asha.student@gmail.com' } }); check('student cannot delete a student', r.status === 403);
r = await asha.req('/api/admin/cleanup', { json: { action: 'previewTest' } }); check('student cannot preview TEST rows', r.status === 403);

r = await admin.req('/api/admin/codes', { json: { action: 'create', batchNo: '40', endDate: plus(4), maxUses: 10 } });
const code40 = r.body.code.code;
const keep = new Client(); await keep.signIn('keep.student@gmail.com', 'Keep Person');
r = await keep.req('/api/join', { json: { name: 'Keep Person', icai: 'WRO40', city: 'Rajkot', code: code40 } }); check('keep student joins', r.body.status === 'approved');
const gone = new Client(); await gone.signIn('gone.student@gmail.com', 'Gone Person');
r = await gone.req('/api/join', { json: { name: 'Gone Person', icai: 'WRO41', city: 'Rajkot', code: code40 } }); check('gone student joins', r.body.status === 'approved');
const greatest = new Client(); await greatest.signIn('greatest.student@gmail.com', 'Greatest Shah');
r = await greatest.req('/api/join', { json: { name: 'Greatest Shah', icai: 'WRO42', city: 'Rajkot', code: code40 } }); check('name containing est but not TEST joins', r.body.status === 'approved');
check('three students on batch 40', tab('Students').filter((x) => x[4] === '40').length === 3);
r = await admin.req('/api/admin/students', { json: { email: 'gone.student@gmail.com' } });
check('delete student by email', r.status === 200 && r.body.deleted === 1, JSON.stringify(r.body));
check('other students stay after one delete', tab('Students').some((x) => x[0] === 'keep.student@gmail.com') && tab('Students').some((x) => x[0] === 'greatest.student@gmail.com') && !tab('Students').some((x) => x[0] === 'gone.student@gmail.com'));
check('deleting a student frees one seat', tab('Codes').find((x) => x[2] === code40)[5] === 2);
r = await gone.signIn('gone.student@gmail.com', 'Gone Person');
check('deleted student must join again', r.body.status === 'form', JSON.stringify(r.body));
r = await gone.req('/api/join', { json: { name: 'Gone Person', icai: 'WRO41', city: 'Rajkot', code: code40 } });
check('deleted student can join again with a code', r.body.status === 'approved', JSON.stringify(r.body));
check('re-join did not duplicate the student', tab('Students').filter((x) => x[0] === 'gone.student@gmail.com').length === 1);

const logBody = (email, reason) => JSON.stringify({ secret: SECRET, action: 'log', email, name: 'Dup', batch: '40', result: 'Blocked', reason });
gas.doPost(logBody('dup@gmail.com', 'Code not found'));
gas.doPost(logBody('dup@gmail.com', 'Code full'));
r = await admin.req('/api/admin/logins');
const full = r.body.logins.find((l) => l.gmail === 'dup@gmail.com' && l.reason === 'Code full');
const beforeDelete = tab('Login Log').length;
r = await admin.req('/api/admin/logins', { json: { action: 'delete', time: full.time, email: full.gmail, name: full.name, batch: full.batch, result: full.result, reason: full.reason } });
check('delete one sign-in by time and email', r.status === 200 && r.body.deleted === 1, JSON.stringify(r.body));
gas.doPost(logBody('later@gmail.com', 'Code not found'));
check('same-second twin with a different reason stays, and a later row is not the one removed', tab('Login Log').some((x) => x[1] === 'dup@gmail.com' && x[5] === 'Code not found') && !tab('Login Log').some((x) => x[1] === 'dup@gmail.com' && x[5] === 'Code full') && tab('Login Log').some((x) => x[1] === 'later@gmail.com') && tab('Login Log').length === beforeDelete);

r = await admin.req('/api/admin/codes', { json: { action: 'create', batchNo: 'TEST', endDate: plus(3), maxUses: 5 } });
const testCode = r.body.code.code;
check('TEST batch code was created', /^BTEST-/.test(testCode || ''), testCode);
const robot = new Client(); await robot.signIn('robot@test.com', 'TEST Robot');
r = await robot.req('/api/join', { json: { name: 'TEST Robot', icai: 'TEST1', city: 'Rajkot', code: testCode } });
check('TEST student joins', r.body.status === 'approved', JSON.stringify(r.body));
r = await admin.req('/api/admin/cleanup', { json: { action: 'previewTest' } });
check('preview names the TEST student and code and not Keep', r.status === 200 && r.body.students >= 1 && r.body.codes >= 1 && r.body.studentSamples.some((s) => /TEST Robot/.test(s)) && r.body.codeSamples.some((s) => s.includes(testCode)) && !r.body.studentSamples.some((s) => /Keep Person/.test(s)), JSON.stringify(r.body));
const keepBefore = tab('Students').filter((x) => x[0] === 'keep.student@gmail.com').length;
r = await admin.req('/api/admin/cleanup', { json: { action: 'clearTest' } });
check('clear TEST removes the test student, sign-ins and code', r.status === 200 && r.body.students >= 1 && r.body.codes >= 1, JSON.stringify(r.body));
check('real students and the word Greatest stay', tab('Students').filter((x) => x[0] === 'keep.student@gmail.com').length === keepBefore && tab('Students').some((x) => x[0] === 'greatest.student@gmail.com') && !tab('Students').some((x) => x[0] === 'robot@test.com') && !tab('Codes').some((x) => x[2] === testCode));
check('TEST sign-ins are gone and a real sign-in stays', !tab('Login Log').some((x) => /TEST Robot/i.test(String(x[2])) || x[1] === 'robot@test.com') && tab('Login Log').some((x) => x[1] === 'keep.student@gmail.com'));

const studentsBeforeClear = tab('Students').length;
r = await admin.req('/api/admin/logins', { json: { action: 'clearAll' } });
check('clear all sign-in logs', r.status === 200 && r.body.deleted > 0 && tab('Login Log').length === 1, JSON.stringify({ deleted: r.body.deleted, rows: tab('Login Log').length }));
check('clearing logs does not remove students or codes', tab('Students').length === studentsBeforeClear && tab('Codes').some((x) => x[2] === code40));

const origDoPost = gas.doPost.bind(gas);
gas.doPost = (raw) => {
  const b = JSON.parse(raw);
  if (b.action === 'deleteStudent' && b.email === 'legacy@probe') return { ok: false, error: 'unknown action' };
  return origDoPost(raw);
};
r = await admin.req('/api/admin/students', { json: { email: 'legacy@probe' } });
check('old Apps Script says to update it, and does not pretend the row was deleted', r.status === 409 && r.body.error === 'Update the Apps Script first' && tab('Students').some((x) => x[0] === 'keep.student@gmail.com'), JSON.stringify(r.body));
gas.doPost = origDoPost;

console.log(results.join('\n'));
console.log(`\n${pass} passed, ${fail} failed`);
server.close();
process.exit(fail ? 1 : 0);
