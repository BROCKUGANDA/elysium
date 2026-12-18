'use client';

import { useEffect } from 'react';

// The root layout is replaced by this boundary, so the palette is inlined to
// mirror apps/web/src/app/globals.css instead of relying on its classes.
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('[app] root render failed', error);
  }, [error]);

  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: '100vh', background: '#0A0C0F', color: '#E9EDF1', fontFamily: 'ui-sans-serif, system-ui, sans-serif', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ textAlign: 'center', padding: '48px 24px', maxWidth: 520 }}>
          <style>{`
            @keyframes elysiumOrbit { to { transform: rotate(360deg); } }
            @keyframes elysiumBreathe { 0%, 100% { opacity: .65; transform: scale(.96); } 50% { opacity: 1; transform: scale(1.04); } }
            @keyframes elysiumSweep { from { transform: translateX(-120%); } to { transform: translateX(420%); } }
          `}</style>
          <div style={{ position: 'relative', width: 80, height: 80, margin: '0 auto', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <span style={{ position: 'absolute', inset: 0, borderRadius: '9999px', border: '1px solid rgba(229,110,101,0.4)' }} />
            <span style={{ position: 'absolute', inset: 4, borderRadius: '9999px', border: '1px dashed rgba(229,110,101,0.35)', animation: 'elysiumOrbit 9s linear infinite' }} />
            <span style={{ width: 56, height: 56, borderRadius: '9999px', border: '1px solid rgba(229,110,101,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#E56E65', fontSize: 24, animation: 'elysiumBreathe 2.8s ease-in-out infinite' }}>!</span>
          </div>
          <div style={{ margin: '20px auto 0', height: 1, width: 160, overflow: 'hidden', background: 'rgba(233,237,241,0.08)' }}>
            <div style={{ height: '100%', width: '33%', background: 'linear-gradient(90deg, transparent, #E56E65, transparent)', animation: 'elysiumSweep 1.4s ease-in-out infinite' }} />
          </div>
          <h1 style={{ marginTop: 24, fontSize: 22, letterSpacing: '0.08em' }}>ELYSIUM · ARENA FAULT</h1>
          <p style={{ marginTop: 8, color: '#8A94A3', fontSize: 14, lineHeight: 1.6 }}>The arena failed to load. Retry, and if it persists refresh the page.</p>
          <div style={{ marginTop: 24, display: 'flex', gap: 8, justifyContent: 'center' }}>
            <button type="button" onClick={reset} style={{ background: '#D7AD61', color: '#0A0C0F', border: 0, borderRadius: 8, padding: '10px 18px', fontWeight: 600, cursor: 'pointer' }}>Try again</button>
            <a href="/" style={{ border: '1px solid #2A2F37', color: '#E9EDF1', borderRadius: 8, padding: '10px 18px', textDecoration: 'none' }}>Back to the arena</a>
          </div>
        </div>
      </body>
    </html>
  );
}
