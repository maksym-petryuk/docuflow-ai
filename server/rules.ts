import { fields, item, type Extraction } from './schema';
import type { Page } from './processing';

export interface DocumentExtractionProvider {
  readonly name: string;
  extract(pages: readonly Page[]): Promise<Extraction>;
}

const months = [
  'jan january січня',
  'feb february лютого',
  'mar march березня',
  'apr april квітня',
  'may травня',
  'jun june червня',
  'jul july липня',
  'aug august серпня',
  'sep sept september вересня',
  'oct october жовтня',
  'nov november листопада',
  'dec december грудня',
].flatMap((names, index) => names.split(' ').map((name) => [name, index + 1] as const));
const monthNumber = new Map(months);

function isoDate(year: string, month: number, day: number) {
  const result = fields.shape.date.safeParse(
    [year, String(month).padStart(2, '0'), String(day).padStart(2, '0')].join('-'),
  );
  return result.success ? result.data : null;
}

function parseDate(raw: string, cyrillic: boolean) {
  const text = raw.trim().toLowerCase();
  const suffix = '(?=$|[ T]\\d{1,2}:)';
  const yearFirst = text.match(new RegExp('^(\\d{4})([-./])(\\d{1,2})\\2(\\d{1,2})' + suffix, 'i'));
  if (yearFirst) return isoDate(yearFirst[1], Number(yearFirst[3]), Number(yearFirst[4]));
  const numeric = text.match(new RegExp('^(\\d{1,2})([-./])(\\d{1,2})\\2(\\d{4})' + suffix, 'i'));
  if (numeric) {
    const [, first, separator, second, year] = numeric;
    const a = Number(first),
      b = Number(second);
    if (separator === '.' || cyrillic || a > 12 || a === b) return isoDate(year, b, a);
    if (b > 12) return isoDate(year, a, b);
    return null;
  }
  const dayFirst = text.match(
    new RegExp('^(\\d{1,2})[ -]+(\\p{L}+)\\.?[ -]+(\\d{4})' + suffix, 'iu'),
  );
  const monthFirst = text.match(
    new RegExp('^(\\p{L}+)\\.? +(\\d{1,2}),? +(\\d{4})' + suffix, 'iu'),
  );
  const named = dayFirst ? [dayFirst[2], dayFirst[1], dayFirst[3]] : monthFirst?.slice(1);
  if (!named) return null;
  const month = monthNumber.get(named[0]);
  return month ? isoDate(named[2], month, Number(named[1])) : null;
}

const isoCurrencies = new Set(Intl.supportedValuesOf('currency'));
const currencyAliases = new Map([
  ['₴', 'UAH'],
  ['грн', 'UAH'],
  ['гривня', 'UAH'],
  ['€', 'EUR'],
  ['£', 'GBP'],
  ['₽', 'RUB'],
  ['US$', 'USD'],
  ['CA$', 'CAD'],
  ['C$', 'CAD'],
  ['AU$', 'AUD'],
  ['A$', 'AUD'],
  ['NZ$', 'NZD'],
  ['ZŁ', 'PLN'],
  ['KČ', 'CZK'],
]);

function currencyCode(raw: string) {
  const alias = currencyAliases.get(raw.toUpperCase()) ?? currencyAliases.get(raw.toLowerCase());
  const code = raw.toUpperCase();
  return alias ?? (isoCurrencies.has(code) ? code : null);
}

