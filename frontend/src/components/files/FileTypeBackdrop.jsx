import {
  AppWindow,
  Archive,
  Binary,
  Code2,
  FileText,
  Film,
  Image,
  Music,
  Presentation,
  Table2,
  Type,
} from 'lucide-react';

import { getFileType } from '../../utils/fileType';

const GLYPHS = {
  pdf: FileText,
  image: Image,
  video: Film,
  audio: Music,
  archive: Archive,
  sheet: Table2,
  slides: Presentation,
  doc: FileText,
  code: Code2,
  app: AppWindow,
  text: Type,
  file: Binary,
};

// Large faded page icon with the file's extension on it, sitting behind a
// card's content. The parent needs `relative overflow-hidden`.
const FileTypeBackdrop = ({ name, mimeType }) => {
  const { group, color, label } = getFileType(name, mimeType);
  const Glyph = GLYPHS[group];

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 select-none"
      style={{ background: `radial-gradient(circle at 85% 55%, ${color}1f, transparent 55%)` }}
    >
      <svg
        viewBox="0 0 96 120"
        className="absolute right-14 top-1/2 h-36 -translate-y-1/2 rotate-12 opacity-20 transition-all duration-500 group-hover:rotate-6 group-hover:scale-110 group-hover:opacity-30"
      >
        <path
          d="M12 2h50l32 32v74a10 10 0 0 1-10 10H12A10 10 0 0 1 2 108V12A10 10 0 0 1 12 2Z"
          fill={color}
          fillOpacity="0.25"
          stroke={color}
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <path d="M62 2v22a10 10 0 0 0 10 10h22" fill="none" stroke={color} strokeWidth="3" strokeLinejoin="round" />
        <Glyph x="30" y="36" width="36" height="36" color={color} strokeWidth={2} />
        <text
          x="48"
          y="100"
          textAnchor="middle"
          fill={color}
          fontSize={label.length > 5 ? 15 : label.length > 4 ? 20 : 25}
          fontWeight="800"
        >
          {label}
        </text>
      </svg>
    </div>
  );
};

export default FileTypeBackdrop;
