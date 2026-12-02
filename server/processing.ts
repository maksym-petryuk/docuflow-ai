import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import sharp from 'sharp';
import { createWorker } from 'tesseract.js';
import type { Language } from './schema';

const run = promisify(execFile);
const require = createRequire(import.meta.url);
export const MAX_BYTES = 15 * 1024 * 1024;
const MAX_PIXELS = 16_000_000;
const MAX_PAGES = 20;
export class DocumentError extends Error {}

export function signature(buffer: Buffer) {
  if (buffer.subarray(0, 5).toString() === '%PDF-') return 'application/pdf';
  if (buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (buffer.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'image/jpeg';
  return null;
}

async function pdfWorkspace<T>(
  buffer: Buffer,
  operation: (file: string, directory: string, count: number) => Promise<T>,
) {
  const directory = await mkdtemp(join(tmpdir(), 'docuflow-'));
  try {
    const file = join(directory, 'original.pdf');
    await writeFile(file, buffer, { mode: 0o600 });
    const { stdout } = await run('pdfinfo', [file], {
      timeout: 5000,
      maxBuffer: 65536,
      env: { PATH: process.env.PATH, TMPDIR: directory, LC_ALL: 'C' },
    });
    const count = Number(stdout.match(/^Pages:\s+(\d+)/m)?.[1]);
    if (!Number.isInteger(count) || count < 1 || count > MAX_PAGES)
      throw new DocumentError('PDFs must have 1–20 pages.');
    if (/^Encrypted:\s+yes/m.test(stdout))
      throw new DocumentError('Encrypted PDFs are unsupported.');
    return await operation(file, directory, count);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
export async function validateFile(buffer: Buffer, mime: string) {
  if (!buffer.length || buffer.length > MAX_BYTES || signature(buffer) !== mime)
    throw new DocumentError('Use a PDF, JPEG or PNG up to 15 MB with a matching file signature.');
  try {
    if (mime === 'application/pdf') await pdfWorkspace(buffer, async () => undefined);
    else {
      const image = await sharp(buffer, { limitInputPixels: MAX_PIXELS }).metadata();
      if (
        !image.width ||
        !image.height ||
        image.width * image.height > MAX_PIXELS ||
        (image.pages ?? 1) > 1
      )
        throw new Error();
    }
  } catch (error) {
    if (error instanceof DocumentError) throw error;
    throw new DocumentError('The file is unreadable or exceeds the 16 megapixel image limit.');
  }
}

export async function previewPdf(buffer: Buffer, page: number) {
  return pdfWorkspace(buffer, async (file, directory, count) => {
    if (page > count) throw new DocumentError('Page not found.');
    return { image: await rasterPage(file, directory, page), count };
  });
}
async function rasterPage(file: string, directory: string, page: number) {
  const output = join(directory, 'page');
  await run(
    'pdftoppm',
    [
      '-f',
      String(page),
      '-l',
      String(page),
      '-scale-to',
      '2300',
      '-singlefile',
      '-png',
      file,
      output,
    ],
    { timeout: 12000, maxBuffer: 65536 },
  );
  return readFile(output + '.png');
}

export type Page = {
  text: string;
  method: 'PDF text' | 'Tesseract OCR';
  confidence: number | null;
};
export interface DocumentTextProvider {
  read(buffer: Buffer, mime: string, languages: Language): Promise<Page[]>;
}
export class LocalOcrProvider implements DocumentTextProvider {
  async read(buffer: Buffer, mime: string, languages: Language): Promise<Page[]> {
    let worker: Awaited<ReturnType<typeof createWorker>> | undefined;
    let modelDirectory: string | undefined;
    const ocr = async (image: Buffer): Promise<Page> => {
      if (!worker) {
        const directory = await mkdtemp(join(tmpdir(), 'docuflow-models-'));
        modelDirectory = directory;
        await Promise.all(
          languages.split('+').map(async (code) => {
            const filename = code + '.traineddata.gz';
            await symlink(
              join(require('@tesseract.js-data/' + code).langPath, filename),
              join(directory, filename),
            );
          }),
        );
        worker = await createWorker(languages, 1, {
          langPath: directory,
          cacheMethod: 'none',
          logger: () => undefined,
        });
      }
      const result = await worker.recognize(image);
      return {
        text: result.data.text.replaceAll('\0', '').slice(0, 40000),
        method: 'Tesseract OCR',
        confidence: result.data.confidence,
      };
    };
    try {
      if (mime !== 'application/pdf') {
        const image = await sharp(buffer, { limitInputPixels: MAX_PIXELS })
          .rotate()
          .resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true })
          .png()
          .toBuffer();
        return [await ocr(image)];
      }
      return await pdfWorkspace(buffer, async (file, directory, count) => {
        const pages: Page[] = [];
        for (let page = 1; page <= count; page++) {
          const { stdout } = await run(
            'pdftotext',
            ['-f', String(page), '-l', String(page), '-layout', file, '-'],
            { timeout: 8000, maxBuffer: 512000 },
          );
          const text = stdout.replaceAll('\0', '').trim();
          pages.push(
            /\p{L}|\p{N}/u.test(text)
              ? { text: text.slice(0, 40000), method: 'PDF text', confidence: null }
              : await ocr(await rasterPage(file, directory, page)),
          );
        }
        return pages;
      });
    } finally {
      try {
        await worker?.terminate();
      } finally {
        if (modelDirectory) await rm(modelDirectory, { recursive: true, force: true });
      }
    }
  }
}
