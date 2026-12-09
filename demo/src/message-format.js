import { webUrl } from './web-url.js';

export const markers = { bold: '**', italic: '_', underline: '++', strike: '~~', code: '`' };

export function toggleMessageFormat(value, start, end, marker) {
  const selected = value.slice(start, end);
  const length = marker.length;
  if (selected.length > 2 * length && selected.startsWith(marker) && selected.endsWith(marker)) {
    return { value: value.slice(0, start) + selected.slice(length, -length) + value.slice(end), start, end: end - 2 * length };
  }
  if (start >= length && value.slice(start - length, start) === marker && value.slice(end, end + length) === marker) {
    return { value: value.slice(0, start - length) + selected + value.slice(end + length),
      start: start - length, end: end - length };
  }
  return { value: value.slice(0, start) + marker + selected + marker + value.slice(end),
    start: start + length, end: end + length };
}

const links = /\[([^[\]\n]+)\]\(([^\s)]+)\)/g;
const formattedText = /\[([^[\]\n]+)\]\(([^\s)]+)\)|\*\*([\s\S]+?)\*\*|\+\+([\s\S]+?)\+\+|~~([\s\S]+?)~~|`([^`]+)`|_([^_]+)_/g;

export function messageParts(value, formatted = false) {
  const text = value ?? '';
  const parts = [];
  let offset = 0;
  for (const match of text.matchAll(formatted ? formattedText : links)) {
    if (match.index > offset) parts.push({ type: 'text', text: text.slice(offset, match.index) });
    const [raw, label, href, bold, underline, strike, code, italic] = match;
    const url = href && webUrl(href);
    if (label) parts.push(url ? { type: 'link', text: label, url } : { type: 'text', text: raw });
    else {
      const [type, text] = Object.entries({ bold, underline, strike, code, italic }).find(([, value]) => value !== undefined);
      parts.push({ type, text });
    }
    offset = match.index + raw.length;
  }
  if (offset < text.length) parts.push({ type: 'text', text: text.slice(offset) });
  return parts;
}

export function messagePlainText(text, formatted) {
  if (!formatted) return text;
  return messageParts(text, true).map(part =>
    ['text', 'link', 'code'].includes(part.type) ? part.text : messagePlainText(part.text, true)).join('');
}

export function messageLinks(text, formatted) {
  return messageParts(text, formatted).flatMap(part => {
    if (part.type === 'link') return [part.url];
    if (part.type === 'text' || part.type === 'code') return [];
    return messageLinks(part.text, true);
  });
}
