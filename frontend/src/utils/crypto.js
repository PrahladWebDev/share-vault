/**
 * End-to-end encryption for shared files (AES-256-GCM, Web Crypto).
 *
 * The key is made in the browser and only ever lives in the part of the link
 * after "#", which browsers never send to a server.
 *
 * File layout:
 *   "SVE1" | chunk size (uint32) | nonce prefix (8 bytes) | encrypted chunks
 * Each chunk's IV is prefix + chunk number. The header and an "is this the last
 * chunk" byte are authenticated with every chunk, so chunks can't be reordered,
 * swapped or cut off without decryption failing.
 */
const MAGIC = [0x53, 0x56, 0x45, 0x31]; // SVE1
const HEADER = 16;
const TAG = 16;
const CHUNK = 1024 * 1024;

const toBase64Url = (bytes) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const fromBase64Url = (s) =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

const paramsFor = (header, index, isLast) => {
  const iv = new Uint8Array(12);
  iv.set(header.subarray(8, 16));
  new DataView(iv.buffer).setUint32(8, index);
  const additionalData = new Uint8Array(HEADER + 1);
  additionalData.set(header);
  additionalData[HEADER] = isLast ? 1 : 0;
  return { name: 'AES-GCM', iv, additionalData };
};

export const encryptFile = async (file, onProgress) => {
  const rawKey = crypto.getRandomValues(new Uint8Array(32));
  const key = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['encrypt']);

  const header = new Uint8Array(HEADER);
  header.set(MAGIC);
  new DataView(header.buffer).setUint32(4, CHUNK);
  header.set(crypto.getRandomValues(new Uint8Array(8)), 8);

  const parts = [header];
  const count = Math.max(1, Math.ceil(file.size / CHUNK));
  for (let i = 0; i < count; i += 1) {
    const plain = await file.slice(i * CHUNK, (i + 1) * CHUNK).arrayBuffer();
    parts.push(new Blob([await crypto.subtle.encrypt(paramsFor(header, i, i === count - 1), key, plain)]));
    onProgress?.(Math.round(((i + 1) / count) * 100));
  }
  return { blob: new Blob(parts, { type: 'application/octet-stream' }), key: toBase64Url(rawKey) };
};

/** Decrypts a download as it streams in. Throws if the key is wrong or the file was altered. */
export const decryptStream = async (body, keyText, mimeType, totalSize, onProgress) => {
  const key = await crypto.subtle.importKey('raw', fromBase64Url(keyText), 'AES-GCM', false, ['decrypt']);
  const reader = body.getReader();
  const parts = [];
  let header = null;
  let headerFilled = 0;
  const headerBuf = new Uint8Array(HEADER);
  let buf = null;
  let filled = 0;
  let index = 0;
  let received = 0;

  const flush = async (isLast) => {
    const plain = await crypto.subtle.decrypt(paramsFor(header, index, isLast), key, buf.subarray(0, filled));
    parts.push(new Blob([plain]));
    index += 1;
    filled = 0;
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.length;
    let pos = 0;

    while (pos < value.length) {
      if (!header) {
        const n = Math.min(HEADER - headerFilled, value.length - pos);
        headerBuf.set(value.subarray(pos, pos + n), headerFilled);
        headerFilled += n;
        pos += n;
        if (headerFilled === HEADER) {
          const chunk = new DataView(headerBuf.buffer).getUint32(4);
          if (!MAGIC.every((b, i) => headerBuf[i] === b) || chunk !== CHUNK) throw new Error('Not an encrypted file');
          header = headerBuf;
          buf = new Uint8Array(CHUNK + TAG);
        }
      } else {
        // The buffer is full and there is more data, so this isn't the last chunk.
        if (filled === buf.length) await flush(false);
        const n = Math.min(buf.length - filled, value.length - pos);
        buf.set(value.subarray(pos, pos + n), filled);
        filled += n;
        pos += n;
      }
    }
    if (totalSize) onProgress?.(Math.min(100, Math.round((received / totalSize) * 100)));
  }
  if (!header) throw new Error('Not an encrypted file');
  await flush(true);
  return new Blob(parts, { type: mimeType });
};

// Keys for files this browser encrypted, so "Copy link" keeps working in My
// Files. They exist nowhere else: clearing site data loses them.
const STORE = 'sv_file_keys';
const readKeys = () => {
  try {
    return JSON.parse(localStorage.getItem(STORE)) || {};
  } catch {
    return {};
  }
};

export const saveFileKey = (fileId, key) => {
  try {
    localStorage.setItem(STORE, JSON.stringify({ ...readKeys(), [fileId]: key }));
  } catch {
    /* storage is full or blocked: the link shown after upload still works */
  }
};
export const getFileKey = (fileId) => readKeys()[fileId] || null;
