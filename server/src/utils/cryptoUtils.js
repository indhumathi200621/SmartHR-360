const crypto = require('crypto');

const algorithm = 'aes-256-gcm';
const ivLength = 12;
const authTagLength = 16;

function encryptionKey() {
  const configuredKey = process.env.FACE_DESCRIPTOR_ENCRYPTION_KEY || process.env.FACE_ENCRYPTION_KEY;
  if (!configuredKey) {
    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
      const error = new Error('Configure FACE_DESCRIPTOR_ENCRYPTION_KEY (or FACE_ENCRYPTION_KEY) or JWT_SECRET to encrypt face descriptors');
      error.status = 500;
      throw error;
    }
    return crypto.createHash('sha256')
      .update('SmartHR360:face-descriptor:v1\0')
      .update(jwtSecret)
      .digest();
  }
  const key = /^[0-9a-f]{64}$/i.test(configuredKey)
    ? Buffer.from(configuredKey, 'hex')
    : Buffer.from(configuredKey, 'base64');
  if (key.length !== 32) {
    const error = new Error('FACE_DESCRIPTOR_ENCRYPTION_KEY must encode exactly 32 bytes');
    error.status = 500;
    throw error;
  }
  return key;
}

function isFaceDescriptor(descriptor) {
  return Array.isArray(descriptor) &&
    descriptor.length === 128 &&
    descriptor.every((value) => Number.isFinite(value) && value >= -1 && value <= 1);
}

function encryptDescriptor(descriptor) {
  if (!isFaceDescriptor(descriptor)) {
    throw new TypeError('Face descriptor must contain 128 finite values between -1 and 1');
  }
  const iv = crypto.randomBytes(ivLength);
  const cipher = crypto.createCipheriv(algorithm, encryptionKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(descriptor), 'utf8'),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
}

function decryptDescriptor(encryptedDescriptor) {
  const encrypted = Buffer.from(encryptedDescriptor || []);
  if (encrypted.length <= ivLength + authTagLength) {
    throw new Error('Stored face descriptor is invalid');
  }
  const iv = encrypted.subarray(0, ivLength);
  const authTag = encrypted.subarray(ivLength, ivLength + authTagLength);
  const ciphertext = encrypted.subarray(ivLength + authTagLength);
  const decipher = crypto.createDecipheriv(algorithm, encryptionKey(), iv);
  decipher.setAuthTag(authTag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  const descriptor = JSON.parse(plaintext);
  if (!isFaceDescriptor(descriptor)) {
    throw new Error('Stored face descriptor is invalid');
  }
  return descriptor;
}

module.exports = { decryptDescriptor, encryptDescriptor, isFaceDescriptor };
