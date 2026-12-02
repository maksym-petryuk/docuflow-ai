import express, { type ErrorRequestHandler } from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import cookieParser from 'cookie-parser';
import multer from 'multer';
import { z } from 'zod';
import { authentication, hashPassword, samePassword, userColumns } from './auth';
import { type Database, transaction } from './db';
import { exportDocuments } from './export';
import { DocumentError, MAX_BYTES, previewPdf, validateFile } from './processing';
import { credentials, extraction, fields, formats, item, profile, statuses, types } from './schema';
import { logActivity, replaceItems } from './worker';

const listColumns =
  'd.id,d.name,d.mime,d.type,d.status,d.method,d.confidence,d.created_at,d.processed_at,d.version,d.error';
const detailFields = `e.current_fields AS fields, COALESCE((SELECT jsonb_agg(i.data ORDER BY i.position)
  FROM document_items i WHERE i.document_id=d.id),'[]') AS items`;
const sortSql = {
  newest: 'd.created_at DESC,d.id',
  oldest: 'd.created_at ASC,d.id',
  name: 'lower(d.name),d.id',
  total: "(e.current_fields->>'total')::numeric DESC NULLS LAST,d.id",
};
class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
function missing(): never {
  throw new HttpError(404, 'Document not found.');
}
const uploadFiles = multer({
  // Busboy emits its limit event when a part or byte count reaches the configured value.
  limits: { fileSize: MAX_BYTES + 1, files: 5, fields: 0, parts: 6 },
  storage: multer.memoryStorage(),
}).array('files', 5);
const listQuery = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  q: z.string().max(100).default(''),
  status: z.enum(statuses).optional(),
  type: z.enum(types).optional(),
  sort: z.enum(['newest', 'oldest', 'name', 'total']).default('newest'),
});

