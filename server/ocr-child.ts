import { LocalOcrProvider } from './processing';
import { RuleBasedExtractionProvider } from './rules';
import { language, mimeTypes } from './schema';
import { z } from 'zod';

const chunks: Buffer[] = [];
for await (const chunk of process.stdin) chunks.push(chunk);
try {
  const pages = await new LocalOcrProvider().read(
    Buffer.concat(chunks),
    z.enum(mimeTypes).parse(process.argv[2]),
    language.parse(process.argv[3]),
  );
  const data = await new RuleBasedExtractionProvider().extract(pages);
  process.stdout.write(JSON.stringify({ pages, data }));
} catch {
  process.exitCode = 1;
}
