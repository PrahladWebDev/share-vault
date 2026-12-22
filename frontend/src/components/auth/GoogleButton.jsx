import { useEffect, useRef } from 'react';
import { useConfig } from '../../api/misc';

const SCRIPT = 'https://accounts.google.com/gsi/client';

export const loadScript = (src) =>
  new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing?.dataset.loaded) return resolve();
    const el = existing || document.createElement('script');
    el.addEventListener('load', () => {
      el.dataset.loaded = '1';
      resolve();
    });
    el.addEventListener('error', () => {
      el.remove();
      reject(new Error('Could not load a required script'));
    });
    if (!existing) {
      el.src = src;
      el.async = true;
      document.head.appendChild(el);
    }
    return undefined;
  });

/** Google's own sign-in button. Renders nothing unless the server has a client ID. */
const GoogleButton = ({ onCredential, divider = false }) => {
  const { googleClientId } = useConfig();
  const holder = useRef(null);
  const callback = useRef(onCredential);
  callback.current = onCredential;

  useEffect(() => {
    if (!googleClientId) return undefined;
    let cancelled = false;
    loadScript(SCRIPT)
      .then(() => {
        if (cancelled || !holder.current) return;
        window.google.accounts.id.initialize({
          client_id: googleClientId,
          callback: (r) => callback.current(r.credential),
        });
        window.google.accounts.id.renderButton(holder.current, { theme: 'filled_black', shape: 'pill', size: 'large' });
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [googleClientId]);

  if (!googleClientId) return null;
  return (
    <div>
      {divider && (
        <div className="flex items-center gap-3 my-5 text-xs text-gray-500">
          <span className="h-px flex-1 bg-vault-border" />
          or
          <span className="h-px flex-1 bg-vault-border" />
        </div>
      )}
      <div ref={holder} className="flex justify-center min-h-[44px]" />
    </div>
  );
};

export default GoogleButton;