export function createApp(
  db: Database,
  config: { secret: string; secure: boolean; origin: string },
) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet({ strictTransportSecurity: config.secure ? undefined : false }));
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(express.json({ limit: '256kb' }), cookieParser());
  app.use('/api', (req, res, next) => {
    const origin = req.get('Origin');
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      (req.get('X-Docuflow-Request') !== '1' || (origin && origin !== config.origin))
    ) {
      res.status(403).json({ error: 'Request origin could not be verified.' });
      return;
    }
    next();
  });
  const auth = authentication(db, config.secret, config.secure);
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many sign-in attempts. Try again later.' },
  });
  app.get('/api/health', async (_req, res) => {
    try {
      await db.query('SELECT 1');
      res.json({ status: 'ok' });
    } catch {
      res.status(503).json({ status: 'unavailable' });
    }
  });
  app.post('/api/auth/register', authLimiter, async (req, res) => {
    const { email, password, name } = credentials
      .extend({ name: profile.shape.name })
      .parse(req.body);
    const encoded = await hashPassword(password);
    const {
      rows: [user],
    } = await db.query(
      `INSERT INTO users(email,password,name) VALUES($1,$2,$3)
      ON CONFLICT(email) DO NOTHING RETURNING ${userColumns}`,
      [email, encoded, name],
    );
    if (!user) throw new HttpError(409, 'This email is already registered.');
    await auth.issue(res, user.id);
    res.status(201).json(user);
  });
  app.post('/api/auth/login', authLimiter, async (req, res) => {
    const { email, password } = credentials.parse(req.body);
    const {
      rows: [user],
    } = await db.query(`SELECT ${userColumns},password FROM users WHERE email=$1`, [email]);
    if (!(await samePassword(password, user?.password)))
      throw new HttpError(401, 'Email or password is incorrect.');
    const { password: _, ...safeUser } = user;
    await auth.issue(res, user.id);
    res.json(safeUser);
  });
  app.use(
    '/api',
    auth.require,
    rateLimit({
      windowMs: 60000,
      limit: 240,
      keyGenerator: (_req, res) => String(res.locals.owner),
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { error: 'Too many requests. Try again shortly.' },
    }),
  );
  app.post('/api/auth/logout', async (_req, res) => {
    await auth.revoke(res);
    res.sendStatus(204);
  });
  app.get('/api/auth/me', async (_req, res) => {
    const {
      rows: [user],
    } = await db.query(`SELECT ${userColumns} FROM users WHERE id=$1`, [res.locals.owner]);
    res.json(user);
  });
  app.patch('/api/auth/me', async (req, res) => {
    const { name, language, theme, export_format } = profile.parse(req.body);
    const {
      rows: [user],
    } = await db.query(
      `UPDATE users SET name=$2,language=$3,theme=$4,export_format=$5
      WHERE id=$1 RETURNING ${userColumns}`,
      [res.locals.owner, name, language, theme, export_format],
    );
    res.json(user);
  });

  const uploadLimiter = rateLimit({
    windowMs: 60000,
    limit: 8,
    keyGenerator: (_req, res) => String(res.locals.owner),
    message: { error: 'Upload limit reached. Try again shortly.' },
  });
  let uploadsInFlight = 0;
  app.post(
    '/api/documents',
    uploadLimiter,
    (req, res, next) => {
      if (uploadsInFlight >= 2) {
        res.status(503).json({ error: 'Upload capacity is temporarily full.' });
        return;
      }
      uploadsInFlight++;
      res.once('close', () => {
        uploadsInFlight--;
      });
      uploadFiles(req, res, next);
    },
    async (req, res) => {
      const files = req.files as Express.Multer.File[] | undefined;
      if (!files?.length) throw new HttpError(400, 'Choose at least one file.');
      for (const file of files) await validateFile(file.buffer, file.mimetype);
      const documents = await transaction(db, async (client) => {
        const result = [];
        for (const file of files) {
          const name =
            Buffer.from(file.originalname, 'latin1')
              .toString('utf8')
              .replace(/[\u0000-\u001f\u007f/\\]/g, '_')
              .slice(0, 240) || 'Document';
          const {
            rows: [doc],
          } = await client.query(
            `INSERT INTO documents(owner_id,name,mime,original,language)
          SELECT id,$2,$3,$4,language FROM users WHERE id=$1 RETURNING id,name,status`,
            [res.locals.owner, name, file.mimetype, file.buffer],
          );
          await client.query('INSERT INTO processing_jobs(document_id) VALUES($1)', [doc.id]);
          await logActivity(client, res.locals.owner, doc.id, 'uploaded');
          result.push(doc);
        }
        return result;
      });
      res.status(202).json(documents);
    },
  );
  app.get('/api/documents', async (req, res) => {
    const { page, q, status, type, sort } = listQuery.parse(req.query);
    const params = [res.locals.owner, q, status ?? null, type ?? null];
    const where = `WHERE d.owner_id=$1 AND strpos(lower(d.name),lower($2))>0
      AND ($3::text IS NULL OR d.status=$3) AND ($4::text IS NULL OR d.type=$4)`;
    const [data, count] = await Promise.all([
      db.query(
        `SELECT ${listColumns},e.current_fields->'total' AS total,e.current_fields->>'currency' AS currency
        FROM documents d LEFT JOIN extracted_fields e ON e.document_id=d.id ${where}
        ORDER BY ${sortSql[sort]} LIMIT 10 OFFSET $5`,
        [...params, (page - 1) * 10],
      ),
      db.query(`SELECT count(*)::int AS total FROM documents d ${where}`, params),
    ]);
    res.json({ rows: data.rows, total: count.rows[0].total, page });
  });
  const exportLimiter = rateLimit({
    windowMs: 60000,
    limit: 12,
    keyGenerator: (_req, res) => String(res.locals.owner),
    message: { error: 'Export limit reached. Try again shortly.' },
  });
  app.post('/api/export', exportLimiter, async (req, res) => {
    const { ids, format } = z
      .object({ ids: z.array(z.uuid()).min(1).max(50), format: z.enum(formats) })
      .parse(req.body);
    const unique = [...new Set(ids)];
    const { rows } = await db.query(
      `SELECT d.id,d.name,d.type,${detailFields} FROM documents d
      LEFT JOIN extracted_fields e ON e.document_id=d.id
      WHERE d.owner_id=$1 AND d.id=ANY($2::uuid[]) ORDER BY array_position($2::uuid[],d.id)`,
      [res.locals.owner, unique],
    );
    if (rows.length !== unique.length) missing();
    if (rows.some((row) => !row.fields))
      throw new HttpError(409, 'Wait until the selected documents have extraction results.');
    const output = await exportDocuments(rows, format);
    res
      .set({
        'Content-Type': output.mime,
        'Content-Disposition': `attachment; filename="docuflow-export.${format}"`,
      })
      .send(output.buffer);
  });

  app.get('/api/dashboard', async (_req, res) => {
    const {
      rows: [stats],
    } = await db.query(
      `WITH owned AS (
      SELECT id,name,type,mime,status,method,created_at,processed_at FROM documents WHERE owner_id=$1
    ) SELECT
      (SELECT count(*)::int FROM owned) AS total,
      (SELECT count(*)::int FROM owned WHERE processed_at IS NOT NULL) AS processed,
      (SELECT count(*)::int FROM owned WHERE status='NEEDS_REVIEW') AS pending,
      (SELECT count(*)::int FROM owned WHERE status='FAILED') AS failed,
      (SELECT COALESCE(jsonb_agg(recent ORDER BY created_at DESC,id),'[]') FROM
        (SELECT * FROM owned ORDER BY created_at DESC,id LIMIT 5) recent) AS recent,
      (SELECT COALESCE(jsonb_agg(distribution ORDER BY count DESC,type),'[]') FROM
        (SELECT type,count(*)::int AS count FROM owned GROUP BY type) distribution) AS distribution,
      (SELECT jsonb_agg(jsonb_build_object('day',day::date,'count',(SELECT count(*)::int FROM owned
        WHERE (processed_at AT TIME ZONE 'UTC')::date=day::date)) ORDER BY day)
        FROM generate_series((now() AT TIME ZONE 'UTC')::date-6, (now() AT TIME ZONE 'UTC')::date, interval '1 day') day) AS trend`,
      [res.locals.owner],
    );
    res.json(stats);
  });

  const idFrom = (value: unknown) => z.uuid().parse(value);
  app.get('/api/documents/:id/status', async (req, res) => {
    const {
      rows: [doc],
    } = await db.query(
      'SELECT id,status,method,confidence,error FROM documents WHERE id=$1 AND owner_id=$2',
      [idFrom(req.params.id), res.locals.owner],
    );
    if (!doc) missing();
    res.json(doc);
  });
  app.get('/api/documents/:id', async (req, res) => {
    const {
      rows: [doc],
    } = await db.query(
      `SELECT ${listColumns},${detailFields},e.initial,
      COALESCE((SELECT jsonb_agg(p ORDER BY p.page) FROM
        (SELECT page,raw_text,method,confidence FROM document_pages WHERE document_id=d.id) p),'[]') AS pages
      FROM documents d LEFT JOIN extracted_fields e ON e.document_id=d.id WHERE d.id=$1 AND d.owner_id=$2`,
      [idFrom(req.params.id), res.locals.owner],
    );
    if (!doc) missing();
    res.json(doc);
  });
  app.get('/api/documents/:id/file', async (req, res) => {
    const {
      rows: [doc],
    } = await db.query('SELECT mime,original FROM documents WHERE id=$1 AND owner_id=$2', [
      idFrom(req.params.id),
      res.locals.owner,
    ]);
    if (!doc) missing();
    const name =
      'document.' +
      (doc.mime === 'application/pdf' ? 'pdf' : doc.mime === 'image/png' ? 'png' : 'jpg');
    res
      .set({ 'Content-Type': doc.mime, 'Content-Disposition': `attachment; filename="${name}"` })
      .send(doc.original);
  });
  let previewsInFlight = 0;
  app.get('/api/documents/:id/pages/:page', async (req, res) => {
    const page = z.coerce.number().int().min(1).max(20).parse(req.params.page);
    if (previewsInFlight >= 2) throw new HttpError(503, 'Preview capacity is temporarily full.');
    previewsInFlight++;
    try {
      const {
        rows: [doc],
      } = await db.query('SELECT mime,original FROM documents WHERE id=$1 AND owner_id=$2', [
        idFrom(req.params.id),
        res.locals.owner,
      ]);
      if (!doc) missing();
      const preview =
        doc.mime === 'application/pdf'
          ? await previewPdf(doc.original, page)
          : { count: 1, image: doc.original };
      if (page > preview.count) missing();
      res
        .set({
          'Content-Type': doc.mime === 'application/pdf' ? 'image/png' : doc.mime,
          'X-Page-Count': String(preview.count),
        })
        .send(preview.image);
    } finally {
      previewsInFlight--;
    }
  });
  const edit = extraction.extend({
    version: z.number().int().min(0),
    reviewed: z.boolean().optional(),
  });
  const partialEdit = z.object({
    version: edit.shape.version,
    type: edit.shape.type.optional(),
    fields: fields.optional(),
    items: z.array(item).max(200).optional(),
    reviewed: z.boolean().optional(),
  });
  async function update(id: string, owner: string, data: z.infer<typeof partialEdit>) {
    await transaction(db, async (client) => {
      const {
        rows: [doc],
      } = await client.query(
        'SELECT status,version FROM documents WHERE id=$1 AND owner_id=$2 FOR UPDATE',
        [id, owner],
      );
      if (!doc) missing();
      if (!['NEEDS_REVIEW', 'REVIEWED'].includes(doc.status) || data.version !== doc.version)
        throw new HttpError(409, 'The document changed. Refresh before saving.');
      await client.query(
        `UPDATE documents SET type=COALESCE($2,type),status=COALESCE($3,status),version=version+1 WHERE id=$1`,
        [
          id,
          data.type ?? null,
          data.reviewed === undefined ? null : data.reviewed ? 'REVIEWED' : 'NEEDS_REVIEW',
        ],
      );
      if (data.fields)
        await client.query('UPDATE extracted_fields SET current_fields=$2 WHERE document_id=$1', [
          id,
          JSON.stringify(data.fields),
        ]);
      if (data.items) await replaceItems(client, id, data.items);
      await logActivity(client, owner, id, data.reviewed ? 'reviewed' : 'edited');
    });
  }
  app.patch('/api/documents/:id', async (req, res) => {
    await update(idFrom(req.params.id), res.locals.owner, edit.parse(req.body));
    res.sendStatus(204);
  });
  app.patch('/api/documents/:id/fields', async (req, res) => {
    await update(
      idFrom(req.params.id),
      res.locals.owner,
      partialEdit.pick({ version: true, fields: true }).required().parse(req.body),
    );
    res.sendStatus(204);
  });
  app.put('/api/documents/:id/items', async (req, res) => {
    await update(
      idFrom(req.params.id),
      res.locals.owner,
      partialEdit.pick({ version: true, items: true }).required().parse(req.body),
    );
    res.sendStatus(204);
  });
  app.post('/api/documents/:id/reprocess', async (req, res) => {
    const id = idFrom(req.params.id);
    await transaction(db, async (client) => {
      const {
        rows: [doc],
      } = await client.query(
        'SELECT status FROM documents WHERE id=$1 AND owner_id=$2 FOR UPDATE',
        [id, res.locals.owner],
      );
      if (!doc) missing();
      if (['QUEUED', 'PROCESSING'].includes(doc.status))
        throw new HttpError(409, 'This document is already queued or processing.');
      await client.query(
        `UPDATE documents SET status='QUEUED',error=NULL,language=(SELECT language FROM users WHERE id=$2),
        version=version+1 WHERE id=$1`,
        [id, res.locals.owner],
      );
      await client.query('INSERT INTO processing_jobs(document_id) VALUES($1)', [id]);
      await logActivity(client, res.locals.owner, id, 'requeued');
    });
    res.sendStatus(202);
  });
  app.delete('/api/documents/:id', async (req, res) => {
    const id = idFrom(req.params.id);
    await transaction(db, async (client) => {
      const deleted = await client.query('DELETE FROM documents WHERE id=$1 AND owner_id=$2', [
        id,
        res.locals.owner,
      ]);
      if (!deleted.rowCount) missing();
      await logActivity(client, res.locals.owner, null, 'deleted');
    });
    res.sendStatus(204);
  });
  app.use((_req, res) => {
    res.status(404).json({ error: 'Endpoint not found.' });
  });
  const errors: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof z.ZodError) {
      res.status(400).json({
        error: 'Check the submitted values.',
        issues: error.issues.map(({ path, message }) => ({ path, message })),
      });
      return;
    }
    if (error instanceof HttpError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    if (error instanceof DocumentError || error instanceof multer.MulterError) {
      res.status(400).json({ error: error.message });
      return;
    }
    if (error?.status === 400 || error?.status === 413) {
      res.status(error.status).json({ error: 'The request body could not be read.' });
      return;
    }
    console.error('API request failed', error?.code ?? 'internal');
    res.status(500).json({ error: 'Something went wrong. Try again.' });
  };
  app.use(errors);
  return app;
}
