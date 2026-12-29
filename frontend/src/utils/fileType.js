// Works out a file's type from its extension first (browsers often send a
// generic mime type for things like .tex or .rar), then from the mime type.
const GROUPS = {
  pdf: { color: '#f87171', exts: ['pdf'] },
  image: { color: '#c084fc', exts: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp', 'ico', 'heic', 'avif', 'tif', 'tiff', 'psd', 'ai'] },
  video: { color: '#60a5fa', exts: ['mp4', 'mkv', 'mov', 'avi', 'webm', 'flv', 'wmv', 'm4v', '3gp'] },
  audio: { color: '#f472b6', exts: ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'opus', 'wma'] },
  archive: { color: '#facc15', exts: ['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz'] },
  sheet: { color: '#34d399', exts: ['xls', 'xlsx', 'xlsm', 'csv', 'tsv', 'ods'] },
  slides: { color: '#fb923c', exts: ['ppt', 'pptx', 'odp', 'key'] },
  doc: { color: '#93c5fd', exts: ['doc', 'docx', 'odt', 'rtf', 'pages'] },
  code: {
    color: '#22d3ee',
    exts: ['js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs', 'vue', 'html', 'css', 'scss', 'json', 'xml', 'yml', 'yaml', 'py', 'java', 'c', 'cpp', 'h', 'cs', 'go', 'rs', 'php', 'rb', 'sh', 'bat', 'ps1', 'sql', 'tex', 'env', 'conf', 'ini', 'toml'],
  },
  app: { color: '#a3e635', exts: ['apk', 'aab', 'exe', 'msi', 'dmg', 'deb', 'rpm', 'iso', 'jar'] },
  text: { color: '#cbd5e1', exts: ['txt', 'md', 'log'] },
  file: { color: '#94a3b8', exts: [] },
};

const GROUP_BY_EXT = Object.entries(GROUPS).reduce((map, [group, { exts }]) => {
  exts.forEach((ext) => map.set(ext, group));
  return map;
}, new Map());

const groupFromMime = (mimeType) => {
  const mime = (mimeType || '').toLowerCase();
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.includes('pdf')) return 'pdf';
  if (/zip|rar|tar|7z/.test(mime)) return 'archive';
  if (/excel|spreadsheet/.test(mime)) return 'sheet';
  if (/presentation|powerpoint/.test(mime)) return 'slides';
  if (/word|document/.test(mime)) return 'doc';
  if (mime.startsWith('text/')) return 'text';
  return 'file';
};

// "report.final.PDF" -> "pdf", ".env" -> "env", "README" -> "".
// Anything that doesn't look like an extension ("v1.2 final copy") is ignored.
export const getExtension = (name) => {
  const match = /\.([a-z0-9]{1,8})$/i.exec((name || '').trim());
  return match ? match[1].toLowerCase() : '';
};

export const getFileType = (name, mimeType) => {
  const ext = getExtension(name);
  const group = GROUP_BY_EXT.get(ext) || groupFromMime(mimeType);
  return {
    group,
    color: GROUPS[group].color,
    label: (ext || group).toUpperCase(),
  };
};
