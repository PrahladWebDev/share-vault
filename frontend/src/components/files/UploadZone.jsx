import { useState } from 'react';
import { ClipboardPaste, FolderOpen } from 'lucide-react';

const CLOUD = 'M70 142a40 40 0 0 1-5-79.7A56 56 0 0 1 171 50a46 46 0 0 1 4 92z';
// Two wave lengths wide, so sliding it by one length loops without a jump
const WAVE = 'M0 8 Q30 0 60 8 T120 8 T180 8 T240 8 T300 8 T360 8 T420 8 T480 8 V170 H0 Z';

/** Small file cards that fly up into the cloud. */
const FlyingFile = ({ x, delay, children }) => (
  <g transform={`translate(${x} 0)`}>
    <g className="uz-file" style={{ '--delay': delay }}>
      <rect x="-15" y="-19" width="30" height="38" rx="6" className="fill-brand-200" />
      {children}
    </g>
  </g>
);

/**
 * mode: 'idle' | 'drag' | 'uploading' | 'scanning' | 'done'.
 * While uploading, the cloud fills up like water to `percent`.
 */
const UploadArt = ({ mode, percent }) => {
  const level = mode === 'uploading' ? percent : mode === 'scanning' || mode === 'done' ? 100 : 0;
  return (
    <svg viewBox="0 0 240 210" className={`uz-art is-${mode}`} aria-hidden="true">
      <defs>
        <clipPath id="uz-cloud"><path d={CLOUD} /></clipPath>
      </defs>
      <ellipse cx="120" cy="200" rx="58" ry="5" className="uz-shadow fill-black/40" />
      <circle cx="120" cy="96" r="62" className="uz-ring" />
      <circle cx="120" cy="96" r="62" className="uz-ring is-late" />

      <FlyingFile x={86} delay={0}>
        <circle cx="-5" cy="-7" r="3.5" className="fill-brand-600" />
        <path d="M-11 11l7-9 5 6 4-4 6 7z" className="fill-brand-600" />
      </FlyingFile>
      <FlyingFile x={120} delay={1}>
        <path d="M-8-9h16M-8-2h16M-8 5h10" className="stroke-brand-600" strokeWidth="3" strokeLinecap="round" />
      </FlyingFile>
      <FlyingFile x={154} delay={2}>
        <path d="M-6-9l14 9-14 9z" className="fill-brand-600" />
      </FlyingFile>

      <g className="uz-cloud">
        <path d={CLOUD} className="fill-vault-panel" />
        <path d={CLOUD} className="fill-brand-500/20" />
        <g clipPath="url(#uz-cloud)">
          <g className="uz-level" style={{ transform: `translateY(${148 - level * 1.55}px)` }}>
            <path d={WAVE} className="uz-wave is-back fill-brand-400/50" />
            <path d={WAVE} className="uz-wave fill-brand-600" />
          </g>
          <rect x="0" y="-16" width="240" height="16" className="uz-scan fill-white/60" />
        </g>
        <path d={CLOUD} fill="none" className="stroke-brand-400" strokeWidth="4" />

        {(mode === 'idle' || mode === 'drag') && (
          <path d="M120 122V76m-20 19l20-20 20 20" fill="none" className="uz-arrow stroke-brand-200" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
        )}
        {mode === 'uploading' && (
          <text x="120" y="111" textAnchor="middle" className="fill-white font-bold" fontSize="34">{percent}%</text>
        )}
        {mode === 'scanning' && (
          <path d="M120 66l24 9v17c0 16-10 25-24 31-14-6-24-15-24-31V75z" fill="none" className="stroke-white" strokeWidth="7" strokeLinejoin="round" />
        )}
        {mode === 'done' && (
          <path d="M94 98l18 18 35-38" pathLength="1" fill="none" className="uz-check stroke-white" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" />
        )}
      </g>
      {mode === 'done' && (
        <g className="uz-sparks fill-brand-300">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <circle key={i} cx="120" cy="96" r="4.5" style={{ '--angle': `${i * 45 + 20}deg` }} />)}
        </g>
      )}
    </svg>
  );
};

/** Drop, browse or paste. Also shows the progress of the whole batch. */
const UploadZone = ({ mode = 'idle', percent = 0, title, detail, hint, compact, disabled, inputRef, onFiles }) => {
  const [dragging, setDragging] = useState(false);
  const busy = mode === 'uploading' || mode === 'scanning';
  const closed = busy || disabled;
  const shown = dragging && !closed ? 'drag' : mode;

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); if (!closed) setDragging(true); }}
      // Moving over a child also fires dragleave; only react when really leaving
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false); }}
      onDrop={(e) => { e.preventDefault(); setDragging(false); if (!closed) onFiles(e.dataTransfer.files); }}
      onClick={() => !closed && inputRef.current?.click()}
      className={`uz surface is-${shown} ${compact ? 'is-compact' : ''} ${closed ? 'cursor-default' : 'cursor-pointer'} ${disabled && !busy ? 'opacity-50' : ''}`}
    >
      <svg className="uz-border" aria-hidden="true"><rect x="1.5" y="1.5" rx="26" pathLength="400" /></svg>
      <UploadArt mode={shown} percent={percent} />

      <div className="uz-text">
        <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight" aria-live="polite">
          {shown === 'drag' ? 'Drop to add' : title}
        </h2>
        <p className="text-sm text-gray-400 mt-1.5">{shown === 'drag' ? 'Let go and we take it from here' : detail}</p>

        {!busy && (
          <>
            <div className="uz-actions">
              <button type="button" disabled={disabled} onClick={(e) => { e.stopPropagation(); inputRef.current?.click(); }} className="btn-primary">
                <FolderOpen size={17} />
                {compact ? 'Add more files' : 'Choose files'}
              </button>
              <span className="hidden sm:inline-flex items-center gap-2 text-xs text-gray-400">
                <ClipboardPaste size={15} />
                Ctrl + V pastes a screenshot
              </span>
            </div>
            {!compact && hint && <p className="text-xs text-gray-500 mt-4">{hint}</p>}
          </>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        multiple
        className="hidden"
        disabled={closed}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }}
      />
    </div>
  );
};

export default UploadZone;
