'use client';

import { useEffect } from 'react';
import { ErrorScreen } from '@/components/ErrorScreen';

export default function ExchangeError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('[exchange] render failed', error);
  }, [error]);

  return <ErrorScreen error={error} onRetry={reset} />;
}
