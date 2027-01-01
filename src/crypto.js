// Google refresh_token을 데이터베이스에 저장하기 전 암호화하고, 쓸 때 다시 복호화하는 파일.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const VERSION = 'v1';

function toKey(secret) {
  const trimmed = String(secret ?? '').trim();
  if (!trimmed) return null;
  if (/^[0-9a-f]{64}$/i.test(trimmed)) return Buffer.from(trimmed, 'hex');
  return createHash('sha256').update(trimmed).digest();
}

export function createCipher(secret = process.env.TOKEN_ENCRYPTION_KEY) {
  const key = toKey(secret);
  if (!key) return null;

  return {
    encrypt(plainText) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const encrypted = Buffer.concat([cipher.update(String(plainText), 'utf8'), cipher.final()]);
      const tag = cipher.getAuthTag();
      return [VERSION, iv.toString('base64url'), tag.toString('base64url'), encrypted.toString('base64url')].join(':');
    },

    decrypt(encoded) {
      const [version, ivText, tagText, bodyText] = String(encoded ?? '').split(':');
      if (version !== VERSION || !ivText || !tagText || !bodyText) {
        throw new Error('암호화된 토큰 형식이 올바르지 않아요.');
      }
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivText, 'base64url'));
      decipher.setAuthTag(Buffer.from(tagText, 'base64url'));
      const plain = Buffer.concat([decipher.update(Buffer.from(bodyText, 'base64url')), decipher.final()]);
      return plain.toString('utf8');
    },
  };
}
