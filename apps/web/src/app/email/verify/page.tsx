'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { userMessageFor } from '@/lib/errors';
import { useWallet } from '@/lib/wallet';
import { PageHeader, Panel } from '@/components/ui';
import { PageTransition } from '@/components/motion';

function VerifyEmailInner() {
  const params = useSearchParams();
  const { sessionUser } = useWallet();
  const token = params.get('token') ?? '';
  const [state, setState] = useState<'idle' | 'verifying' | 'verified' | 'failed'>('idle');
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!sessionUser || token.length === 0 || state !== 'idle') return;
    setState('verifying');
    api<{ verified: boolean; email: string }>('/api/v1/users/me/email/verify', { method: 'POST', body: JSON.stringify({ token }) })
      .then((result) => {
        setState('verified');
        setMessage(result.email);
      })
      .catch((e: unknown) => {
        setState('failed');
        setMessage(userMessageFor(e));
      });
  }, [sessionUser, token, state]);

  return (
    <PageTransition>
      <PageHeader eyebrow="Account" title="Verify email" sub="Confirm the address that receives settlement and reward notifications." />
      <Panel className="mx-auto max-w-xl p-6 text-center">
        {!sessionUser ? (
          <p className="text-sm text-muted">Connect and sign in with the wallet that owns this email before opening the verification link.</p>
        ) : state === 'verifying' ? (
          <p className="text-sm text-gold">Verifying…</p>
        ) : state === 'verified' ? (
          <p className="text-sm text-jade">Email verified{message ? `: ${message}` : ''}.</p>
        ) : state === 'failed' ? (
          <p className="text-sm text-vermilion">{message}</p>
        ) : (
          <p className="text-sm text-muted">Open this page from the verification email.</p>
        )}
        <Link href="/settings" className="btn btn-ghost mt-4">Back to settings</Link>
      </Panel>
    </PageTransition>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={<div className="py-24 text-center text-xs uppercase tracking-[0.28em] text-muted">Loading…</div>}>
      <VerifyEmailInner />
    </Suspense>
  );
}
