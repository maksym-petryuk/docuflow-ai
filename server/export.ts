import ExcelJS from 'exceljs';
import type { Extraction, Format } from './schema';

export type ExportDocument = { id: string; name: string } & Extraction;
const headings = [
  'Document ID',
  'Filename',
  'Type',
  'Document Number',
  'Document Date',
  'Supplier',
  'Customer',
  'Currency',
  'Subtotal',
  'Tax',
  'Total',
  'Item',
  'Quantity',
  'Unit Price',
  'Line Total',
];

function spreadsheetCell(value: string | number | null) {
  return typeof value === 'string' &&
    /^(?:[\t\r\n]|\s*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20])/u.test(value)
    ? "'" + value
    : value;
}

export async function exportDocuments(documents: ExportDocument[], format: Format) {
  if (format === 'json')
    return { mime: 'application/json', buffer: Buffer.from(JSON.stringify(documents, null, 2)) };
  const rows = documents.flatMap(({ id, name, type, fields, items }) => {
    const base = [
      id,
      name,
      type,
      fields.number,
      fields.date,
      fields.supplier,
      fields.customer,
      fields.currency,
      fields.subtotal,
      fields.tax,
      fields.total,
    ];
    return items.length
      ? items.map((item) => [
          ...base,
          item.description,
          item.quantity,
          item.unitPrice,
          item.lineTotal,
        ])
      : [[...base, null, null, null, null]];
  });
  const data = [headings, ...rows.map((row) => row.map(spreadsheetCell))];
  if (format === 'csv') {
    const csv = data
      .map((row) =>
        row.map((value) => '"' + String(value ?? '').replaceAll('"', '""') + '"').join(','),
      )
      .join('\r\n');
    return { mime: 'text/csv; charset=utf-8', buffer: Buffer.from('\uFEFF' + csv) };
  }
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Documents');
  sheet.addRows(data);
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  sheet.getRow(1).font = { bold: true };
  for (const column of sheet.columns) column.width = 19;
  return {
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(await workbook.xlsx.writeBuffer()),
  };
}
