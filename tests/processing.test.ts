import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import sharp from 'sharp';
import {
  DocumentError,
  LocalOcrProvider,
  MAX_BYTES,
  previewPdf,
  validateFile,
} from '../server/processing';
import { RuleBasedExtractionProvider } from '../server/rules';
import { exportDocuments } from '../server/export';
import {
  invoiceImage,
  invoiceLines,
  scannedInvoice,
  textInvoice,
  ukrainianLines,
} from './fixtures';

const ocr = new LocalOcrProvider();
const rules = new RuleBasedExtractionProvider();

describe('File bounds and document extraction', () => {
  it('checks signatures, supported files, size, decoded image limits and page count', async () => {
    await expect(validateFile(textInvoice(), 'application/pdf')).resolves.toBeUndefined();
    await expect(validateFile(await invoiceImage(), 'image/png')).resolves.toBeUndefined();
    await expect(validateFile(textInvoice(), 'image/jpeg')).rejects.toBeInstanceOf(DocumentError);
    await expect(validateFile(Buffer.alloc(MAX_BYTES + 1), 'image/png')).rejects.toBeInstanceOf(
      DocumentError,
    );
    await expect(validateFile(textInvoice(21), 'application/pdf')).rejects.toThrow('1–20 pages');
    const oversized = await sharp({
      create: { width: 4100, height: 4100, channels: 3, background: 'white' },
    })
      .png()
      .toBuffer();
    await expect(validateFile(oversized, 'image/png')).rejects.toThrow('16 megapixel');
  });
  it('extracts embedded text and renders PDF pages', async () => {
    const pages = await ocr.read(textInvoice(2), 'application/pdf', 'eng');
    expect(pages).toHaveLength(2);
    expect(pages[0]).toMatchObject({ method: 'PDF text', confidence: null });
    expect(pages[0].text).toContain('INV-1042');
    const preview = await previewPdf(textInvoice(2), 2);
    expect(preview.count).toBe(2);
    expect((await sharp(preview.image).metadata()).format).toBe('png');
  });
  it('runs real English OCR on a synthetic image', async () => {
    const [page] = await ocr.read(await invoiceImage(), 'image/png', 'eng');
    expect(page.method).toBe('Tesseract OCR');
    expect(page.text).toContain('Northline Studio');
    expect(page.confidence).toBeGreaterThan(0);
    expect(page.confidence).toBeLessThanOrEqual(100);
    expect((await rules.extract([page])).fields.total).toBe(288);
  });
  it('runs real Ukrainian OCR and extracts the amount', async () => {
    const [page] = await ocr.read(await invoiceImage(ukrainianLines), 'image/png', 'ukr');
    expect(page.text).toContain('Постачальник');
    expect((await rules.extract([page])).fields.total).toBe(288);
  });
  it('rasterizes a scanned PDF and runs real OCR', async () => {
    const [page] = await ocr.read(await scannedInvoice(), 'application/pdf', 'eng+ukr');
    expect(page.method).toBe('Tesseract OCR');
    expect(page.text).toContain('INV-1042');
  });
  it('extracts structured fields and preserves unknowns', async () => {
    const data = await rules.extract([
      { text: invoiceLines.join('\n'), method: 'PDF text', confidence: null },
    ]);
    expect(data).toMatchObject({
      type: 'Invoice',
      fields: {
        number: 'INV-1042',
        date: '2026-06-18',
        supplier: 'Northline Studio',
        currency: 'USD',
        subtotal: 240,
        tax: 48,
        total: 288,
      },
      items: [{ description: 'Design services', quantity: 2, unitPrice: 120, lineTotal: 240 }],
    });
    const unknown = await rules.extract([
      { text: 'Generic handout', method: 'PDF text', confidence: null },
    ]);
    expect(Object.values(unknown.fields).every((value) => value === null)).toBe(true);
    expect(unknown.type).toBe('Other Document');
  });
  it('writes CSV, XLSX and JSON without spreadsheet formulas', async () => {
    const result = await rules.extract([
      { text: invoiceLines.join('\n'), method: 'PDF text', confidence: null },
    ]);
    const docs = [
      {
        id: 'sample',
        name: '=1+2',
        ...result,
        fields: { ...result.fields, supplier: '  @SUM(1)' },
      },
    ];
    const csv = await exportDocuments(docs, 'csv');
    expect(csv.buffer.toString()).toContain('"\'=1+2"');
    expect(csv.buffer.toString()).toContain('"\'  @SUM(1)"');
    const xlsx = await exportDocuments(docs, 'xlsx');
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(xlsx.buffer as unknown as ExcelJS.Buffer);
    const sheet = workbook.getWorksheet('Documents');
    expect(sheet?.getCell('B2').value).toBe("'=1+2");
    expect(sheet?.getCell('K2').value).toBe(288);
    expect(JSON.parse((await exportDocuments(docs, 'json')).buffer.toString())[0].name).toBe(
      '=1+2',
    );
  });
});
