// Which files open in our text viewer, and how they are coloured.

// Same rule as resolveInlineContentType in backend/utils/viewableFiles.js:
// whatever the server would send as plain text belongs in the text viewer.
const INERT_IMAGES = /^image\/(png|jpe?g|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon)$/i;
const INERT_MEDIA = /^(video|audio)\/[\w.-]+$/i;

export const isTextFile = (mimeType) => {
  const type = String(mimeType || '').split(';')[0].trim().toLowerCase();
  return type !== 'application/pdf' && !INERT_IMAGES.test(type) && !INERT_MEDIA.test(type);
};

const LANGUAGES = {
  javascript: ['JavaScript', 'js jsx mjs cjs'],
  typescript: ['TypeScript', 'ts tsx mts cts'],
  json: ['JSON', 'json jsonc webmanifest map'],
  xml: ['HTML / XML', 'html htm xml svg vue xhtml rss'],
  css: ['CSS', 'css'],
  scss: ['SCSS', 'scss sass'],
  less: ['Less', 'less'],
  markdown: ['Markdown', 'md markdown mdx'],
  python: ['Python', 'py pyw'],
  java: ['Java', 'java'],
  kotlin: ['Kotlin', 'kt kts'],
  c: ['C', 'c h'],
  cpp: ['C++', 'cpp cc cxx hpp hh ino'],
  csharp: ['C#', 'cs'],
  go: ['Go', 'go'],
  rust: ['Rust', 'rs'],
  ruby: ['Ruby', 'rb'],
  php: ['PHP', 'php'],
  swift: ['Swift', 'swift'],
  r: ['R', 'r'],
  lua: ['Lua', 'lua'],
  perl: ['Perl', 'pl pm'],
  sql: ['SQL', 'sql'],
  graphql: ['GraphQL', 'graphql gql'],
  bash: ['Shell', 'sh bash zsh'],
  powershell: ['PowerShell', 'ps1 psm1'],
  yaml: ['YAML', 'yml yaml'],
  ini: ['Config', 'ini toml conf cfg env properties editorconfig gitconfig'],
  diff: ['Diff', 'diff patch'],
  latex: ['LaTeX', 'tex sty cls bib'],
  dockerfile: ['Dockerfile', 'dockerfile'],
  makefile: ['Makefile', 'makefile mk'],
};

const BY_EXTENSION = Object.fromEntries(
  Object.entries(LANGUAGES).flatMap(([id, [label, extensions]]) => extensions.split(' ').map((ext) => [ext, { id, label }]))
);
const PLAIN = { log: 'Log', csv: 'CSV', tsv: 'TSV' };

/** { id, label }. `id` is null when the file has no colouring. */
export const languageOf = (name = '') => {
  const base = name.toLowerCase();
  if (base.startsWith('.env')) return BY_EXTENSION.env;
  const ext = base.split('.').pop(); // "Dockerfile" has no dot, so it is its own extension
  return (Object.hasOwn(BY_EXTENSION, ext) && BY_EXTENSION[ext]) || { id: null, label: (Object.hasOwn(PLAIN, ext) && PLAIN[ext]) || 'Text' };
};

/** Bytes to text. Windows tools often save UTF-16, which starts with a marker. */
export const decodeText = (buffer) => {
  const [a, b] = new Uint8Array(buffer.slice(0, 2));
  const encoding = a === 0xff && b === 0xfe ? 'utf-16le' : a === 0xfe && b === 0xff ? 'utf-16be' : 'utf-8';
  // stream: true drops a character that was cut in half at the end
  return new TextDecoder(encoding).decode(buffer, { stream: true });
};

export const escapeHtml = (text) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Splits highlighted HTML into lines, closing and reopening tags that span several lines. */
export const splitHtmlLines = (html) => {
  let open = [];
  return html.split('\n').map((line) => {
    const start = open.join('');
    (line.match(/<span[^>]*>|<\/span>/g) || []).forEach((tag) => {
      open = tag === '</span>' ? open.slice(0, -1) : [...open, tag];
    });
    return start + line + '</span>'.repeat(open.length);
  });
};

/** One HTML string per line. The highlighter escapes the file's own HTML. */
export const highlightLines = async (text, language) => {
  const [{ default: hljs }, latex, dockerfile, powershell] = await Promise.all([
    import('highlight.js/lib/common'),
    import('highlight.js/lib/languages/latex'),
    import('highlight.js/lib/languages/dockerfile'),
    import('highlight.js/lib/languages/powershell'),
  ]);
  hljs.registerLanguage('latex', latex.default);
  hljs.registerLanguage('dockerfile', dockerfile.default);
  hljs.registerLanguage('powershell', powershell.default);
  return splitHtmlLines(hljs.highlight(text, { language, ignoreIllegals: true }).value);
};
