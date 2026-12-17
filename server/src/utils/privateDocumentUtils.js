const crypto = require('crypto');
const fsSync = require('fs');
const fs = require('fs/promises');
const path = require('path');

const SERVER_ROOT = path.resolve(__dirname, '../..');
const DOCUMENT_DIRECTORY = path.join(SERVER_ROOT, 'uploads', 'leave-docs');
fsSync.mkdirSync(DOCUMENT_DIRECTORY, { recursive: true });
const DOCUMENT_TYPES = {
  'application/pdf': {
    extension: 'pdf',
    isValid: (buffer) => buffer.subarray(0, 5).toString('ascii') === '%PDF-',
  },
  'image/jpeg': {
    extension: 'jpg',
    isValid: (buffer) => buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
  },
  'image/png': {
    extension: 'png',
    isValid: (buffer) => buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  },
};
const MAX_DOCUMENT_BYTES = 1024 * 1024;

function parseLeaveDocument(dataUrl) {
  if (typeof dataUrl !== 'string') throw new TypeError('Supporting document must be a PDF, JPEG, or PNG data URL');
  const match = dataUrl.match(/^data:(application\/pdf|image\/jpeg|image\/png);base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!match) throw new TypeError('Supporting document must be a PDF, JPEG, or PNG file');
  const buffer = Buffer.from(match[2], 'base64');
  const type = DOCUMENT_TYPES[match[1]];
  if (!buffer.length || buffer.length > MAX_DOCUMENT_BYTES) {
    throw new RangeError('Supporting document must be no larger than 1 MB');
  }
  if (!type.isValid(buffer)) throw new TypeError('Supporting document file contents are invalid');
  return { buffer, extension: type.extension };
}

async function saveLeaveDocument(dataUrl) {
  const { buffer, extension } = parseLeaveDocument(dataUrl);
  await fs.mkdir(DOCUMENT_DIRECTORY, { recursive: true, mode: 0o700 });
  const fileName = `${crypto.randomUUID()}.${extension}`;
  await fs.writeFile(path.join(DOCUMENT_DIRECTORY, fileName), buffer, { flag: 'wx', mode: 0o600 });
  return path.posix.join('uploads', 'leave-docs', fileName);
}

async function deleteLeaveDocument(relativePath) {
  if (!relativePath || typeof relativePath !== 'string') return;
  const absolutePath = path.resolve(SERVER_ROOT, relativePath);
  const relativeToDocuments = path.relative(DOCUMENT_DIRECTORY, absolutePath);
  if (!relativeToDocuments || relativeToDocuments.startsWith('..') || path.isAbsolute(relativeToDocuments)) {
    throw new Error('Refusing to delete a file outside private leave document storage');
  }
  try {
    await fs.unlink(absolutePath);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

module.exports = { deleteLeaveDocument, parseLeaveDocument, saveLeaveDocument };
