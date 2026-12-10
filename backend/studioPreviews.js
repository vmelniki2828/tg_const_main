const { execFile } = require('node:child_process');
const { lstat } = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');

const execute = promisify(execFile);
const mediaFile = /^[a-z0-9][a-z0-9_.-]{0,250}\.(?:avif|gif|jpe?g|png|webp|mp4|mov|webm|m4v|mkv)$/i;
const cacheLimit = 16 * 1024 * 1024;
const maxGenerated = 128;
const simultaneous = 2;

async function renderPreview(source) {
  const { stdout } = await execute('ffmpeg', [
    '-v', 'error', '-nostdin', '-threads', '1', '-filter_threads', '1',
    '-protocol_whitelist', 'file,pipe', '-i', source,
    '-vf', "scale=w='min(192,iw)':h='min(128,ih)':force_original_aspect_ratio=decrease",
    '-frames:v', '1', '-an', '-c:v', 'libwebp', '-quality', '75', '-f', 'webp', 'pipe:1',
  ], { encoding: 'buffer', timeout: 8000, maxBuffer: 256 * 1024, windowsHide: true });
  if (!stdout.length) throw new Error('No media preview produced');
  return stdout;
}

function createStudioPreviews(uploadsDir, render = renderPreview) {
  const cache = new Map();
  const inFlight = new Map();
  const queue = [];
  let cacheBytes = 0;
  let running = 0;

  function next() {
    if (running >= simultaneous || !queue.length) return;
    const job = queue.shift();
    running++;
    void job().finally(() => { running--; next(); });
  }

  async function preview(file) {
    if (!mediaFile.test(file)) return undefined;
    const source = path.join(uploadsDir, file);
    const stat = await lstat(source).catch(() => null);
    if (!stat?.isFile()) return undefined;
    const key = JSON.stringify([file, stat.mtimeMs, stat.size]);
    const hit = cache.get(key);
    if (hit) {
      cache.delete(key);
      cache.set(key, hit);
      return hit;
    }
    if (inFlight.has(key)) return inFlight.get(key);
    if (inFlight.size >= maxGenerated) throw Object.assign(new Error('Preview queue is full'), { status: 503 });

    const pending = new Promise((resolve, reject) => queue.push(async () => {
      try {
        const image = await render(source);
        cache.set(key, image);
        cacheBytes += image.length;
        while (cacheBytes > cacheLimit) {
          const first = cache.keys().next().value;
          cacheBytes -= cache.get(first).length;
          cache.delete(first);
        }
        resolve(image);
      } catch (error) { reject(error); }
      finally { inFlight.delete(key); }
    }));
    inFlight.set(key, pending);
    next();
    return pending;
  }

  return async (req, res) => {
    try {
      const image = await preview(req.params.file);
      if (!image) return res.sendStatus(404);
      res.type('webp').send(image);
    } catch (error) {
      res.sendStatus(error.status === 503 ? 503 : 422);
    }
  };
}

module.exports = { createStudioPreviews, renderPreview };
