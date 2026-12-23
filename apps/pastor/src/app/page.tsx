'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { ChurchConnectApiClient } from '@church-connect/api-client';
import type { AuthenticatedPrincipal, BranchSummary, PrayerRequestSummary, VisitorRecord } from '@church-connect/types';
import { AlertBanner, Badge, Button, Card, EmptyState, Field, inputStyle, type NavItem, PortalShell, SimpleBarChart, StatCard } from '@church-connect/ui';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

const readSession = (key: string): string | null => {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
};
const writeSession = (key: string, value: string | null): void => {
  try {
    if (typeof window === 'undefined') return;
    if (value) window.sessionStorage.setItem(key, value);
    else window.sessionStorage.removeItem(key);
  } catch {
    // ignore storage failures (private mode)
  }
};
const clearClientSession = (): void => {
  writeSession('cc_access_token', null);
  writeSession('cc_refresh_token', null);
  writeSession('cc_tenant_id', null);
};

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Leadership Overview' },
  { id: 'followups', label: 'Visitor Follow-ups' },
  { id: 'prayer', label: 'Prayer Assignments' },
  { id: 'branches', label: 'Branches' },
];

export default function PastorPortalPage() {
  const [principal, setPrincipal] = useState<AuthenticatedPrincipal | null>(null);
  const [active, setActive] = useState('overview');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [tenantSlug, setTenantSlug] = useState(process.env.NEXT_PUBLIC_DEFAULT_TENANT_SLUG ?? 'hkm-ministries');

  const [summary, setSummary] = useState<Record<string, unknown> | null>(null);
  const [attendanceTrend, setAttendanceTrend] = useState<Array<{ date: string; service_name: string; count: number }>>([]);
  const [visitors, setVisitors] = useState<VisitorRecord[]>([]);
  const [prayers, setPrayers] = useState<PrayerRequestSummary[]>([]);
  const [branches, setBranches] = useState<BranchSummary[]>([]);

  const api = useMemo(
    () =>
      new ChurchConnectApiClient({
        baseUrl: API_URL,
        getAccessToken: () => readSession('cc_access_token'),
        getTenantId: () => readSession('cc_tenant_id'),
        getRefreshToken: () => readSession('cc_refresh_token'),
        onTokensRefreshed: (tokens) => {
          writeSession('cc_access_token', tokens.accessToken);
          writeSession('cc_refresh_token', tokens.refreshToken);
        },
      }),
    [],
  );

  useEffect(() => {
    if (!readSession('cc_access_token')) return;
    let cancelled = false;
    (async () => {
      try {
        const restored = await api.me();
        if (cancelled) return;
        writeSession('cc_tenant_id', restored.activeTenantId);
        setPrincipal(restored);
        await refresh(api);
      } catch {
        clearClientSession();
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  async function refresh(client: ChurchConnectApiClient) {
    const [s, a, v, p, b] = await Promise.allSettled([
      client.getPastorDashboard(),
      client.getAttendanceSummary(),
      client.listVisitors(),
      client.listPrayerRequests(),
      client.listBranches(),
    ]);
    if (s.status === 'fulfilled') setSummary(s.value);
    if (a.status === 'fulfilled') setAttendanceTrend(a.value);
    if (v.status === 'fulfilled') setVisitors(v.value.items);
    if (p.status === 'fulfilled') setPrayers(p.value);
    if (b.status === 'fulfilled') setBranches(b.value);
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await api.login({
        email,
        password,
        tenantSlug: tenantSlug || undefined,
        totpCode: totpCode.trim() || undefined,
      });
      writeSession('cc_access_token', res.tokens.accessToken);
      writeSession('cc_refresh_token', res.tokens.refreshToken);
      writeSession('cc_tenant_id', res.principal.activeTenantId ?? '');
      setPrincipal(res.principal);
      setTotpCode('');
      await refresh(api);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function updatePrayer(id: string, status: string) {
    setError(null);
    setNotice(null);
    try {
      await api.updatePrayerStatus(id, status);
      setNotice(`Prayer status updated to ${status}.`);
      await refresh(api);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (!principal) {
    return (
      <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
        <Card title="Pastor & Leadership Portal" subtitle="Streamlined spiritual oversight and congregation care" style={{ width: '100%', maxWidth: 420 }}>
          <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <Field label="Church Slug"><input style={inputStyle} value={tenantSlug} onChange={(e) => setTenantSlug(e.target.value)} required /></Field>
            <Field label="Email"><input style={inputStyle} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>
            <Field label="Password"><input style={inputStyle} type="password" value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>
            <Field label="Authenticator code (only if MFA enabled)">
              <input
                style={inputStyle}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
              />
            </Field>
            <Button type="submit">Sign In</Button>
            {error && <AlertBanner tone="danger" title="Sign-in Failed">{error}</AlertBanner>}
          </form>
        </Card>
      </main>
    );
  }

  const brandName = principal.memberships.find((m) => m.tenantId === principal.activeTenantId)?.tenantName ?? 'Leadership';

  return (
    <PortalShell
      brandName={brandName}
      brandSubtitle="Pastor & Leadership Portal"
      activeId={active}
      navItems={NAV_ITEMS}
      onSelect={setActive}
      headerRight={
        <>
          <Badge tone="accent">{principal.activeRoleSlug ?? 'leader'}</Badge>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              const rt = readSession('cc_refresh_token');
              void api.logout(rt ?? undefined).catch(() => undefined);
              clearClientSession();
              setPrincipal(null);
            }}
          >
            Sign Out
          </Button>
        </>
      }
    >
      {error && <div style={{ marginBottom: 14 }}><AlertBanner tone="danger" title="Error">{error}</AlertBanner></div>}
      {notice && <div style={{ marginBottom: 14 }}><AlertBanner tone="success" title="Saved">{notice}</AlertBanner></div>}

      {active === 'overview' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 14 }}>
            <StatCard label="Active Members" value={String(summary?.activeMembers ?? 0)} accent />
            <StatCard label="Visitor Follow-ups" value={String(summary?.openVisitorFollowups ?? 0)} />
            <StatCard label="Active Prayers" value={String(summary?.activePrayerRequests ?? 0)} />
            <StatCard label="Branches" value={String(summary?.activeBranches ?? 0)} />
            <StatCard
              label="Aggregated Giving"
              value={summary?.aggregatedGiving === null ? 'Restricted' : String(summary?.aggregatedGiving ?? '0.00')}
              hint="Individual donor identities require explicit grant"
            />
          </div>
          <Card title="Recent Service Attendance">
            {attendanceTrend.length === 0 ? (
              <EmptyState title="No attendance sessions recorded" description="Attendance trends appear automatically once services are logged." />
            ) : (
              <SimpleBarChart data={attendanceTrend.map((r) => ({ label: r.date.slice(5), value: r.count }))} />
            )}
          </Card>
          <AlertBanner tone="info" title="Explicit Confidentiality Controls">
            Senior leadership views aggregated summaries by default. Individual giving histories and private counselling notes remain protected behind separate explicit permission grants.
          </AlertBanner>
        </div>
      )}

      {active === 'followups' && (
        <Card title="Newcomer Follow-ups">
          {visitors.length === 0 ? <EmptyState title="No open follow-ups" description="New visitor registrations requiring pastoral welcome appear here." /> : visitors.map((v) => (
            <div key={v.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--cc-surface-muted)' }}>
              <span><strong>{v.firstName} {v.lastName}</strong> {v.phone ? `· ${v.phone}` : ''}</span>
              <Badge tone="info">{v.followupStatus}</Badge>
            </div>
          ))}
        </Card>
      )}

      {active === 'prayer' && (
        <Card title="Prayer Requests">
          {prayers.length === 0 ? <EmptyState title="No assigned prayers" description="Scope-filtered prayer requests appear here." /> : prayers.map((p) => (
            <div key={p.id} style={{ padding: '12px 0', borderBottom: '1px solid var(--cc-border)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <div>
                  <strong>{p.title}</strong> <Badge tone="info">{p.visibility}</Badge> <Badge>{p.status}</Badge>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <Button size="sm" variant="outline" onClick={() => void updatePrayer(p.id, 'praying')}>Mark Praying</Button>
                  <Button size="sm" variant="accent" onClick={() => void updatePrayer(p.id, 'answered')}>Answered</Button>
                </div>
              </div>
              <p style={{ margin: '6px 0 0', fontSize: 13 }}>{p.body}</p>
            </div>
          ))}
        </Card>
      )}

      {active === 'branches' && (
        <Card title="Configured Branches">
          {branches.length === 0 ? <EmptyState title="No branches configured" description="Configure branches in the administration portal." /> : branches.map((b) => <div key={b.id} style={{ padding: '6px 0' }}><strong>{b.name}</strong> ({b.code}){b.city ? ` — ${b.city}` : ''}</div>)}
        </Card>
      )}
    </PortalShell>
  );
}
