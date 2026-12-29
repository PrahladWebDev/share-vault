import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AArrowDown, AArrowUp, Check, ChevronDown, ChevronUp, Copy, Download, FileText, Search, WrapText, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { filesAPI } from '../api/files';
import { formatBytes } from '../utils/formatters';
import { copyText } from '../utils/share';
import { decodeText, escapeHtml, highlightLines, isTextFile, languageOf } from '../utils/textFile';
import { LogoMark } from '../components/ui/Logo';
import { PasswordGate, PublicError, PublicLoading } from '../components/share/PublicLayout';

const BYTE_LIMIT = 1024 * 1024;
const LINE_LIMIT = 20000;
const COLOUR_LIMIT = 300 * 1024; // colouring bigger files makes the page slow
const BLOCK = 200; // lines per block; blocks off screen are skipped by the browser
const SIZES = [11, 12, 13, 14, 16, 18, 20];

const saved = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(`viewer.${key}`)) ?? fallback;
  } catch {
    return fallback;
  }
};
const save = (key, value) => {
  try {
    localStorage.setItem(`viewer.${key}`, JSON.stringify(value));
  } catch { /* private mode: the choice just isn't remembered */ }
};

const markMatches = (line, query) => {
  const lower = line.toLowerCase();
  let html = '';
  let from = 0;
  for (let at = lower.indexOf(query); at !== -1; at = lower.indexOf(query, from)) {
    html += `${escapeHtml(line.slice(from, at))}<mark>${escapeHtml(line.slice(at, at + query.length))}</mark>`;
    from = at + query.length;
  }
  return html + escapeHtml(line.slice(from));
};

const Lines = memo(({ lines, html, start, query, current }) => (
  <div className="viewer-block" style={{ '--lines': lines.length }}>
    {lines.map((line, i) => {
      const number = start + i + 1;
      const found = query && line.toLowerCase().includes(query);
      return (
        <div key={number} id={`L${number}`} className={`viewer-line ${number === current ? 'is-current' : ''}`}>
          <span className="viewer-number" aria-hidden="true">{number}</span>
          <code dangerouslySetInnerHTML={{ __html: (found ? markMatches(line, query) : html?.[i] ?? escapeHtml(line)) || '\n' }} />
        </div>
      );
    })}
  </div>
));

const Tool = ({ icon: Icon, label, active, ...props }) => (
  <button type="button" title={label} aria-label={label} aria-pressed={active} className={`icon-btn ${active ? '!text-brand-200 bg-brand-600/20' : ''}`} {...props}>
    <Icon size={18} />
  </button>
);

