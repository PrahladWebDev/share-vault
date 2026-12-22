import { useEffect, useState } from 'react';

const TEXT_LIMIT = 64 * 1024;

const TextPreview = ({ url, size }) => {
  const [text, setText] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    if (!size) {
      setText('');
      return undefined;
    }
    fetch(url, { headers: { Range: `bytes=0-${TEXT_LIMIT - 1}` }, signal: controller.signal })
      .then((r) => (r.ok ? r.text() : null))
      .then(setText)
      .catch(() => {});
    return () => controller.abort();
  }, [url, size]);

  if (text === null) return null;
  return (
    <div className="text-left">
      <pre className="max-h-80 overflow-auto rounded-2xl bg-vault-dark/60 border border-vault-border/60 p-4 text-xs text-gray-300 font-mono whitespace-pre-wrap break-words">
        {text || '(empty file)'}
      </pre>
      {size > TEXT_LIMIT && <p className="text-xs text-gray-500 mt-2">Showing the first 64 KB. Download for the full file.</p>}
    </div>
  );
};

const FilePreview = ({ name, mimeType = '', size, url }) => {
  const type = mimeType.toLowerCase();
  if (/^image\/(png|jpe?g|gif|webp|avif|bmp)$/.test(type)) {
    return <img src={url} alt={name} className="mx-auto max-h-[60vh] rounded-2xl" />;
  }
  if (type.startsWith('video/')) {
    return <video src={url} controls preload="metadata" className="mx-auto max-h-[60vh] w-full rounded-2xl bg-black" />;
  }
  if (type.startsWith('audio/')) return <audio src={url} controls className="w-full" />;
  if (type === 'application/pdf') {
    return <iframe src={url} title={name} className="w-full h-[60vh] rounded-2xl border border-vault-border/60 bg-white" />;
  }
  return <TextPreview url={url} size={size} />;
};

export default FilePreview;
