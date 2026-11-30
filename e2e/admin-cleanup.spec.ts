import { expect, test, type Page } from '@playwright/test';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SECRET = 'test-secret-admin-cleanup';
const CLIENT_ID = 'test-client.apps.googleusercontent.com';
let server: http.Server;
let base = '';
let privateKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];

function plus(days: number) {
  const d = new Date(Date.now() + days * 86400000 + 5.5 * 3600000);
  return d.toISOString().slice(0, 10);
}

async function token(email: string, name: string) {
  return new SignJWT({ email, name, email_verified: true })
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setIssuer('https://accounts.google.com').setAudience(CLIENT_ID)
    .setSubject(email).setIssuedAt().setExpirationTime('1h').sign(privateKey);
}

async function api(urlPath: string, cookie: string, body?: unknown) {
  const res = await fetch(base + urlPath, {
    method: body ? 'POST' : 'GET',
    headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`${urlPath} ${res.status} ${JSON.stringify(json)}`);
  return json;
}

test.beforeAll(async () => {
  Object.assign(process.env, {
    GOOGLE_CLIENT_ID: CLIENT_ID, ADMIN_EMAILS: 'cadmthakkar@gmail.com', SESSION_SECRET: 'y'.repeat(48),
    APPS_SCRIPT_SECRET: SECRET, SHEET_URL: 'https://docs.google.com/spreadsheets/d/TEST/edit',
    COOKIE_INSECURE: '1', GOOGLE_ISSUERS: 'https://accounts.google.com,accounts.google.com',
  });
  const { makeGas } = await import('../access/test/gas-shim.mjs');
  const gas = makeGas(SECRET);
  const pair = await generateKeyPair('RS256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  process.env.GOOGLE_JWKS_URL = 'http://127.0.0.1:9/mock-jwks';
  const vercel = JSON.parse(await readFile(path.join(ROOT, 'vercel.json'), 'utf8'));
  server = http.createServer(async (req, res) => {
    const u = new URL(req.url || '/', 'http://127.0.0.1');
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks).toString();
    if (u.pathname === '/mock-jwks') {
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify({ keys: [jwk] }));
    }
    if (u.pathname === '/mock-script') {
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify(gas.doPost(raw)));
    }
    if (u.pathname.startsWith('/api/')) {
      const name = u.pathname.replace(/^\/api\//, '');
      const mod = await import(path.join(ROOT, 'api', `${name}.js`));
      const fn = mod[req.method || 'GET'];
      if (!fn) { res.writeHead(405); return res.end(); }
      const request = new Request(`http://127.0.0.1${u.pathname}${u.search}`, {
        method: req.method, headers: req.headers as HeadersInit, body: ['GET', 'HEAD'].includes(req.method || '') ? undefined : raw,
      });
      const out = await fn(request);
      const headers: Record<string, string | string[]> = {};
      out.headers.forEach((v: string, k: string) => { if (k !== 'set-cookie') headers[k] = v; });
      const sc = out.headers.getSetCookie();
      if (sc.length) headers['set-cookie'] = sc;
      res.writeHead(out.status, headers);
      return res.end(Buffer.from(await out.arrayBuffer()));
    }
    const rel = u.pathname === '/' ? 'index.html' : u.pathname.replace(/^\//, '');
    try {
      const data = await readFile(path.join(ROOT, vercel.outputDirectory, rel));
      res.writeHead(200);
      return res.end(data);
    } catch {
      res.writeHead(404);
      return res.end('404');
    }
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('no port');
  base = `http://127.0.0.1:${addr.port}`;
  process.env.APPS_SCRIPT_URL = `${base}/mock-script`;
  process.env.GOOGLE_JWKS_URL = `${base}/mock-jwks`;
  const adminTok = await token('cadmthakkar@gmail.com', 'Darshak Thakkar');
  const signed = await fetch(`${base}/api/auth/google`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ credential: adminTok }) });
  const cookie = signed.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const real = await api('/api/admin/codes', cookie, { action: 'create', batchNo: '32', endDate: plus(5), maxUses: 10 });
  const testCode = await api('/api/admin/codes', cookie, { action: 'create', batchNo: 'TEST', endDate: plus(5), maxUses: 5 });
  async function join(email: string, name: string, code: string) {
    const tok = await token(email, name);
    const res = await fetch(`${base}/api/auth/google`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ credential: tok }) });
    const jar = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    await api('/api/join', jar, { name, icai: 'WRO1', city: 'Rajkot', code });
  }
  await join('keep.student@gmail.com', 'Keep Person', real.code.code);
  await join('robot@test.com', 'TEST Robot', testCode.code.code);
});