const TextViewerPage = () => {
  const { token } = useParams();
  const [info, setInfo] = useState(null);
  const [accessKey, setAccessKey] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('a'));
  const [error, setError] = useState(null);
  const [text, setText] = useState(null);
  const [coloured, setColoured] = useState(null);
  const [wrap, setWrap] = useState(() => saved('wrap', true));
  const [size, setSize] = useState(() => (SIZES.includes(saved('size')) ? saved('size') : 13));
  const [search, setSearch] = useState('');
  const [hit, setHit] = useState(0);
  const [copied, setCopied] = useState(false);
  const searchRef = useRef(null);

  const load = useCallback((key) => {
    filesAPI
      .getFileInfo(token, key)
      .then((res) => {
        setAccessKey(key || null);
        setInfo(res.data.data);
      })
      .catch((err) => setError(err.response?.data?.message || 'File not found or link has expired'));
  }, [token]);

  // The key is only needed once, on the first load
  useEffect(() => { load(accessKey); }, [load]); // eslint-disable-line react-hooks/exhaustive-deps

  const viewUrl = filesAPI.getViewUrl(token, accessKey);
  const readable = !!info && !info.locked && info.isViewable && isTextFile(info.mimeType);
  const language = useMemo(() => languageOf(info?.originalName), [info]);

  useEffect(() => {
    if (!readable) return undefined;
    document.title = `${info.originalName} | ShareVault`;
    if (!info.size) {
      setText('');
      return undefined;
    }
    const controller = new AbortController();
    fetch(viewUrl, { headers: { Range: `bytes=0-${BYTE_LIMIT - 1}` }, signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error('Could not open this file');
        return r.arrayBuffer();
      })
      .then((buffer) => setText(decodeText(buffer).replace(/\r\n?/g, '\n')))
      .catch((err) => { if (err.name !== 'AbortError') setError('Could not open this file. Please try again'); });
    return () => controller.abort();
  }, [readable, info, viewUrl]);

  const { lines, cut } = useMemo(() => {
    const all = (text ?? '').split('\n');
    if (all.length > 1 && all[all.length - 1] === '') all.pop(); // the newline that ends the file
    return { lines: all.slice(0, LINE_LIMIT), cut: all.length > LINE_LIMIT || (info?.size || 0) > BYTE_LIMIT };
  }, [text, info]);

  useEffect(() => {
    if (!text || !language.id || text.length > COLOUR_LIMIT) return undefined;
    let live = true;
    highlightLines(text, language.id).then((html) => live && setColoured(html)).catch(() => {}); // plain text still works
    return () => { live = false; };
  }, [text, language]);

  const query = search.toLowerCase();
  const hits = useMemo(
    () => (query ? lines.flatMap((line, i) => (line.toLowerCase().includes(query) ? [i + 1] : [])) : []),
    [lines, query]
  );
  const current = hits[hit];

  useEffect(() => {
    if (current) document.getElementById(`L${current}`)?.scrollIntoView({ block: 'center' });
  }, [current, query]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && searchRef.current) {
        e.preventDefault();
        searchRef.current.focus();
        searchRef.current.select();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const blocks = useMemo(() => {
    const out = [];
    for (let i = 0; i < lines.length; i += BLOCK) out.push({ start: i, lines: lines.slice(i, i + BLOCK), html: coloured?.slice(i, i + BLOCK) });
    return out;
  }, [lines, coloured]);

  if (error) return <PublicError title="File Not Available" message={error} />;
  if (!info) return <PublicLoading />;
  if (info.locked) {
    return (
      <PasswordGate
        unlock={(password) => filesAPI.unlock(token, password).then((r) => r.data.data.key)}
        onUnlocked={load}
      />
    );
  }
  if (!readable) return <PublicError title="Can't show this file here" message="Open its share link to see or download it." />;
  if (text === null) return <PublicLoading />;

  const step = (by) => hits.length && setHit((h) => (h + by + hits.length) % hits.length);
  const resize = (by) => {
    const next = SIZES[SIZES.indexOf(size) + by];
    setSize(next);
    save('size', next);
  };
  const copy = async () => {
    if (!(await copyText(text))) {
      toast.error('Could not copy');
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="viewer h-screen flex flex-col bg-vault-dark">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 sm:px-5 py-2.5 border-b border-vault-border/60 bg-vault-panel">
        <Link to="/" title="ShareVault" className="hidden sm:block flex-shrink-0"><LogoMark size={36} /></Link>
        <div className="flex items-center gap-3 min-w-0 flex-1 basis-52">
          <span className="h-10 w-10 rounded-2xl bg-brand-600/15 text-brand-300 flex items-center justify-center flex-shrink-0"><FileText size={20} /></span>
          <div className="min-w-0">
            <h1 className="text-sm font-semibold text-white truncate" title={info.originalName}>{info.originalName}</h1>
            <p className="text-xs text-gray-400 truncate">
              {language.label} · {formatBytes(info.size)} · {text ? lines.length.toLocaleString() : 0}{cut && '+'} {lines.length === 1 && text ? 'line' : 'lines'}
            </p>
          </div>
        </div>

        <div role="search" className="order-last lg:order-none w-full lg:w-72 flex items-center h-10 rounded-full bg-vault-dark/60 border border-vault-border focus-within:border-brand-400 pl-3.5 pr-1">
          <Search size={15} className="text-gray-500 flex-shrink-0" />
          <input
            ref={searchRef}
            value={search}
            onChange={(e) => { setSearch(e.target.value); setHit(0); }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') step(e.shiftKey ? -1 : 1);
              if (e.key === 'Escape') setSearch('');
            }}
            placeholder="Find in file"
            aria-label="Find in file"
            className="flex-1 min-w-0 bg-transparent px-2.5 text-base sm:text-sm text-gray-100 placeholder-gray-500 focus:outline-none"
          />
          {search && (
            <>
              <span className="text-xs text-gray-400 whitespace-nowrap px-1" aria-live="polite">{hits.length ? `${hit + 1}/${hits.length}` : 'No match'}</span>
              <button type="button" onClick={() => step(-1)} aria-label="Previous match" className="icon-btn !h-8 !w-8"><ChevronUp size={16} /></button>
              <button type="button" onClick={() => step(1)} aria-label="Next match" className="icon-btn !h-8 !w-8"><ChevronDown size={16} /></button>
              <button type="button" onClick={() => setSearch('')} aria-label="Clear search" className="icon-btn !h-8 !w-8"><X size={15} /></button>
            </>
          )}
        </div>

        <div className="flex items-center gap-0.5 flex-shrink-0">
          <Tool icon={AArrowDown} label="Smaller text" disabled={size === SIZES[0]} onClick={() => resize(-1)} />
          <Tool icon={AArrowUp} label="Bigger text" disabled={size === SIZES[SIZES.length - 1]} onClick={() => resize(1)} />
          <Tool icon={WrapText} label="Wrap long lines" active={wrap} onClick={() => { setWrap(!wrap); save('wrap', !wrap); }} />
          <Tool icon={copied ? Check : Copy} label={copied ? 'Copied' : 'Copy all'} onClick={copy} />
          <a href={filesAPI.getDownloadUrl(token, accessKey)} title="Download" aria-label="Download" className="btn-primary !px-3 sm:!px-5 ml-1.5">
            <Download size={17} />
            <span className="hidden sm:inline">Download</span>
          </a>
        </div>
      </header>

      {cut && (
        <p className="px-5 py-2 text-xs text-yellow-300 bg-yellow-500/10">
          This file is large, so only the first part is shown. Download it for the full file.
        </p>
      )}

      <main tabIndex={0} aria-label="File content" className={`viewer-body flex-1 overflow-auto focus:outline-none ${wrap ? 'is-wrapped' : ''}`} style={{ fontSize: size, '--digits': String(lines.length).length }}>
        {text ? (
          <div className="viewer-code">
            {blocks.map((b) => (
              <Lines key={b.start} {...b} query={query} current={current > b.start && current <= b.start + BLOCK ? current : null} />
            ))}
          </div>
        ) : (
          <p className="p-10 text-center text-sm text-gray-500">This file is empty.</p>
        )}
      </main>
    </div>
  );
};

export default TextViewerPage;