const title = {
  // A bilingual OCR pass can spell the printed Ukrainian heading with Latin lookalikes.
  invoice: 'invoice|[РP][АA][ХX][УY][НH][ОO][КK](?:-фактура)?',
  receipt: '(?:fiscal )?receipt|(?:фіскальний )?чек',
  delivery: 'delivery note|(?:видаткова )?накладна',
};
const labels = {
  explicitNumber:
    '(?:(?:invoice|receipt|delivery note|document)[ \\t]+(?:number|no\\.?|id)|номер(?: (?:документа|чека|накладної|рахунку))?)',
  number:
    '(?:(?:invoice|receipt|delivery note|document)(?:[ \\t]+(?:number|no\\.?|id))?|номер(?: (?:документа|чека|накладної|рахунку))?|рахунок(?:-фактура)?|накладна|чек)',
  date: '(?:(?:issue|invoice|receipt|delivery|document) date|date(?: issued)?|issued(?: on)?|дата(?: (?:видачі|документа|складання))?)',
  supplier: '(?:supplier|vendor|seller|merchant|постачальник|продавець)',
  customer: '(?:customer|bill to|buyer|consignee|покупець|замовник|одержувач|отримувач)',
  currency: '(?:currency|валюта)',
  subtotal: '(?:sub[ -]?total|net amount|сума без пдв|підсумок без пдв|без пдв)',
  tax: '(?:sales tax|total tax|tax|vat|пдв)(?:[ \\t]*\\([0-9.,]+[ \\t]*%\\))?',
  total:
    '(?:grand total|invoice total|amount due|total(?: due| paid)?|сума до сплати|до сплати|разом|усього|всього)',
};

function values(lines: string[], pattern: string) {
  const matcher = new RegExp('^' + pattern + '(?:[ \\t]*[:#№][ \\t]*|[ \\t]+)(.+)$', 'iu');
  return lines.flatMap((line) => {
    const value = line.match(matcher)?.[1].trim();
    return value ? [value] : [];
  });
}

function recognizedCurrencies(text: string) {
  const tokens = text.match(/(?:US|CA|AU|NZ|C|A)\$|[£€₴₽]|\p{L}+/giu) ?? [];
  return [...new Set(tokens.flatMap((token) => currencyCode(token) ?? []))];
}

function documentCurrency(lines: string[]) {
  const explicit = values(lines, labels.currency).flatMap((value) => recognizedCurrencies(value));
  if (explicit.length) return new Set(explicit).size === 1 ? explicit[0] : null;
  const candidates = [
    ...new Set(
      [labels.total, labels.subtotal, labels.tax].flatMap((label) =>
        values(lines, label).flatMap(recognizedCurrencies),
      ),
    ),
  ];
  return candidates.length === 1 ? candidates[0] : null;
}

