import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { promisify } from 'node:util';
import sharp from 'sharp';
import ExcelJS from 'exceljs';
import { MAX_BYTES } from '../server/processing';
import { randomBytes, randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import { database, migrate, type Database } from '../server/db';
import { claimJob, processOne } from '../server/worker';
import { textInvoice } from './fixtures';

const connection = process.env.TEST_DATABASE_URL;
const schema = 'qa_' + randomUUID().replaceAll('-', '');
let admin: Database, db: Database, server: Server, base: string;
const password = 'qa-synthetic-passphrase';
const json = (body: unknown) => ({
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});
function request(path: string, options: RequestInit = {}, cookie?: string) {
  const headers = new Headers(options.headers);
  headers.set('X-Docuflow-Request', '1');
  if (cookie) headers.set('Cookie', cookie);
  return fetch(base + '/api' + path, { ...options, headers });
}
function cookie(response: Response) {
  return response.headers.get('set-cookie')!.split(';')[0];
}
async function register(email: string) {
  const response = await request('/auth/register', {
    method: 'POST',
    ...json({ email, password, name: 'Sample Operator' }),
  });
  expect(response.status).toBe(201);
  return cookie(response);
}
function batch(files: { name: string; type: string; buffer: Buffer }[]) {
  const body = new FormData();
  for (const { name, type, buffer } of files)
    body.append('files', new Blob([new Uint8Array(buffer)], { type }), name);
  return { method: 'POST', body };
}
function multipart(name: string, type: string, buffer = textInvoice()) {
  return batch([{ name, type, buffer }]);
}

describe.skipIf(!connection)('PostgreSQL API and queue', () => {
  beforeAll(async () => {
    admin = database(connection!);
    await admin.query('CREATE SCHEMA ' + schema);
    const url = new URL(connection!);
    url.searchParams.set('options', '-c search_path=' + schema);
    db = database(url.toString());
    await migrate(db);
    const app = createApp(db, {
      secret: randomBytes(32).toString('hex'),
      secure: false,
      origin: 'http://127.0.0.1:8081',
    });
    await new Promise<void>((resolve, reject) => {
      server = app.listen(0, '127.0.0.1', (error) => (error ? reject(error) : resolve()));
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No listening address');
    base = 'http://127.0.0.1:' + address.port;
  });
  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    await db?.end();
    if (admin) {
      await admin.query('DROP SCHEMA ' + schema + ' CASCADE');
      await admin.end();
    }
  });
  it('registers, logs in, protects the session, rejects CSRF and revokes logout', async () => {
    expect((await request('/documents')).status).toBe(401);
    expect((await fetch(base + '/api/auth/register', { method: 'POST', ...json({}) })).status).toBe(
      403,
    );
    expect(
      (
        await request('/auth/register', {
          method: 'POST',
          headers: { Origin: 'https://example.invalid' },
        })
      ).status,
    ).toBe(403);
    const session = await register('auth@example.test');
    expect(await (await request('/auth/me', {}, session)).json()).toMatchObject({
      email: 'auth@example.test',
    });
    const bad = await request('/auth/login', {
      method: 'POST',
      ...json({ email: 'auth@example.test', password: password + 'x' }),
    });
    expect(bad.status).toBe(401);
    const login = await request('/auth/login', {
      method: 'POST',
      ...json({ email: 'auth@example.test', password }),
    });
    expect(login.status).toBe(200);
    expect(login.headers.get('set-cookie')).toMatch(/HttpOnly.*SameSite=Strict/i);
    expect((await request('/auth/logout', { method: 'POST' }, cookie(login))).status).toBe(204);
    expect((await request('/auth/me', {}, cookie(login))).status).toBe(401);
  });
  it('validates upload, recovers a claimed task, enforces ownership, saves corrections and exports', async () => {
    const owner = await register('owner@example.test');
    const stranger = await register('stranger@example.test');
    expect(await (await request('/dashboard', {}, owner)).json()).toMatchObject({
      total: 0,
      processed: 0,
      pending: 0,
      failed: 0,
      recent: [],
      distribution: [],
    });
    expect(
      (
        await request(
          '/documents',
          multipart('bad.pdf', 'application/pdf', Buffer.from('not a PDF')),
          owner,
        )
      ).status,
    ).toBe(400);
    const uploaded = await request(
      '/documents',
      multipart('synthetic.pdf', 'application/pdf'),
      owner,
    );
    expect(uploaded.status).toBe(202);
    const [{ id }] = await uploaded.json();
    const basePath = '/documents/' + id;
    expect(await (await request(basePath + '/status', {}, owner)).json()).toMatchObject({
      status: 'QUEUED',
    });
    const env = { ...process.env, TEST_WORKER_DATABASE: db.options.connectionString! };
    const args = ['--import', 'tsx', 'tests/queue-child.ts'];
    const interrupted = spawn(process.execPath, [...args, 'hold'], {
      env,
      stdio: ['ignore', 'pipe', 'inherit'],
      timeout: 10000,
      killSignal: 'SIGKILL',
    });
    const closed = once(interrupted, 'close');
    try {
      const output = await Promise.race([
        once(interrupted.stdout, 'data').then(([chunk]) => String(chunk).trim()),
        closed.then(() => {
          throw new Error('Worker exited before claiming the document.');
        }),
      ]);
      expect(output).toBe(id);
      expect(await claimJob(db)).toBeNull();
    } finally {
      interrupted.kill('SIGKILL');
      expect(await closed).toEqual([null, 'SIGKILL']);
    }
    // Advance only this job's lease to avoid a three-minute sleep. The first
    // process died with the claim in PostgreSQL; a separate process recovers it.
    await db.query(
      "UPDATE processing_jobs SET lease_until=now()-interval '1 second' WHERE document_id=$1",
      [id],
    );
    const recovered = await promisify(execFile)(process.execPath, args, { env, timeout: 15000 });
    expect(recovered.stdout.trim()).toBe('recovered');
    const doc = await (await request(basePath, {}, owner)).json();
    expect(doc).toMatchObject({
      status: 'NEEDS_REVIEW',
      method: 'PDF text',
      fields: { total: 288 },
      initial: { fields: { total: 288 } },
    });
    expect((await request(basePath + '/pages/1', {}, owner)).headers.get('content-type')).toBe(
      'image/png',
    );
    expect(await (await request('/documents?q=synthetic', {}, owner)).json()).toMatchObject({
      total: 1,
    });
    expect(await (await request('/dashboard', {}, owner)).json()).toMatchObject({
      total: 1,
      processed: 1,
      pending: 1,
      failed: 0,
    });
    expect(await (await request('/dashboard', {}, stranger)).json()).toMatchObject({
      total: 0,
      processed: 0,
    });
    for (const path of [
      basePath,
      basePath + '/file',
      basePath + '/status',
      basePath + '/pages/1',
    ]) {
      expect((await request(path, {}, stranger)).status).toBe(404);
    }
    expect((await request(basePath, { method: 'DELETE' }, stranger)).status).toBe(404);
    expect((await request(basePath + '/reprocess', { method: 'POST' }, stranger)).status).toBe(404);
    const edited = {
      type: doc.type,
      fields: { ...doc.fields, total: 300 },
      items: doc.items,
      reviewed: true,
      version: doc.version,
    };
    expect((await request(basePath, { method: 'PATCH', ...json(edited) }, stranger)).status).toBe(
      404,
    );
    expect((await request(basePath, { method: 'PATCH', ...json(edited) }, owner)).status).toBe(204);
    expect((await request(basePath, { method: 'PATCH', ...json(edited) }, owner)).status).toBe(409);
    expect(await (await request(basePath, {}, owner)).json()).toMatchObject({
      status: 'REVIEWED',
      fields: { total: 300 },
      initial: { fields: { total: 288 } },
    });
    expect(
      (
        await request(
          '/export',
          { method: 'POST', ...json({ ids: [id], format: 'json' }) },
          stranger,
        )
      ).status,
    ).toBe(404);
    const foreign = await request(
      '/documents',
      multipart('foreign.pdf', 'application/pdf'),
      stranger,
    );
    expect(foreign.status).toBe(202);
    const [{ id: foreignId }] = await foreign.json();
    for (const format of ['csv', 'xlsx', 'json']) {
      const mixed = await request(
        '/export',
        { method: 'POST', ...json({ ids: [id, foreignId], format }) },
        owner,
      );
      expect(mixed.status).toBe(404);
      const exported = await request(
        '/export',
        { method: 'POST', ...json({ ids: [id], format }) },
        owner,
      );
      expect(exported.status).toBe(200);
      expect(exported.headers.get('content-disposition')).toContain('docuflow-export.' + format);
      if (format === 'csv') expect(await exported.text()).toContain('"300"');
      else if (format === 'json')
        expect(await exported.json()).toMatchObject([{ fields: { total: 300 } }]);
      else {
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(await exported.arrayBuffer());
        expect(workbook.getWorksheet('Documents')?.getCell('K2').value).toBe(300);
      }
    }
    expect((await request('/documents/' + foreignId, { method: 'DELETE' }, stranger)).status).toBe(
      204,
    );
    expect((await request(basePath + '/reprocess', { method: 'POST' }, owner)).status).toBe(202);
    expect(await processOne(db)).toBe(true);
    expect(await (await request(basePath, {}, owner)).json()).toMatchObject({
      status: 'NEEDS_REVIEW',
      fields: { total: 288 },
    });
    expect((await request(basePath, { method: 'DELETE' }, owner)).status).toBe(204);
    expect((await request(basePath + '/file', {}, owner)).status).toBe(404);
  });
  it('enforces inclusive byte and batch caps, page and pixel limits, and atomic rejection', async () => {
    const owner = await register('limits@example.test');
    const pdf = { name: 'sample.pdf', type: 'application/pdf', buffer: textInvoice() };
    const oversized = await sharp({
      create: { width: 4100, height: 4100, channels: 3, background: 'white' },
    })
      .png()
      .toBuffer();
    const small = await sharp({
      create: { width: 32, height: 32, channels: 3, background: 'white' },
    })
      .png()
      .toBuffer();
    const invalid = [
      batch(Array.from({ length: 6 }, () => pdf)),
      multipart('pages.pdf', 'application/pdf', textInvoice(21)),
      multipart('pixels.png', 'image/png', oversized),
      multipart(
        'large.png',
        'image/png',
        Buffer.concat([small, Buffer.alloc(MAX_BYTES + 1 - small.length)]),
      ),
      batch([pdf, { ...pdf, name: 'mismatched.png', type: 'image/png' }]),
    ];
    for (const options of invalid)
      expect((await request('/documents', options, owner)).status).toBe(400);
    expect(await (await request('/documents', {}, owner)).json()).toMatchObject({ total: 0 });
    const max = await request(
      '/documents',
      multipart(
        'at-limit.png',
        'image/png',
        Buffer.concat([small, Buffer.alloc(MAX_BYTES - small.length)]),
      ),
      owner,
    );
    expect(max.status).toBe(202);
    const five = await request(
      '/documents',
      batch(Array.from({ length: 5 }, (_, i) => ({ ...pdf, name: 'file-' + i + '.pdf' }))),
      owner,
    );
    expect(five.status).toBe(202);
    expect(await five.json()).toHaveLength(5);
    expect(await (await request('/documents', {}, owner)).json()).toMatchObject({ total: 6 });
  });
});
