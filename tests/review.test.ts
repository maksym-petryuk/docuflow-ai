import { describe, expect, it } from 'vitest';
import { RuleBasedExtractionProvider } from '../server/rules';
import { reviewChecks } from '../web/review-checks';
import { cases } from './audit-cases';

describe('Invoice and receipt review', () => {
  // Feed the authored reference text separately from the OCR audit. A parser
  // regression and an OCR transcription error are distinct failures.
  it.each(cases)('extracts the reference fields and rows for $id', async ({ lines, expected }) => {
    const actual = await new RuleBasedExtractionProvider().extract([
      { text: lines.join('\n'), method: 'PDF text', confidence: null },
    ]);
    expect(actual).toEqual(expected);
  });

  it('identifies each discrepancy and names missing data', () => {
    const sample = cases[0].expected;
    const result = reviewChecks({
      ...sample,
      fields: { ...sample.fields, customer: null, total: 290 },
      items: [
        { ...sample.items[0], quantity: 3, lineTotal: 200 },
        { description: 'Demo add-on', quantity: null, unitPrice: null, lineTotal: null },
      ],
    });
    expect(result.missing).toEqual(['customer']);
    expect(result.incompleteRows).toEqual(['Line 2 · quantity, unit price, line total']);
    expect(result.discrepancies).toEqual([
      'Subtotal plus tax differs from the total (288 expected, 290 entered).',
      'Line 1 quantity × unit price differs from its total (360 expected, 200 entered).',
    ]);
  });

  it('checks the sum of complete lines and uses currency rounding precision', () => {
    const sample = cases[0].expected;
    const result = reviewChecks({
      ...sample,
      fields: { ...sample.fields, currency: 'JPY', total: 288.25 },
      items: [{ ...sample.items[0], lineTotal: 239 }],
    });
    expect(result.discrepancies).toContain(
      'Line totals differ from the subtotal (239 expected, 240 entered).',
    );
    expect(result.discrepancies).toHaveLength(2);
  });

  it('allows an unpriced packing note and keeps blank receipt fields visible for review', () => {
    expect(reviewChecks(cases[10].expected)).toEqual({
      missing: [],
      incompleteRows: [],
      discrepancies: [],
    });
    expect(reviewChecks(cases[11].expected).missing).toEqual(['document date', 'currency']);
  });

  it('leaves invalid dates and ambiguous date and currency evidence unresolved', async () => {
    const parser = new RuleBasedExtractionProvider();
    const result = await parser.extract([
      {
        text: 'INVOICE\nInvoice No. ALPHA\nDate: 31 February 2026\nCurrency: EUR / USD\nTotal: $25.00',
        method: 'PDF text',
        confidence: null,
      },
    ]);
    expect(result.fields).toMatchObject({ number: 'ALPHA', date: null, currency: null, total: 25 });
  });
  it('recognizes the bilingual OCR lookalikes for the Ukrainian invoice heading', async () => {
    const parser = new RuleBasedExtractionProvider();
    const result = await parser.extract([
      {
        text: 'PAXYHOK\nНомер: YKP-1042\nРазом: 288,00 грн',
        method: 'Tesseract OCR',
        confidence: 90,
      },
    ]);
    expect(result).toMatchObject({
      type: 'Invoice',
      fields: { number: 'YKP-1042', currency: 'UAH', total: 288, tax: null },
    });
  });
});
