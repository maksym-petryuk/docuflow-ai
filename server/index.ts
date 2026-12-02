import { z } from 'zod';
import { createApp } from './app';
import { database, migrate } from './db';
import { startWorker } from './worker';

const env = z
  .object({
    DATABASE_URL: z.url(),
    JWT_SECRET: z.string().min(32),
    APP_ORIGIN: z.url().default('http://127.0.0.1:8081'),
    HOST: z.string().default('127.0.0.1'),
    PORT: z.coerce.number().int().default(8082),
    NODE_ENV: z.string().optional(),
  })
  .safeParse(process.env);
if (!env.success) {
  console.error(
    'Invalid server configuration:',
    env.error.issues.map((issue) => issue.path.join('.')).join(', '),
  );
  process.exit(1);
}
const config = env.data;
const db = database(config.DATABASE_URL);
db.on('error', () => console.error('Idle database connection error'));
await migrate(db);
const stopWorker = startWorker(db);
const cleanupSessions = setInterval(() => {
  void db
    .query('DELETE FROM sessions WHERE expires_at<now()')
    .catch(() => console.error('Session cleanup failed'));
}, 3600000);
cleanupSessions.unref();
const server = createApp(db, {
  secret: config.JWT_SECRET,
  secure: config.NODE_ENV === 'production',
  origin: config.APP_ORIGIN,
}).listen(config.PORT, config.HOST, () =>
  console.log('Docuflow API listening on port', config.PORT),
);
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () => {
    stopWorker();
    clearInterval(cleanupSessions);
    server.close(() => {
      void db.end();
    });
  });
