import { decodeAttachmentName } from '../../src/attachment-name.js';
import { mediaFilename } from '../flow-thumbnails.js';

export const list = value => Array.isArray(value) ? value : [];
export const text = value => typeof value === 'string' ? value : '';
export const count = value => Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0;
export const key = (...values) => JSON.stringify(values);

export function id(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'string') return value.trim();
  if (value?._bsontype === 'ObjectId' || value?._bsontype === 'Long') return value.toString();
  return '';
}

export function timestamp(...candidates) {
  for (const candidate of candidates) {
    if (!candidate) continue;
    const date = candidate instanceof Date ? candidate : new Date(candidate);
    if (Number.isFinite(date.getTime())) return date.toISOString();
  }
  return '';
}

export function documentTime(row, ...values) {
  const objectId = id(row._id);
  const created = /^[a-f0-9]{24}$/i.test(objectId) ? parseInt(objectId.slice(0, 8), 16) * 1000 : 0;
  return timestamp(...values, created);
}

export function profile(row, personId) {
  const handle = text(row?.username).trim().replace(/^@/, '');
  const name = [text(row?.firstName), text(row?.lastName)].map(value => value.trim()).filter(Boolean).join(' ');
  return { name: name || handle || 'Учасник ' + personId, handle };
}

export function archiveAsset(value, defaultType = '') {
  if (!value) return null;
  const raw = text(value.originalname || value.name || value.filename || value.path || value);
  const filename = typeof value === 'string' || raw === value.path ? raw.split(/[?#]/, 1)[0] : raw;
  const name = decodeAttachmentName(filename.split(/[\\/]/).at(-1).trim());
  if (!name) return null;
  const type = text(value.mimetype || value.type) || defaultType;
  const kind = ['image', 'audio', 'video'].find(group => type.startsWith(group + '/')) || 'file';
  const storedFile = text(value.filename);
  return { name, type, kind, size: count(value.size), unavailable: true,
    ...(kind === 'image' && mediaFilename.test(storedFile) ? { thumbnail: '/api/workspace/thumbnails/' + storedFile } : {}) };
}

export function assets(files) {
  return list(files).map(file => archiveAsset(file)).filter(Boolean);
}
