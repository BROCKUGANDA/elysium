'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api, apiErrorMessage } from '@/lib/api';
import { useWallet } from '@/lib/wallet';
import { Badge, EmptyState, ErrorBanner, PageHeader, Panel, SectionHeader } from '@/components/ui';
import { PageTransition } from '@/components/motion';

interface EmailSettings {
  email: string | null;
  verified: boolean;
  notificationsEnabled: boolean;
}

interface Overview {
  user: { handle: string; displayName: string; bio: string; region: string | null; ageConfirmedAt: string | null; selfExcludedUntil: string | null };
  profile: { showPositions: boolean; showTrades: boolean; showPnl: boolean } | null;
  walletCount: number;
}

export default function SettingsPage() {
  const { sessionUser, notify, refreshSession } = useWallet();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [region, setRegion] = useState('');
  const [showPositions, setShowPositions] = useState(false);
  const [showTrades, setShowTrades] = useState(false);
  const [showPnl, setShowPnl] = useState(false);
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [excludeUntil, setExcludeUntil] = useState('');
  const [haptics, setHaptics] = useState(true);
  const [email, setEmail] = useState('');
  const [emailState, setEmailState] = useState<EmailSettings | null>(null);
  const [emailNotice, setEmailNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!sessionUser) return;
    try {
      const data = await api<Overview>('/api/v1/users/me/overview');
      setOverview(data);
      setDisplayName(data.user.displayName);
      setBio(data.user.bio || '');
      setRegion(data.user.region || '');
      setShowPositions(Boolean(data.profile?.showPositions));
      setShowTrades(Boolean(data.profile?.showTrades));
      setShowPnl(Boolean(data.profile?.showPnl));
      setAgeConfirmed(Boolean(data.user.ageConfirmedAt));
      setExcludeUntil(data.user.selfExcludedUntil ? data.user.selfExcludedUntil.slice(0, 16) : '');
      setHaptics(window.localStorage.getItem('elysium_haptics') !== 'off');
      setError(null);
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
    }
  }, [sessionUser]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadEmail = useCallback(async () => {
    if (!sessionUser) return;
    try {
      const data = await api<EmailSettings>('/api/v1/users/me/email');
      setEmailState(data);
      setEmail(data.email ?? '');
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
    }
  }, [sessionUser]);

  useEffect(() => {
    void loadEmail();
  }, [loadEmail]);

  const saveEmail = async () => {
    setBusy('email');
    setEmailNotice(null);
    try {
      const result = await api<{ sent: boolean; verified: boolean; delivery: string }>('/api/v1/users/me/email', { method: 'POST', body: JSON.stringify({ email }) });
      setEmailNotice(result.verified ? 'Email already verified.' : result.sent ? 'Verification email sent. Check your inbox.' : `Saved. Email delivery is not configured yet (${result.delivery}).`);
      await loadEmail();
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const toggleEmailNotifications = async (next: boolean) => {
    setBusy('email-prefs');
    try {
      await api('/api/v1/users/me/email', { method: 'PATCH', body: JSON.stringify({ notificationsEnabled: next }) });
      setEmailState((current) => (current === null ? current : { ...current, notificationsEnabled: next }));
      notify(next ? 'Email notifications enabled' : 'Email notifications disabled', 'info');
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const saveProfile = async () => {
    setBusy('profile');
    try {
      await api('/api/v1/users/me/profile', { method: 'PATCH', body: JSON.stringify({ displayName, bio, region: region || undefined, showPositions, showTrades, showPnl }) });
      notify('Profile saved', 'success');
      await refreshSession();
    } catch (e: unknown) {
      notify(apiErrorMessage(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const confirmEligibility = async () => {
    if (!ageConfirmed) return;
    setBusy('eligibility');
    try {
      await api('/api/v1/users/me/eligibility', { method: 'POST', body: JSON.stringify({ ageConfirmed: true, country: region || 'US' }) });
      notify('Eligibility confirmed', 'success');
      await refreshSession();
      await load();
    } catch (e: unknown) {
      notify(apiErrorMessage(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const saveSelfExclusion = async () => {
    setBusy('exclusion');
    try {
      await api('/api/v1/users/me/self-exclusion', { method: 'POST', body: JSON.stringify({ until: excludeUntil ? new Date(excludeUntil).toISOString() : null }) });
      notify(excludeUntil ? 'Self-exclusion active — you cannot enter new competitions until it expires' : 'Self-exclusion cleared', 'success');
      await refreshSession();
      await load();
    } catch (e: unknown) {
      notify(apiErrorMessage(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const toggleHaptics = (next: boolean) => {
    setHaptics(next);
    window.localStorage.setItem('elysium_haptics', next ? 'on' : 'off');
  };

  if (!sessionUser) {
    return (
      <PageTransition>
        <PageHeader eyebrow="Settings" title="Arena preferences" sub="Profile, privacy, eligibility and responsible competition controls." />
        <EmptyState icon="reputation" title="Connect a wallet to manage settings" body="Profile controls, account privacy and self-exclusion require an authenticated session." />
      </PageTransition>
    );
  }

  return (
    <PageTransition>
      <PageHeader eyebrow="Settings" title="Arena preferences" sub="Profile, privacy, eligibility and responsible competition controls." actions={<Link href="/accounts" className="btn btn-ghost">Trading accounts</Link>} />
      {error ? <ErrorBanner message={error} onRetry={() => void load()} /> : null}
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel className="p-5">
          <SectionHeader eyebrow="Identity" title="Profile & privacy" />
          <label className="label" htmlFor="display-name">Display name</label>
          <input id="display-name" className="field" value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={60} />
          <label className="label mt-3" htmlFor="bio">Bio</label>
          <textarea id="bio" className="field min-h-[80px]" value={bio} onChange={(e) => setBio(e.target.value)} maxLength={280} />
          <label className="label mt-3" htmlFor="region">Region (ISO-2)</label>
          <input id="region" className="field w-28 font-mono uppercase" value={region} onChange={(e) => setRegion(e.target.value.toUpperCase().slice(0, 2))} />
          <div className="mt-4 space-y-2">
            <label className="flex items-center gap-2 text-sm text-silver"><input type="checkbox" checked={showPositions} onChange={(e) => setShowPositions(e.target.checked)} /> Show open positions on my public profile</label>
            <label className="flex items-center gap-2 text-sm text-silver"><input type="checkbox" checked={showTrades} onChange={(e) => setShowTrades(e.target.checked)} /> Show trade activity on my public profile</label>
            <label className="flex items-center gap-2 text-sm text-silver"><input type="checkbox" checked={showPnl} onChange={(e) => setShowPnl(e.target.checked)} /> Show PnL charts publicly</label>
            <p className="text-[11px] text-muted">Credentials, API keys and raw account identifiers are never public regardless of these settings.</p>
          </div>
          <button type="button" className="btn btn-gold mt-4" disabled={busy === 'profile'} onClick={() => void saveProfile()}>{busy === 'profile' ? 'Saving…' : 'Save profile'}</button>
        </Panel>

        <div className="space-y-5">
          <Panel className="p-5">
            <SectionHeader eyebrow="Responsible competition" title="Eligibility & self-exclusion" />
            <div className="rounded-lg border border-[var(--border)] bg-obsidian/40 p-3 text-xs text-muted">
              {overview?.user.ageConfirmedAt ? `Eligibility confirmed (${overview.user.ageConfirmedAt.slice(0, 10)})${overview.user.selfExcludedUntil ? ` · Self-excluded until ${overview.user.selfExcludedUntil.slice(0, 16)}` : ''}` : 'Confirm you are of legal age and not in a restricted jurisdiction before entering competitions.'}
            </div>
            <label className="mt-4 flex items-start gap-2 text-xs text-silver">
              <input type="checkbox" className="mt-0.5" checked={ageConfirmed} disabled={Boolean(overview?.user.ageConfirmedAt)} onChange={(e) => setAgeConfirmed(e.target.checked)} />
              I confirm I meet the minimum age requirement and am not located in a restricted jurisdiction. This hackathon environment is testnet-only; no real-money prizes are offered.
            </label>
            <button type="button" className="btn btn-gold btn-sm mt-3" disabled={busy === 'eligibility' || !ageConfirmed || Boolean(overview?.user.ageConfirmedAt)} onClick={() => void confirmEligibility()}>Confirm eligibility</button>
            <div className="hairline my-5" />
            <label className="label" htmlFor="self-exclude">Self-exclusion until (optional)</label>
            <div className="flex flex-wrap items-end gap-2">
              <input id="self-exclude" type="datetime-local" className="field max-w-[240px]" value={excludeUntil} onChange={(e) => setExcludeUntil(e.target.value)} />
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy === 'exclusion'} onClick={() => void saveSelfExclusion()}>{busy === 'exclusion' ? 'Saving…' : excludeUntil ? 'Apply exclusion' : 'Clear exclusion'}</button>
            </div>
            <p className="mt-2 text-[11px] text-muted">While self-excluded you cannot create or join paid-entry competitions. Existing matches still settle normally.</p>
          </Panel>
          <Panel className="p-5">
            <SectionHeader eyebrow="Notifications" title="Email delivery" sub="Settlement and reward events are emailed through Resend once your address is verified." />
            <div className="flex flex-wrap items-center gap-2">
              <input className="field flex-1" type="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email address" />
              <button type="button" className="btn btn-gold btn-sm" disabled={busy === 'email' || email.trim().length === 0} onClick={() => void saveEmail()}>{busy === 'email' ? 'Saving…' : 'Save & verify'}</button>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-muted">
              {emailState?.email ? <Badge tone={emailState.verified ? 'jade' : 'gold'}>{emailState.verified ? 'Verified' : 'Unverified'}</Badge> : null}
              <span>{emailNotice ?? (emailState?.email ?? 'No email linked yet.')}</span>
            </div>
            <label className="mt-4 flex items-center gap-2 text-sm text-silver">
              <input type="checkbox" checked={emailState?.notificationsEnabled ?? true} disabled={!emailState?.verified || busy === 'email-prefs'} onChange={(e) => void toggleEmailNotifications(e.target.checked)} />
              Email me about settlement and rewards
            </label>
            <p className="mt-2 text-[11px] text-muted">Delivery is skipped until RESEND_API_KEY is configured. The verification link expires in 24 hours.</p>
          </Panel>
          <Panel className="p-5">
            <SectionHeader eyebrow="Accessibility" title="Haptics" />
            <label className="flex items-center gap-2 text-sm text-silver"><input type="checkbox" checked={haptics} onChange={(e) => toggleHaptics(e.target.checked)} /> Enable optional haptic feedback on supported devices</label>
            <p className="mt-2 text-[11px] text-muted">Also respects your operating system reduced-motion and vibration settings. Progress cues stay visual and textual.</p>
          </Panel>
        </div>
      </div>
    </PageTransition>
  );
}
