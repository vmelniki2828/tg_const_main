import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const thumbnailDirectory = join(homedir(), '.brandbot', 'flow-thumbnails');
export const mediaFilename = /^media-\d+-\d+\.(?:png|jpe?g|gif|webp|bmp)$/i;

export async function readFlowThumbnail(file) {
  if (!mediaFilename.test(file)) return null;
  try { return await readFile(join(thumbnailDirectory, file + '.jpg')); }
  catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}
