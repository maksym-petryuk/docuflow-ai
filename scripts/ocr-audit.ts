import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { cases } from '../tests/audit-cases';
import { invoiceImage, scannedInvoice, textInvoice } from '../tests/fixtures';
import { LocalOcrProvider, validateFile } from '../server/processing';
import { RuleBasedExtractionProvider } from '../server/rules';
import type { Extraction, Language } from '../server/schema';

const directory = 'docs/samples/audit';
const bilingual = process.argv.includes('--bilingual');
const generate = process.argv.includes('--generate');
type DocumentResult = {
  id: string;
  file: string;
  medium: (typeof cases)[number]['medium'];
  language: Language;
  method: string;
  confidence: (number | null)[];
  referenceCharacters: number;
  edits: number;
  comparisons: {
    field: string;
    expected: string | number | null;
    actual: string | number | null;
    match: boolean;
  }[];
  itemsMatch: boolean;
  expectedItems: Extraction['items'];
  actualItems: Extraction['items'];
  referenceText: string;
  transcript: string;
};
const results: DocumentResult[] = [];
const reader = new LocalOcrProvider();
const parser = new RuleBasedExtractionProvider();

function distance(reference: string[], actual: string[]) {
  let previous = Array.from({ length: actual.length + 1 }, (_, i) => i);
  for (const [i, expected] of reference.entries()) {
    const next = [i + 1];
    for (const [j, observed] of actual.entries()) {
      next.push(
        Math.min(next[j] + 1, previous[j + 1] + 1, previous[j] + Number(expected !== observed)),
      );
    }
    previous = next;
  }
  return previous[actual.length];
}
const normalize = (text: string) => [...text.normalize('NFC').replace(/\s+/g, ' ').trim()];

if (generate) await mkdir(directory, { recursive: true });
for (const sample of cases) {
  const { id, medium, lines, expected } = sample;
  const language = bilingual ? 'eng+ukr' : sample.language;
  const extension = medium.endsWith('PDF') ? 'pdf' : medium === 'PNG scan' ? 'png' : 'jpg';
  const mime = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg' }[extension];
  const file = join(directory, id + '.' + extension);
  if (generate) {
    let buffer: Buffer;
    if (medium === 'text PDF') buffer = textInvoice(1, lines);
    else if (medium === 'scanned PDF') buffer = await scannedInvoice(lines);
    else if (medium === 'PNG scan') buffer = await invoiceImage(lines);
    else {
      const angle = id.startsWith('12') ? -5 : 2;
      const paper = await sharp(await invoiceImage(lines))
        .rotate(angle, { background: '#b0a08a' })
        .resize({ width: 1130 })
        .blur(0.7)
        .toBuffer();
      const width = 1300,
        height = 940;
      buffer = await sharp({ create: { width, height, channels: 3, background: '#9f8e78' } })
        .composite([{ input: paper, gravity: 'centre' }])
        .jpeg({ quality: 61 })
        .toBuffer();
    }
    await writeFile(file, buffer);
  }
  const buffer = await readFile(file);
  await validateFile(buffer, mime);
  const pages = await reader.read(buffer, mime, language);
  const actual = await parser.extract(pages);
  const transcript = pages.map((page) => page.text).join('\n');
  const reference = normalize(lines.join('\n'));
  const comparisons = [
    { field: 'type', expected: expected.type, actual: actual.type },
    ...Object.entries(expected.fields).map(([field, value]) => ({
      field,
      expected: value,
      actual: actual.fields[field as keyof typeof actual.fields],
    })),
  ].map((entry) => ({ ...entry, match: Object.is(entry.expected, entry.actual) }));
  const itemsMatch = JSON.stringify(expected.items) === JSON.stringify(actual.items);
  const edits = distance(reference, normalize(transcript));
  results.push({
    id,
    file,
    medium,
    language,
    method: pages.map((page) => page.method).join(' + '),
    confidence: pages.map((page) => page.confidence),
    referenceCharacters: reference.length,
    edits,
    comparisons,
    itemsMatch,
    expectedItems: expected.items,
    actualItems: actual.items,
    referenceText: lines.join('\n'),
    transcript,
  });
  console.log(
    id,
    pages[0].method,
    edits + '/' + reference.length,
    comparisons.filter((entry) => entry.match).length + '/9',
    itemsMatch ? 'items match' : 'items differ',
  );
}
const ocr = results.filter((row) => row.method.includes('OCR'));
const aggregate = (rows: typeof results) => ({
  count: rows.length,
  edits: rows.reduce((sum, row) => sum + row.edits, 0),
  referenceCharacters: rows.reduce((sum, row) => sum + row.referenceCharacters, 0),
  fieldMatches: rows.reduce(
    (sum, row) => sum + row.comparisons.filter((entry) => entry.match).length,
    0,
  ),
  fields: rows.reduce((sum, row) => sum + row.comparisons.length, 0),
  exactItemTables: rows.filter((row) => row.itemsMatch).length,
  exactDocuments: rows.filter(
    (row) => row.itemsMatch && row.comparisons.every((entry) => entry.match),
  ).length,
});
const summary = {
  all: aggregate(results),
  ocr: aggregate(ocr),
  textPdf: aggregate(results.filter((row) => !ocr.includes(row))),
};
await writeFile(
  bilingual ? 'docs/ocr-bilingual.json' : 'docs/ocr-results.json',
  JSON.stringify({ summary, documents: results }, null, 2) + '\n',
);
console.log(summary);
