'use client';

import { useEffect, useState } from 'react';
import { subscribeToApiActivity } from '@/lib/api';

/** Thin gold progress bar shown while any API request is in flight, on every page. */
export function ApiActivityBar() {
  const [pending, setPending] = useState(0);
  const [visible, setVisible] = useState(false);

  useEffect(() => subscribeToApiActivity(setPending), []);

  useEffect(() => {
    if (pending > 0) {
      const timer = window.setTimeout(() => setVisible(true), 120);
      return () => window.clearTimeout(timer);
    }
    setVisible(false);
    return undefined;
  }, [pending]);

  return (
    <div
      className={`fixed inset-x-0 top-0 z-[70] h-0.5 overflow-hidden transition-opacity duration-300 ${visible ? 'opacity-100' : 'opacity-0'}`}
      role="progressbar"
      aria-label="Loading content"
      aria-hidden={!visible}
    >
      <div className="sweep h-full w-1/3 bg-gradient-to-r from-transparent via-gold to-transparent" />
    </div>
  );
}
