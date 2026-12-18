'use client';

import { useEffect } from 'react';
import { ErrorScreen } from '@/components/ErrorScreen';

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('[app] render failed', error);
  }, [error]);

  return <ErrorScreen error={error} onRetry={reset} />;
}
