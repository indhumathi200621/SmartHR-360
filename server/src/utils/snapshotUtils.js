const crypto = require('crypto');
const fsSync = require('fs');
const fs = require('fs/promises');
const path = require('path');

const SERVER_ROOT = path.resolve(__dirname, '../..');
const FACES_DIRECTORY = path.join(SERVER_ROOT, 'uploads', 'faces');
fsSync.mkdirSync(FACES_DIRECTORY, { recursive: true });
const MAX_SNAPSHOT_BYTES = 1024 * 1024;
const MIME_TYPES = {
  'image/jpeg': { extension: 'jpg', signature: (buffer) => buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff },
  'image/png': { extension: 'png', signature: (buffer) => buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) },
  'image/webp': { extension: 'webp', signature: (buffer) => buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP' },
};

function parseSnapshotDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string') {
    throw new TypeError('A live face snapshot is required');
  }
  const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!match) {
    throw new TypeError('Snapshot must be a JPEG, PNG, or WebP data URL');
  }
  const buffer = Buffer.from(match[2], 'base64');
  const mimeType = match[1];
  if (!buffer.length || buffer.length > MAX_SNAPSHOT_BYTES) {
    throw new RangeError('Face snapshot must be smaller than 1 MB');
  }
  if (!MIME_TYPES[mimeType].signature(buffer)) {
    throw new TypeError('Face snapshot image data is invalid');
  }
  return { buffer, extension: MIME_TYPES[mimeType].extension };
}

async function saveFaceSnapshot(dataUrl) {
  const { buffer, extension } = parseSnapshotDataUrl(dataUrl);
  await fs.mkdir(FACES_DIRECTORY, { recursive: true, mode: 0o700 });
  const fileName = `${crypto.randomUUID()}.${extension}`;
  await fs.writeFile(path.join(FACES_DIRECTORY, fileName), buffer, { flag: 'wx', mode: 0o600 });
  return path.posix.join('uploads', 'faces', fileName);
}

async function deleteFaceSnapshot(relativePath) {
  if (!relativePath || typeof relativePath !== 'string') return;
  const absolutePath = path.resolve(SERVER_ROOT, relativePath);
  const relativeToFaces = path.relative(FACES_DIRECTORY, absolutePath);
  if (!relativeToFaces || relativeToFaces.startsWith('..') || path.isAbsolute(relativeToFaces)) {
    throw new Error('Refusing to delete a file outside the private face storage directory');
  }
  try {
    await fs.unlink(absolutePath);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

module.exports = { deleteFaceSnapshot, parseSnapshotDataUrl, saveFaceSnapshot };
