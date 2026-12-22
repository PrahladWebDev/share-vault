import { getFileKey } from './crypto';

/** Full link for a file, including its secret key if it is encrypted. */
export const shareUrlFor = (file, token = file?.shareToken) => {
  if (!token) return null;
  const url = `${window.location.origin}/share/${token}`;
  if (!file.encrypted) return url;
  const key = getFileKey(file._id || file.id);
  return key ? `${url}#k=${key}` : url;
};

export const missingKey = (file) => !!file?.encrypted && !getFileKey(file._id || file.id);

export const copyText = async (text) => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};

export const EXPIRY_OPTIONS = [
  { hours: 1, label: '1 hour' },
  { hours: 24, label: '1 day' },
  { hours: 72, label: '3 days' },
  { hours: 168, label: '7 days' },
  { hours: 720, label: '30 days' },
];

/** maxHours null = no limit (admins), who can also choose "Never". */
export const expiryOptionsFor = (maxHours) => [
  ...EXPIRY_OPTIONS.filter((o) => maxHours === null || o.hours <= maxHours),
  ...(maxHours === null ? [{ hours: null, label: 'Never' }] : []),
];
