import { createDemo, uid } from './data.js';
import { migrateDemo } from './domain.js';
import { copiedWorkspace } from './workspace-mode.js';

const dataKey = 'brandbot.demo.data.v1';
const sessionKey = copiedWorkspace ? 'brandbot.workspace.profile' : 'brandbot.demo.profile';
const assetDatabase = copiedWorkspace ? 'brandbot-workspace-assets' : 'brandbot-demo-assets';

export function readWorkspace(storage = localStorage) {
  try {
    const state = JSON.parse(storage.getItem(dataKey));
    if (state?.bots && state?.team) return migrateDemo(state);
  } catch { /* Use the fixtures if the stored workspace cannot be read. */ }
  return migrateDemo(createDemo());
}

export function saveWorkspace(state, storage = localStorage) {
  storage.setItem(dataKey, JSON.stringify(state));
}

export function readProfile(storage = localStorage) {
  try { return storage.getItem(sessionKey) ?? 'owner'; }
  catch { return 'owner'; }
}

export function saveProfile(id, storage = localStorage) {
  storage.setItem(sessionKey, id);
}

function openAssets() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(assetDatabase, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('files');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(Error('Сховище вкладень недоступне.'));
  });
}

async function assetsTransaction(mode, operate) {
  const db = await openAssets();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('files', mode);
      const request = operate(tx.objectStore('files'));
      tx.oncomplete = () => resolve(request?.result);
      tx.onabort = tx.onerror = () => reject(Error('Не вдалося прочитати або зберегти вкладення.'));
    });
  } finally { db.close(); }
}

export const MAX_ASSET_BYTES = 25 * 1024 * 1024;
export const mediaAccept = 'image/jpeg,image/png,image/webp,image/gif,video/*,audio/*,.pdf,.doc,.docx,.txt';

export function assetKind(type, name = '') {
  if (/^image\/(?:jpeg|png|webp|gif)$/i.test(type) || /\.(?:png|jpe?g|webp|gif)$/i.test(name)) return 'image';
  if (/^video\//i.test(type)) return 'video';
  if (/^audio\//i.test(type)) return 'audio';
  if (/\.(pdf|docx?|txt)$/i.test(name)) return 'file';
  return null;
}

export async function saveAssets(files, imageOnly = false) {
  const entries = Array.from(files, file => ({
    file, item: { id: uid(), name: file.name, type: file.type, size: file.size, kind: assetKind(file.type, file.name) },
  }));
  if (entries.some(({ item }) => !item.kind || (imageOnly && item.kind !== 'image'))) {
    throw Error(imageOnly ? 'Оберіть PNG, JPEG, GIF або WebP.' : 'Формат одного з файлів не підтримується.');
  }
  if (entries.some(({ item }) => item.size > MAX_ASSET_BYTES)) throw Error('Максимальний розмір одного файлу в демо — 25 МБ.');
  if (entries.length) await assetsTransaction('readwrite', store => entries.forEach(({ file, item }) => store.put(file, item.id)));
  return entries.map(({ item }) => item);
}

export async function openAsset(asset) {
  if (asset?.unavailable) return '';
  if (asset?.filename && asset.url?.startsWith('/uploads/')) return asset.url;
  if (!asset?.id) return asset?.url || '';
  const blob = await assetsTransaction('readonly', store => store.get(asset.id));
  if (!blob) throw Error('Вкладення недоступне в цьому браузері.');
  return URL.createObjectURL(blob);
}

export async function clearAssets() {
  await assetsTransaction('readwrite', store => store.clear());
}

const hex = bytes => Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, '0')).join('');
const decode = value => new Uint8Array(value.match(/../g).map(byte => Number.parseInt(byte, 16)));

async function hashDemoPassword(password, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: decode(salt), iterations: 120000, hash: 'SHA-256' }, key, 256));
}

export async function makeDemoCredential(password) {
  if (password.length < 12 || password.length > 128) throw Error('Демо-пароль має містити від 12 до 128 символів.');
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  return { salt, digest: await hashDemoPassword(password, salt) };
}

export async function validDemoPassword(password, credential) {
  return !credential || await hashDemoPassword(password, credential.salt) === credential.digest;
}
