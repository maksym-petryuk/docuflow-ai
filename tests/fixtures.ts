import sharp from 'sharp';

export const invoiceLines = [
  'INVOICE',
  'Invoice Number: INV-1042',
  'Date: 2026-06-18',
  'Supplier: Northline Studio',
  'Customer: Sample Workshop',
  'Currency: USD',
  'Design services | 2 | 120.00 | 240.00',
  'Subtotal: 240.00',
  'Tax: 48.00',
  'Total: 288.00',
];
export const ukrainianLines = [
  'РАХУНОК',
  'Номер: УКР-1042',
  'Дата: 18.06.2026',
  'Постачальник: Зразок Студія',
  'Покупець: Тест Майстерня',
  'Валюта: UAH',
  'Підсумок без ПДВ: 240,00',
  'ПДВ: 48,00',
  'Разом: 288,00',
];

export async function invoiceImage(lines = invoiceLines, format: 'png' | 'jpeg' = 'png') {
  const escaped = lines.map((line) => line.replaceAll('&', '&amp;').replaceAll('<', '&lt;'));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1300" height="850"><rect width="1300" height="850" fill="white"/><g fill="#151923" font-family="DejaVu Sans, sans-serif">${escaped.map((line, i) => `<text x="75" y="${100 + i * 69}" font-size="${i === 0 ? 56 : 35}" font-weight="${i === 0 ? 700 : 400}">${line}</text>`).join('')}</g></svg>`;
  return sharp(Buffer.from(svg)).toFormat(format).toBuffer();
}
function stream(body: Buffer, details = '') {
  return Buffer.concat([
    Buffer.from(`<< /Length ${body.length} ${details} >>\nstream\n`),
    body,
    Buffer.from('\nendstream'),
  ]);
}
function buildPdf(objects: (string | Buffer)[]) {
  const header = Buffer.from('%PDF-1.4\n');
  const buffers = [header];
  const offsets = [0];
  let offset = header.length;
  objects.forEach((object, index) => {
    offsets.push(offset);
    const chunk = Buffer.concat([
      Buffer.from(index + 1 + ' 0 obj\n'),
      Buffer.from(object),
      Buffer.from('\nendobj\n'),
    ]);
    buffers.push(chunk);
    offset += chunk.length;
  });
  const xref = offsets
    .map(
      (value, index) =>
        String(value).padStart(10, '0') + (index === 0 ? ' 65535 f \n' : ' 00000 n \n'),
    )
    .join('');
  buffers.push(
    Buffer.from(
      `xref\n0 ${objects.length + 1}\n${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF\n`,
    ),
  );
  return Buffer.concat(buffers);
}
export function textInvoice(pageCount = 1, lines = invoiceLines) {
  const content = lines
    .map(
      (line, index) =>
        `BT /F1 18 Tf 60 ${720 - index * 43} Td (${line
          .replace(/[()\\]/g, (character) => '\\' + character)
          .replaceAll('€', '\\200')
          .replaceAll('£', '\\243')}) Tj ET`,
    )
    .join('\n');
  const pageIds = Array.from({ length: pageCount }, (_, i) => `${5 + i} 0 R`);
  return buildPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pageIds.join(' ')}] /Count ${pageCount} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    stream(Buffer.from(content)),
    ...pageIds.map(
      () =>
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 4 0 R >>',
    ),
  ]);
}
export async function scannedInvoice(lines = invoiceLines) {
  const image = await invoiceImage(lines, 'jpeg');
  return buildPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 650 425] /Resources << /XObject << /Im1 4 0 R >> >> /Contents 5 0 R >>',
    stream(
      image,
      '/Type /XObject /Subtype /Image /Width 1300 /Height 850 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode',
    ),
    stream(Buffer.from('q 650 0 0 425 0 0 cm /Im1 Do Q')),
  ]);
}
