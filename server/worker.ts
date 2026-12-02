import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Database, transaction } from './db';
import type { Page } from './processing';
import type { Extraction } from './schema';
import type { PoolClient } from 'pg';

export async function replaceItems(client: PoolClient, id: string, items: Extraction['items']) {
  await client.query('DELETE FROM document_items WHERE document_id=$1', [id]);
  await client.query(
    `INSERT INTO document_items(document_id, position, data)
    SELECT $1, ordinality - 1, value FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY`,
    [id, JSON.stringify(items)],
  );
}
export async function logActivity(
  client: PoolClient,
  owner: string,
  id: string | null,
  action: string,
) {
  await client.query('INSERT INTO activity_logs(user_id,document_id,action) VALUES($1,$2,$3)', [
    owner,
    id,
    action,
  ]);
}
export async function claimJob(db: Database) {
  return transaction(db, async (client) => {
    const {
      rows: [doc],
    } =
      await client.query(`SELECT d.id,d.owner_id,d.language,d.mime,d.original,j.attempts FROM processing_jobs j
      JOIN documents d ON d.id=j.document_id WHERE j.lease_until IS NULL OR j.lease_until < now()
      ORDER BY j.queued_at LIMIT 1 FOR UPDATE OF d SKIP LOCKED`);
    if (!doc) return null;
    if (doc.attempts >= 3) {
      await client.query(
        "UPDATE documents SET status='FAILED',error='Processing was interrupted repeatedly.' WHERE id=$1",
        [doc.id],
      );
      await client.query('DELETE FROM processing_jobs WHERE document_id=$1', [doc.id]);
      await logActivity(client, doc.owner_id, doc.id, 'failed');
      return null;
    }
    const claim = randomUUID();
    const lease = await client.query(
      "UPDATE processing_jobs SET claim=$2,attempts=attempts+1,lease_until=now()+interval '3 minutes' WHERE document_id=$1 AND (lease_until IS NULL OR lease_until < now())",
      [doc.id, claim],
    );
    if (!lease.rowCount) return null;
    await client.query("UPDATE documents SET status='PROCESSING' WHERE id=$1", [doc.id]);
    return { ...doc, claim };
  });
}

export async function processOne(db: Database) {
  const job = await claimJob(db);
  if (!job) return false;
  let output: { pages: Page[]; data: Extraction } | undefined;
  const directory = await mkdtemp(join(tmpdir(), 'docuflow-job-'));
  try {
    const child = promisify(execFile)(
      process.execPath,
      [
        '--max-old-space-size=384',
        '--import',
        'tsx',
        fileURLToPath(new URL('./ocr-child.ts', import.meta.url)),
        job.mime,
        job.language,
      ],
      {
        timeout: 120000,
        killSignal: 'SIGKILL',
        maxBuffer: 5_000_000,
        env: { PATH: process.env.PATH, TMPDIR: directory, LC_ALL: 'C' },
      },
    );
    child.child.stdin?.on('error', () => undefined);
    child.child.stdin?.end(job.original);
    output = JSON.parse((await child).stdout);
  } catch {
    console.error('Document processing failed', job.id);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
  await transaction(db, async (client) => {
    const { rowCount } = await client.query('SELECT id FROM documents WHERE id=$1 FOR UPDATE', [
      job.id,
    ]);
    if (!rowCount) return;
    const removed = await client.query(
      'DELETE FROM processing_jobs WHERE document_id=$1 AND claim=$2',
      [job.id, job.claim],
    );
    if (!removed.rowCount) return;
    if (!output) {
      await client.query(
        "UPDATE documents SET status='FAILED',error='Could not read the document within processing limits.' WHERE id=$1",
        [job.id],
      );
      await logActivity(client, job.owner_id, job.id, 'failed');
      return;
    }
    const { pages, data } = output;
    const scores = pages.flatMap((page) => (page.confidence === null ? [] : [page.confidence]));
    const confidence = scores.length
      ? scores.reduce((sum, value) => sum + value, 0) / scores.length
      : null;
    const method = [...new Set(pages.map((page) => page.method))].join(' + ');
    await client.query(
      `UPDATE documents SET type=$2,method=$3,confidence=$4,status='NEEDS_REVIEW',
      processed_at=now(),error=NULL,version=version+1 WHERE id=$1`,
      [job.id, data.type, method, confidence],
    );
    await client.query('DELETE FROM document_pages WHERE document_id=$1', [job.id]);
    await client.query(
      `INSERT INTO document_pages(document_id,page,raw_text,method,confidence)
      SELECT $1, ordinality, value->>'text', value->>'method', (value->>'confidence')::real
      FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY`,
      [job.id, JSON.stringify(pages)],
    );
    await client.query(
      `INSERT INTO extracted_fields(document_id,initial,current_fields) VALUES($1,$2,$3)
      ON CONFLICT(document_id) DO UPDATE SET initial=EXCLUDED.initial,current_fields=EXCLUDED.current_fields`,
      [job.id, JSON.stringify(data), JSON.stringify(data.fields)],
    );
    await replaceItems(client, job.id, data.items);
    await logActivity(client, job.owner_id, job.id, 'processed');
  });
  return true;
}

export function startWorker(db: Database) {
  let stopped = false;
  async function tick() {
    if (stopped) return;
    let processed = false;
    try {
      processed = await processOne(db);
    } catch {
      console.error('Queue transaction failed');
    }
    if (!stopped) setTimeout(tick, processed ? 30 : 1200).unref();
  }
  void tick();
  return () => {
    stopped = true;
  };
}
