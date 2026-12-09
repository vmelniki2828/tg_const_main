'use strict';

const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { mkdir, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const { createInterface } = require('node:readline');
const { createRequire } = require('node:module');

const { MongoClient } = createRequire(join(__dirname, '../demo/package.json'))('mongodb');
const database = 'mongodb://127.0.0.1:27178/tg_const_main_clone?directConnection=true';

// Runs inside the known production container. Reads source images one at a time and streams
// resized JPEGs. Image bytes and filenames are never passed through shell interpolation.
function remoteProgram(filenames, pattern) {
  const { spawnSync } = require('node:child_process');
  const { lstatSync } = require('node:fs');
  for (const filename of filenames) {
    if (!pattern.test(filename)) continue;
    const path = 'uploads/' + filename;
    try {
      if (!lstatSync(path).isFile()) continue;
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    const result = spawnSync('ffmpeg', ['-nostdin', '-v', 'error', '-threads', '1', '-filter_threads', '1',
      '-i', path, '-vf', 'scale=320:224:force_original_aspect_ratio=decrease', '-frames:v', '1', '-threads', '1',
      '-q:v', '4', '-f', 'image2pipe', '-vcodec', 'mjpeg', 'pipe:1'],
    { maxBuffer: 256 * 1024, timeout: 15000 });
    if (result.status === 0 && result.stdout.length) {
      process.stdout.write(JSON.stringify([filename, result.stdout.toString('base64')]) + '\n');
    }
  }
}

async function collectFiles(db, pattern) {
  const files = new Set();
  const bots = db.collection('bots').find({}, { projection: { 'editorState.blocks': 1 } });
  for await (const bot of bots) {
    for (const block of bot.editorState?.blocks || []) {
      for (const item of [block, ...(block.questions || [])]) {
        for (const media of item.mediaFiles || []) {
          if (typeof media.filename === 'string' && pattern.test(media.filename)) files.add(media.filename);
        }
      }
    }
  }
  return [...files];
}

async function main() {
  const host = process.argv[2];
  if (!host || !/^(?:[a-z_][a-z0-9_-]*@)?[a-z0-9][a-z0-9.-]+$/i.test(host)) {
    throw Error('Usage: node ops/pull-flow-thumbnails.cjs <SSH host or alias>');
  }
  const { mediaFilename, thumbnailDirectory } = await import('../demo/server/flow-thumbnails.js');
  const client = new MongoClient(database, { serverSelectionTimeoutMS: 4000 });
  let ssh;
  try {
    await client.connect();
    const db = client.db();
    if (!await db.collection('_brandbot_snapshot').findOne({ source: 'tg_const_main' })) throw Error('Local snapshot is incomplete');
    const files = await collectFiles(db, mediaFilename);
    const allowed = new Set(files);
    await mkdir(thumbnailDirectory, { recursive: true });
    ssh = spawn('ssh', ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=10', host,
      'docker exec -i tg_const_main-backend-1 nice -n 15 node -'], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
    const exited = once(ssh, 'close');
    ssh.stdin.end(`(${remoteProgram.toString()})(${JSON.stringify(files)}, ${mediaFilename});`);
    let count = 0;
    for await (const line of createInterface({ input: ssh.stdout, crlfDelay: Infinity })) {
      const [filename, encoded] = JSON.parse(line);
      if (!allowed.has(filename) || typeof encoded !== 'string' || encoded.length > 350000) throw Error('Invalid thumbnail record');
      const image = Buffer.from(encoded, 'base64');
      if (image[0] !== 0xff || image[1] !== 0xd8) throw Error('Invalid JPEG');
      await writeFile(join(thumbnailDirectory, filename + '.jpg'), image);
      count++;
    }
    if ((await exited)[0] !== 0) throw Error('Thumbnail export failed');
    console.log(`Imported ${count} of ${files.length} thumbnails`);
  } finally {
    if (ssh && ssh.exitCode === null) ssh.kill();
    await client.close();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
