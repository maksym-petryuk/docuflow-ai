import { database } from '../server/db';
import { claimJob, processOne } from '../server/worker';

const db = database(process.env.TEST_WORKER_DATABASE!);
try {
  if (process.argv[2] === 'hold') {
    const claimed = await claimJob(db);
    if (!claimed) throw new Error('The queue had no claimable job.');
    process.stdout.write(claimed.id + '\n');
    await new Promise<void>(() => setInterval(() => undefined, 30000));
  } else {
    if (!(await processOne(db))) throw new Error('No job was recovered.');
    process.stdout.write('recovered\n');
  }
} finally {
  await db.end();
}
