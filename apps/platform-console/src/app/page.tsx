'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { ChurchConnectApiClient } from '@church-connect/api-client';
import type { AuthenticatedPrincipal, SubscriptionPlanSummary, TenantSummary } from '@church-connect/types';
import { AlertBanner, Badge, Button, Card, EmptyState, Field, inputStyle, type NavItem, PortalShell, StatCard } from '@church-connect/ui';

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
};

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Platform Overview' },
  { id: 'tenants', label: 'Churches & Onboarding' },
  { id: 'plans', label: 'Subscription Plans' },
  { id: 'billing', label: 'Commercial Invoices' },
  { id: 'audit', label: 'Platform Audit Logs' },
  { id: 'health', label: 'System & Integrations' },
];

export default function PlatformConsolePage() {
  const [principal, setPrincipal] = useState<AuthenticatedPrincipal | null>(null);
  const [active, setActive] = useState('overview');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');

  const [overview, setOverview] = useState<Record<string, unknown> | null>(null);
  const [tenants, setTenants] = useState<TenantSummary[]>([]);
  const [plans, setPlans] = useState<SubscriptionPlanSummary[]>([]);
  const [invoices, setInvoices] = useState<Array<Record<string, unknown>>>([]);
  const [auditLogs, setAuditLogs] = useState<Array<Record<string, unknown>>>([]);
  const [exportPreview, setExportPreview] = useState<string | null>(null);
  const [newTenant, setNewTenant] = useState({ name: '', slug: '', currency: 'KES', planCode: 'starter', ownerEmail: '' });
  const [newInv, setNewInv] = useState({ tenantId: '', planCode: 'growth', amount: '4500.00', periodStart: '2026-12-01', periodEnd: '2026-12-31' });

  const api = useMemo(
    () =>
      new ChurchConnectApiClient({
        baseUrl: API_URL,
        getAccessToken: () => readSession('cc_access_token'),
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
        if (!restored.isPlatformOperator) {
          clearClientSession();
          return;
        }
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
    const [o, t, p, a, inv] = await Promise.all([
      client.getPlatformOverview(),
      client.listPlatformTenants(),
      client.listPlatformPlans(),
      client.listPlatformAuditLogs().catch(() => []),
      client.listPlatformInvoices().catch(() => []),
    ]);
    setOverview(o);
    setTenants(t);
    setPlans(p);
    setAuditLogs(a);
    setInvoices(inv);
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await api.login({ email, password, totpCode: totpCode.trim() || undefined });
      if (!res.principal.isPlatformOperator) {
        setError('This console requires a platform operator account.');
        return;
      }
      writeSession('cc_access_token', res.tokens.accessToken);
      writeSession('cc_refresh_token', res.tokens.refreshToken);
      setPrincipal(res.principal);
      setTotpCode('');
      await refresh(api);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleOnboard(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const created = await api.createPlatformTenant({
        name: newTenant.name,
        slug: newTenant.slug,
        currency: newTenant.currency,
        planCode: newTenant.planCode,
        ownerEmail: newTenant.ownerEmail || undefined,
      });
      const inviteToken = (created as unknown as { ownerInviteToken?: string }).ownerInviteToken;
      setNotice(
        inviteToken
          ? `Onboarded "${created.name}" (${created.slug}). Owner invite token (share securely, single use): ${inviteToken}`
          : `Onboarded independent tenant "${created.name}" (${created.slug}).`,
      );
      setNewTenant({ name: '', slug: '', currency: 'KES', planCode: 'starter', ownerEmail: '' });
      await refresh(api);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function toggleStatus(tenant: TenantSummary) {
    setError(null);
    const next = tenant.status === 'active' ? 'suspended' : 'active';
    try {
      await api.updateTenantStatus(tenant.id, next, `Operator toggled status to ${next}`);
      setNotice(`Updated "${tenant.name}" status to ${next}.`);
      await refresh(api);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function changePlan(tenant: TenantSummary, planCode: string) {
    setError(null);
    try {
      await api.updateTenantSubscription(tenant.id, planCode, 'active');
      setNotice(`Updated "${tenant.name}" subscription to ${planCode} (historical data preserved).`);
      await refresh(api);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (!principal) {
    return (
      <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
        <Card title="Platform Control Centre" subtitle="Commercial operator console — isolated from confidential church records" style={{ width: '100%', maxWidth: 440 }}>
          <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <Field label="Operator Email"><input style={inputStyle} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>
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
            {error && <AlertBanner tone="danger" title="Access Denied">{error}</AlertBanner>}
          </form>
        </Card>
      </main>
    );
  }

  const health = (overview?.systemHealth ?? {}) as Record<string, string>;

  return (
    <PortalShell
      brandName="CHURCH CONNECT"
      brandSubtitle="Platform Control Centre"
      activeId={active}
      navItems={NAV_ITEMS}
      onSelect={setActive}
      headerRight={
        <>
          <Badge tone="accent">Platform Operator</Badge>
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
      {notice && <div style={{ marginBottom: 14 }}><AlertBanner tone="success" title="Success">{notice}</AlertBanner></div>}

      {active === 'overview' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14 }}>
            <StatCard label="Total Churches" value={String(overview?.totalTenants ?? 0)} accent />
            <StatCard label="Active Tenants" value={String(overview?.activeTenants ?? 0)} />
            <StatCard label="Suspended" value={String(overview?.suspendedTenants ?? 0)} />
            <StatCard label="Active Plans" value={String(overview?.activePlans ?? 0)} />
          </div>
          <AlertBanner tone="info" title="Privacy Boundary Enforced">
            Platform operators manage tenant lifecycles, plans, entitlements, and service health only. Access to congregation member directories, giving histories, children&apos;s profiles, and pastoral notes is blocked at both API authorization and PostgreSQL RLS layers.
          </AlertBanner>
        </div>
      )}

      {active === 'tenants' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <Card title="Onboard New Church Tenant" subtitle="Provisions an isolated tenant boundary, branding, starter funds, accounts, CMS placeholders, and subscription">
            <form onSubmit={handleOnboard} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, alignItems: 'end' }}>
              <Field label="Church Name"><input style={inputStyle} required value={newTenant.name} onChange={(e) => setNewTenant({ ...newTenant, name: e.target.value })} /></Field>
              <Field label="Tenant Slug"><input style={inputStyle} required value={newTenant.slug} onChange={(e) => setNewTenant({ ...newTenant, slug: e.target.value.toLowerCase() })} /></Field>
              <Field label="Owner Invite Email"><input style={inputStyle} type="email" value={newTenant.ownerEmail} onChange={(e) => setNewTenant({ ...newTenant, ownerEmail: e.target.value })} /></Field>
              <Field label="Currency"><input style={inputStyle} maxLength={3} value={newTenant.currency} onChange={(e) => setNewTenant({ ...newTenant, currency: e.target.value.toUpperCase() })} /></Field>
              <Field label="Plan">
                <select style={inputStyle} value={newTenant.planCode} onChange={(e) => setNewTenant({ ...newTenant, planCode: e.target.value })}>
                  {plans.map((p) => <option key={p.id} value={p.code}>{p.name}</option>)}
                </select>
              </Field>
              <Button type="submit">Create Tenant</Button>
            </form>
          </Card>

          <Card title={`Registered Churches (${tenants.length})`}>
            {tenants.length === 0 ? (
              <EmptyState title="No tenants registered" description="Use the onboarding form above to provision a church environment." />
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--cc-border)' }}>
                    <th style={{ padding: 8 }}>Name</th>
                    <th style={{ padding: 8 }}>Slug</th>
                    <th style={{ padding: 8 }}>Subscription Plan</th>
                    <th style={{ padding: 8 }}>Status</th>
                    <th style={{ padding: 8 }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {tenants.map((t) => (
                    <tr key={t.id} style={{ borderBottom: '1px solid var(--cc-surface-muted)' }}>
                      <td style={{ padding: 8 }}>{t.name}</td>
                      <td style={{ padding: 8 }}>{t.slug}</td>
                      <td style={{ padding: 8 }}>
                        <select
                          style={{ ...inputStyle, width: 'auto', padding: '4px 8px' }}
                          value={t.planCode ?? 'starter'}
                          onChange={(e) => void changePlan(t, e.target.value)}
                        >
                          {plans.map((p) => <option key={p.id} value={p.code}>{p.name}</option>)}
                        </select>
                      </td>
                      <td style={{ padding: 8 }}><Badge tone={t.status === 'active' ? 'success' : 'warning'}>{t.status}</Badge></td>
                      <td style={{ padding: 8, display: 'flex', gap: 6 }}>
                        <Button size="sm" variant="outline" onClick={() => void toggleStatus(t)}>
                          {t.status === 'active' ? 'Suspend' : 'Reactivate'}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void api.exportTenantMetadata(t.id).then((d) => setExportPreview(JSON.stringify(d, null, 2))).catch((err) => setError((err as Error).message))}
                        >
                          Export Meta
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {exportPreview && (
              <pre style={{ marginTop: 12, padding: 12, background: 'var(--cc-surface-muted)', borderRadius: 8, overflowX: 'auto', fontSize: 12 }}>
                {exportPreview}
              </pre>
            )}
          </Card>
        </div>
      )}

      {active === 'billing' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <AlertBanner tone="info" title="Commercial SaaS Billing Only">
            Subscription invoices here track platform licensing fees only and are strictly separated from every church&apos;s internal tithes, offerings, and donations.
          </AlertBanner>
          <Card title="Issue Commercial Invoice">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setError(null);
                setNotice(null);
                void api
                  .createPlatformInvoice(newInv)
                  .then(() => {
                    setNotice('Commercial invoice issued.');
                    return refresh(api);
                  })
                  .catch((err) => setError((err as Error).message));
              }}
              style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, alignItems: 'end' }}
            >
              <Field label="Church">
                <select style={inputStyle} required value={newInv.tenantId} onChange={(e) => setNewInv({ ...newInv, tenantId: e.target.value })}>
                  <option value="">Select church</option>
                  {tenants.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </Field>
              <Field label="Plan">
                <select style={inputStyle} value={newInv.planCode} onChange={(e) => setNewInv({ ...newInv, planCode: e.target.value })}>
                  {plans.map((p) => <option key={p.id} value={p.code}>{p.name}</option>)}
                </select>
              </Field>
              <Field label="Amount (KES)"><input style={inputStyle} required value={newInv.amount} onChange={(e) => setNewInv({ ...newInv, amount: e.target.value })} /></Field>
              <Field label="Start"><input style={inputStyle} type="date" required value={newInv.periodStart} onChange={(e) => setNewInv({ ...newInv, periodStart: e.target.value })} /></Field>
              <Field label="End"><input style={inputStyle} type="date" required value={newInv.periodEnd} onChange={(e) => setNewInv({ ...newInv, periodEnd: e.target.value })} /></Field>
              <Button type="submit">Issue Invoice</Button>
            </form>
          </Card>
          <Card title={`Issued Invoices (${invoices.length})`}>
            {invoices.length === 0 ? (
              <EmptyState title="No invoices issued" description="Create a subscription invoice above." />
            ) : (
              invoices.map((inv) => (
                <div key={String(inv.id)} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderBottom: '1px solid var(--cc-surface-muted)' }}>
                  <span><strong>{String(inv.invoice_number)}</strong> · {String(inv.tenant_name)} · {String(inv.currency)} {String(inv.amount)}</span>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <Badge tone={inv.status === 'paid' ? 'success' : 'warning'}>{String(inv.status)}</Badge>
                    {inv.status !== 'paid' && (
                      <Button size="sm" variant="outline" onClick={() => void api.updatePlatformInvoiceStatus(String(inv.id), 'paid').then(() => refresh(api))}>
                        Mark Paid
                      </Button>
                    )}
                  </div>
                </div>
              ))
            )}
          </Card>
        </div>
      )}

      {active === 'plans' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
          {plans.map((plan) => (
            <Card key={plan.id} title={plan.name} subtitle={`${plan.monthlyPrice.currency} ${plan.monthlyPrice.amount}/mo`}>
              <p style={{ fontSize: 13, color: 'var(--cc-text-muted)' }}>{plan.description}</p>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {plan.features.map((f) => <Badge key={f} tone="info">{f}</Badge>)}
              </div>
            </Card>
          ))}
        </div>
      )}

      {active === 'audit' && (
        <Card title={`Platform Audit Metadata (${auditLogs.length})`} subtitle="Append-only technical lifecycle records">
          {auditLogs.length === 0 ? (
            <EmptyState title="No platform audit entries yet" description="Tenant onboarding, plan changes, and status events are recorded here." />
          ) : (
            auditLogs.map((log) => (
              <div key={String(log.id)} style={{ padding: '8px 0', borderBottom: '1px solid var(--cc-surface-muted)', fontSize: 13 }}>
                <strong>{String(log.action)}</strong> · {String(log.resource_type)} · {String(log.created_at)}
              </div>
            ))
          )}
        </Card>
      )}

      {active === 'health' && (
        <Card title="Runtime & Integration Health">
          <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 2 }}>
            <li>Database: <Badge tone={health.database === 'healthy' ? 'success' : 'danger'}>{health.database ?? 'unknown'}</Badge></li>
            <li>Queue (Valkey / BullMQ): <Badge tone="warning">{health.queue ?? 'disabled'}</Badge></li>
            <li>Payments (M-Pesa Daraja): <Badge tone="warning">{health.mpesa ?? 'disabled'}</Badge></li>
            <li>Object Storage (S3 / SeaweedFS): <Badge tone="info">{health.storage ?? 'pending_configuration'}</Badge></li>
          </ul>
        </Card>
      )}
    </PortalShell>
  );
}