test.afterAll(async () => { await new Promise((ok) => server.close(() => ok(null))); });

async function openAdmin(page: Page) {
  const tok = await token('cadmthakkar@gmail.com', 'Darshak Thakkar');
  await page.goto(`${base}/`);
  await page.evaluate(async (credential) => {
    await fetch('/api/auth/google', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ credential }) });
  }, tok);
  await page.goto(`${base}/admin.html`);
  await expect(page.getByRole('heading', { name: 'Tutor admin' })).toBeVisible();
  await expect(page.locator('[data-testid="student-delete"][data-email="robot@test.com"]')).toBeVisible();
}

test('admin can see delete buttons and must confirm before anything is removed', async ({ page }, info) => {
  await openAdmin(page);
  await expect(page.getByTestId('clear-test')).toBeVisible();
  await expect(page.getByTestId('clear-logs')).toBeVisible();
  await expect(page.locator('[data-testid="student-delete"][data-email="robot@test.com"]')).toBeVisible();
  await expect(page.locator('[data-testid="student-delete"][data-email="keep.student@gmail.com"]')).toBeVisible();
  await expect(page.locator('[data-testid="login-delete"][data-email="robot@test.com"]').first()).toBeVisible();
  const shot = async (name: string, fullPage = false) => {
    if (info.project.name !== 'chromium') return;
    const file = `/opt/cursor/artifacts/${name}.png`;
    fs.mkdirSync('/opt/cursor/artifacts', { recursive: true });
    await page.screenshot({ path: file, fullPage });
  };
  await page.getByTestId('clear-test').scrollIntoViewIfNeeded();
  await shot('admin-cleanup-buttons', true);

  await page.locator('[data-testid="student-delete"][data-email="robot@test.com"]').click();
  const dialog = page.getByTestId('confirm-dialog');
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId('confirm-body')).toContainText('robot@test.com');
  await expect(page.getByTestId('confirm-body')).toContainText('join again');
  await expect(page.getByTestId('confirm-yes')).toBeVisible();
  await shot('admin-cleanup-confirm');
  await page.getByTestId('confirm-no').click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('[data-testid="student-delete"][data-email="robot@test.com"]')).toBeVisible();

  await page.getByTestId('clear-test').click();
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId('confirm-body')).toContainText('TEST Robot');
  await expect(page.getByTestId('confirm-body')).toContainText('BTEST-');
  await expect(page.getByTestId('confirm-body')).not.toContainText('Keep Person');
  await shot('admin-clear-test-confirm');
  await page.getByTestId('confirm-yes').click();
  await expect(page.locator('#msg')).toContainText('Removed');
  await expect(page.locator('[data-testid="student-delete"][data-email="robot@test.com"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="student-delete"][data-email="keep.student@gmail.com"]')).toBeVisible();

  await page.getByTestId('clear-logs').click();
  await expect(dialog).toBeVisible();
  await page.getByTestId('confirm-yes').click();
  await expect(dialog).toBeVisible();
  await page.getByTestId('confirm-type').fill('DELETE');
  await page.getByTestId('confirm-yes').click();
  await expect(page.locator('#logins')).toContainText('No sign-ins yet');
  await expect(page.locator('[data-testid="student-delete"][data-email="keep.student@gmail.com"]')).toBeVisible();

  await page.route('**/api/admin/students', async (route) => {
    if (route.request().method() === 'POST') {
      await route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'Update the Apps Script first' }) });
      return;
    }
    await route.continue();
  });
  await page.locator('[data-testid="student-delete"][data-email="keep.student@gmail.com"]').click();
  await page.getByTestId('confirm-yes').click();
  await expect(page.locator('#msg')).toContainText('Update the Apps Script first');
  await expect(page.locator('[data-testid="student-delete"][data-email="keep.student@gmail.com"]')).toBeVisible();
});
