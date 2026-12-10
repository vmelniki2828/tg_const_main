import { importCsv } from './data.js';

const codeHeaders = new Set([
  'code', 'codes', 'promocode', 'promocodes', 'voucher', 'vouchers', 'vouchercode',
  'coupon', 'couponcode', 'промокод', 'промокоди', 'промокоды', 'код', 'коди', 'коды',
  'ваучер', 'кодваучера', 'кодкупона',
]);
const otherHeaders = new Set(['id', 'user', 'activated', 'status', 'issued', 'статус', 'користувач', 'пользователь']);
const headerKey = value => value.toLowerCase().replace(/[\s_-]+/g, '');

export function parseVoucherCodes(text, { file = false } = {}) {
  const input = text.trim();
  const directive = input.match(/^sep=([,;\t])(?:\r\n|[\r\n]|$)/i);
  const content = directive ? input.slice(directive[0].length) : input;
  const separator = directive?.[1] ?? (content.split(/[\r\n]/, 1)[0].includes('\t') ? '\t' : undefined);
  const rows = importCsv(content, separator);
  if (!rows.length) return [];

  const headers = rows[0].map(headerKey);
  const column = headers.findIndex(header => codeHeaders.has(header));
  if (column !== -1) return [...new Set(rows.slice(1).map(row => row[column]).filter(Boolean))];
  if (file && headers.length > 1 && headers.some(header => otherHeaders.has(header))) {
    throw new Error('У CSV не знайдено стовпець із кодами.');
  }

  const codes = rows.flatMap(row => file && row.length > 1 ? [row[0]] : row.flatMap(cell => cell.split(/\s+/)));
  return [...new Set(codes.filter(Boolean))];
}

export function decodeVoucherFile(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return new TextDecoder('windows-1251').decode(bytes); }
}