function groupDigits(value: string) {
  if (/^\d+$/.test(value)) return value;
  const match = value.match(/^(\d{1,3})([,. '])(\d{3}(?:\2\d{3})*)$/);
  return match ? match[1] + match[3].replaceAll(match[2], '') : null;
}

const moneyAffix =
  /^(?:(?:[A-Z]{1,3}\$|[£€₴₽$])|[A-Z]{3}(?=\s|[+−\-\d(])|грн\.?(?=\s|[+−\-\d(]))\s*|\s*(?:[A-Z]{1,3}\$|[£€₴₽$]|[A-Z]{3}|грн\.?)$/giu;
function parseAmount(raw: string, currency: string | null, quantity = false) {
  let value = raw
    .normalize('NFKC')
    .trim()
    .replaceAll('−', '-')
    .replaceAll('’', "'")
    .replace(moneyAffix, '')
    .trim();
  const accounting = value.startsWith('(') && value.endsWith(')');
  if (accounting) value = value.slice(1, -1).trim().replace(moneyAffix, '').trim();
  const sign = accounting || value.startsWith('-') ? -1 : 1;
  if (/^[+-]/.test(value)) {
    if (accounting) return null;
    value = value.slice(1).trim().replace(moneyAffix, '').trim();
  }
  if (!/^\d[\d., ']*$/.test(value)) return null;

  const last = Math.max(value.lastIndexOf('.'), value.lastIndexOf(','));
  const fraction = value.slice(last + 1);
  let whole: string | null;
  let decimal = '';
  if (last < 0) whole = groupDigits(value);
  else {
    const separator = value[last];
    const major = value.slice(0, last);
    const scale = currency
      ? (new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
          .maximumFractionDigits ?? 2)
      : 2;
    const grouped = groupDigits(value);
    const isDecimal =
      /^\d{1,6}$/.test(fraction) &&
      !major.includes(separator) &&
      (fraction.length !== 3 || !grouped || quantity || scale === 3);
    if (isDecimal) {
      whole = groupDigits(major);
      decimal = '.' + fraction;
    } else whole = grouped;
  }

  if (!whole) return null;
  const result = sign * Number(whole + decimal);
  return Math.abs(result) <= 1e12 ? (result === 0 ? 0 : result) : null;
}

function firstValid<T>(candidates: string[], parse: (value: string) => T | null) {
  for (const value of candidates) {
    const parsed = parse(value);
    if (parsed !== null) return parsed;
  }
  return null;
}

function documentType(lines: string[]): Extraction['type'] {
  const heading = lines.slice(0, 6);
  for (const [pattern, type] of [
    [title.delivery, 'Delivery Note'],
    [title.invoice, 'Invoice'],
    [title.receipt, 'Receipt'],
  ] as const) {
    if (heading.some((line) => new RegExp('^(?:' + pattern + ')(?=$|[ :#№])', 'iu').test(line)))
      return type;
  }
  return 'Other Document';
}

function numberFrom(raw: string, requireDigit = true) {
  const candidate = raw.replace(/^[#:№]+\s*/, '').split(/\s+/)[0];
  return /^[\p{L}\p{N}][\p{L}\p{N}./_-]{0,99}$/u.test(candidate) &&
    (!requireDigit || /\p{N}/u.test(candidate))
    ? candidate
    : null;
}

function parseItems(lines: string[], currency: string | null) {
  const items: Extraction['items'] = [];
  let tableHeader = false;
  for (const line of lines) {
    if (/(?:quantity|qty|кількість).*(?:unit price|price|ціна).*(?:total|сума)/iu.test(line)) {
      tableHeader = true;
      continue;
    }
    if (new RegExp('^' + labels.total + '(?=[: ]|$)', 'iu').test(line)) tableHeader = false;
    // OCR sometimes reads a vertical separator as a letter. Require spaces on both sides
    // and corroborate the row with numeric cells before treating it as a divider.
    const columns = line.includes('|')
      ? line.split(/\s*\|\s*|\s+[IlІЇ]\s+/u)
      : line.split(/[ \t]{2,}|\t/);
    let [description, ...cells] = columns;
    if (columns.length === 1) {
      const simple = line.match(/^(.+?)\s+(\d[\d.,]*)\s+([-+]?\d[\d.,]*)\s+([-+]?\d[\d.,]*)$/u);
      const hasPrice = (value: string) => /[.,]\d{1,2}$/.test(value);
      if (
        simple &&
        (tableHeader || (hasPrice(simple[3]) && hasPrice(simple[4]) && !simple[1].includes(':')))
      ) {
        [, description, ...cells] = simple;
      }
    }
    if (cells.length !== 3) continue;
    const parsed = cells.map((cell, index) => parseAmount(cell, currency, index === 0));
    if (
      parsed.every((value) => value === null) ||
      parsed.some((value, index) => value === null && !/^(?:[-–—]|n\/a)?$/iu.test(cells[index]))
    )
      continue;
    const [quantity, unitPrice, lineTotal] = parsed;
    const result = item.safeParse({ description, quantity, unitPrice, lineTotal });
    if (result.success) items.push(result.data);
    if (items.length === 200) break;
  }
  return items;
}

export class RuleBasedExtractionProvider implements DocumentExtractionProvider {
  readonly name = 'Local rules';

  async extract(pages: readonly Page[]): Promise<Extraction> {
    const lines = pages.flatMap((page) =>
      page.text
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean),
    );
    const type = documentType(lines);
    const currency = documentCurrency(lines);
    const getAmount = (pattern: string) =>
      firstValid(values(lines, pattern), (raw) => parseAmount(raw, currency));
    const party = (pattern: string) => values(lines, pattern)[0]?.slice(0, 300) ?? null;
    return {
      type,
      fields: {
        number:
          firstValid(values(lines, labels.explicitNumber), (raw) => numberFrom(raw, false)) ??
          firstValid(values(lines, labels.number), numberFrom),
        date: firstValid(values(lines, labels.date), (raw) =>
          parseDate(
            raw,
            lines.some((line) => /^дата(?=$|[ :#№])/iu.test(line)),
          ),
        ),
        currency,
        supplier: party(labels.supplier),
        customer: party(labels.customer),
        subtotal: getAmount(labels.subtotal),
        tax: getAmount(labels.tax),
        total: getAmount(labels.total),
      },
      items: parseItems(lines, currency),
    };
  }
}
