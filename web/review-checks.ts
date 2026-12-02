import type { Extraction } from '../server/schema';

const baselineFields = {
  Invoice: ['number', 'date', 'supplier', 'customer', 'currency', 'subtotal', 'tax', 'total'],
  Receipt: ['date', 'supplier', 'currency', 'total'],
  'Delivery Note': ['number', 'date', 'supplier', 'customer'],
  'Other Document': [],
} as const;

export const reviewLabels = {
  number: 'document number',
  date: 'document date',
  supplier: 'supplier',
  customer: 'customer',
  currency: 'currency',
  subtotal: 'subtotal',
  tax: 'tax',
  total: 'total',
  quantity: 'quantity',
  unitPrice: 'unit price',
  lineTotal: 'line total',
};

export function reviewChecks({ type, fields, items }: Extraction) {
  const missing: string[] = baselineFields[type]
    .filter((key) => fields[key] === null)
    .map((key) => reviewLabels[key]);
  const deliveryHasPrices =
    type === 'Delivery Note' &&
    (fields.total !== null ||
      fields.subtotal !== null ||
      items.some((item) => item.unitPrice !== null || item.lineTotal !== null));
  if (deliveryHasPrices && !fields.currency) missing.push('currency');
  if (items.length === 0 && type !== 'Other Document') missing.push('line items');

  const format = new Intl.NumberFormat('en', { maximumFractionDigits: 6 });
  const precision = fields.currency
    ? (new Intl.NumberFormat('en', {
        style: 'currency',
        currency: fields.currency,
      }).resolvedOptions().maximumFractionDigits ?? 2)
    : 2;
  const tolerance = 10 ** -precision / 2;
  const differs = (a: number, b: number) =>
    Math.abs(a - b) > tolerance + Number.EPSILON * Math.max(Math.abs(a), Math.abs(b), 1) * 4;
  const getComparison = (description: string, expected: number, actual: number) =>
    description +
    ' (' +
    format.format(expected) +
    ' expected, ' +
    format.format(actual) +
    ' entered).';
  const discrepancies: string[] = [];
  const incompleteRows: string[] = [];
  if (
    fields.total !== null &&
    fields.subtotal !== null &&
    fields.tax !== null &&
    differs(fields.subtotal + fields.tax, fields.total)
  ) {
    discrepancies.push(
      getComparison(
        'Subtotal plus tax differs from the total',
        fields.subtotal + fields.tax,
        fields.total,
      ),
    );
  }
  const sum = items.reduce((total, line) => total + (line.lineTotal ?? 0), 0);
  if (
    fields.subtotal !== null &&
    items.length &&
    items.every((item) => item.lineTotal !== null) &&
    differs(sum, fields.subtotal)
  ) {
    discrepancies.push(getComparison('Line totals differ from the subtotal', sum, fields.subtotal));
  }
  items.forEach((line, index) => {
    const priced =
      type === 'Invoice' ||
      type === 'Receipt' ||
      deliveryHasPrices ||
      line.unitPrice !== null ||
      line.lineTotal !== null;
    const required = priced
      ? (['quantity', 'unitPrice', 'lineTotal'] as const)
      : (['quantity'] as const);
    const absent = required.filter((key) => line[key] === null).map((key) => reviewLabels[key]);
    if (absent.length) incompleteRows.push('Line ' + (index + 1) + ' · ' + absent.join(', '));
    if (
      line.quantity !== null &&
      line.unitPrice !== null &&
      line.lineTotal !== null &&
      differs(line.quantity * line.unitPrice, line.lineTotal)
    ) {
      discrepancies.push(
        getComparison(
          'Line ' + (index + 1) + ' quantity × unit price differs from its total',
          line.quantity * line.unitPrice,
          line.lineTotal,
        ),
      );
    }
  });
  return { missing, incompleteRows, discrepancies };
}
