'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { ChurchConnectApiClient } from '@church-connect/api-client';
import type {
  AccountSummary,
  AuthenticatedPrincipal,
  BranchSummary,
  EventSummary,
  FundSummary,
  GroupSummary,
  JournalEntrySummary,
  MemberRecord,
  MinistrySummary,
  ServiceSchedule,
  VisitorRecord,
} from '@church-connect/types';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  inputStyle,
  type NavItem,
  PortalShell,
  SimpleBarChart,
  StatCard,
} from '@church-connect/ui';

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
  { id: 'overview', label: 'Dashboard' },
  { id: 'members', label: 'People & Members' },
  { id: 'visitors', label: 'Visitors & Follow-up' },
  { id: 'attendance', label: 'Attendance' },
  { id: 'ministries', label: 'Ministries & Groups' },
  { id: 'events', label: 'Events & Tickets' },
  { id: 'volunteers', label: 'Volunteers & Shifts' },
  { id: 'finance', label: 'Giving & Ledger' },
  { id: 'content', label: 'Sermons & Comms' },
  { id: 'discipleship', label: 'Discipleship & Worship' },
  { id: 'privacy', label: 'Privacy & DSRs' },
  { id: 'settings', label: 'Settings & Branding' },
];

export default function AdminPortalPage() {
  const [principal, setPrincipal] = useState<AuthenticatedPrincipal | null>(null);
  const [active, setActive] = useState('overview');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [tenantSlug, setTenantSlug] = useState(process.env.NEXT_PUBLIC_DEFAULT_TENANT_SLUG ?? 'hkm-ministries');

  const [dashboard, setDashboard] = useState<Record<string, unknown> | null>(null);
  const [members, setMembers] = useState<MemberRecord[]>([]);
  const [visitors, setVisitors] = useState<VisitorRecord[]>([]);
  const [services, setServices] = useState<ServiceSchedule[]>([]);
  const [sessions, setSessions] = useState<Array<Record<string, unknown>>>([]);
  const [attendanceSummary, setAttendanceSummary] = useState<Array<{ date: string; service_name: string; count: number }>>([]);
  const [ministries, setMinistries] = useState<MinistrySummary[]>([]);
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [volunteers, setVolunteers] = useState<Array<Record<string, unknown>>>([]);
  const [shifts, setShifts] = useState<Array<Record<string, unknown>>>([]);
  const [funds, setFunds] = useState<FundSummary[]>([]);
  const [accounts, setAccounts] = useState<AccountSummary[]>([]);
  const [journals, setJournals] = useState<JournalEntrySummary[]>([]);
  const [expenses, setExpenses] = useState<Array<Record<string, unknown>>>([]);
  const [announcements, setAnnouncements] = useState<Array<Record<string, unknown>>>([]);
  const [sermons, setSermons] = useState<Array<Record<string, unknown>>>([]);
  const [readingPlans, setReadingPlans] = useState<Array<Record<string, unknown>>>([]);
  const [courses, setCourses] = useState<Array<Record<string, unknown>>>([]);
  const [worshipPlans, setWorshipPlans] = useState<Array<Record<string, unknown>>>([]);
  const [automationRules, setAutomationRules] = useState<Array<Record<string, unknown>>>([]);
  const [billingInvoices, setBillingInvoices] = useState<Array<Record<string, unknown>>>([]);
  const [dsrs, setDsrs] = useState<Array<Record<string, unknown>>>([]);
  const [branches, setBranches] = useState<BranchSummary[]>([]);

  // Form states
  const [newPlan, setNewPlan] = useState({ title: '', durationDays: 30 });
  const [newCourse, setNewCourse] = useState({ title: '' });
  const [newWorship, setNewWorship] = useState({ title: '', serviceDate: new Date().toISOString().slice(0, 10) });
  const [newRule, setNewRule] = useState({ name: '', triggerEvent: 'visitor.created' });
  const [newMember, setNewMember] = useState({ firstName: '', lastName: '', email: '', phone: '' });
  const [bulkText, setBulkText] = useState('');
  const [exportPreview, setExportPreview] = useState<string | null>(null);
  const [followupTarget, setFollowupTarget] = useState('');
  const [followupNotes, setFollowupNotes] = useState('');
  const [newService, setNewService] = useState({ name: '', dayOfWeek: 0, startTime: '09:00' });
  const [newSession, setNewSession] = useState({ serviceId: '', sessionDate: new Date().toISOString().slice(0, 10) });
  const [checkinForm, setCheckinForm] = useState({ sessionId: '', memberId: '' });
  const [newMinistry, setNewMinistry] = useState({ name: '', category: 'general', description: '' });
  const [newGroup, setNewGroup] = useState({ name: '', location: '', meetingDay: 'Wednesday', meetingTime: '18:00' });
  const [newEvent, setNewEvent] = useState({ title: '', location: '', startsAt: '', endsAt: '', capacity: '' });
  const [newVol, setNewVol] = useState({ memberId: '', skills: 'ushering' });
  const [newShift, setNewShift] = useState({ title: '', startsAt: '', endsAt: '' });
  const [assignForm, setAssignForm] = useState({ shiftId: '', volunteerId: '' });
  const [newJe, setNewJe] = useState({ reference: '', description: '', debitAccountId: '', creditAccountId: '', amount: '' });
  const [newExpense, setNewExpense] = useState({ description: '', amount: '' });
  const [newAnn, setNewAnn] = useState({ title: '', content: '' });
  const [newSermon, setNewSermon] = useState({ title: '', speakerName: '', scriptureReference: '', summary: '' });
  const [newBranch, setNewBranch] = useState({ name: '', code: '', city: '' });
  const [brandingForm, setBrandingForm] = useState({ displayName: '', tagline: '', primaryColor: '#0B1F3A', accentColor: '#C69C4A' });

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
        await loadAll(api);
      } catch {
        clearClientSession();
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  async function loadAll(client: ChurchConnectApiClient) {
    const [d, m, v, sv, ss, as, min, g, ev, b, ann, ser, f, acc, j, exp, vol, sh, dr] = await Promise.allSettled([
      client.getAdminDashboard(),
      client.listMembers(),
      client.listVisitors(),
      client.listServices(),
      client.listAttendanceSessions(),
      client.getAttendanceSummary(),
      client.listMinistries(),
      client.listGroups(),
      client.listEvents(),
      client.listBranches(),
      client.listAnnouncements(),
      client.listSermons(),
      client.listFunds(),
      client.listAccounts(),
      client.listJournalEntries(),
      client.listExpenses(),
      client.listVolunteers(),
      client.listShifts(),
      client.listDsr(),
    ]);
    if (d.status === 'fulfilled') setDashboard(d.value);
    if (m.status === 'fulfilled') setMembers(m.value.items);
    if (v.status === 'fulfilled') setVisitors(v.value.items);
    if (sv.status === 'fulfilled') setServices(sv.value);
    if (ss.status === 'fulfilled') setSessions(ss.value);
    if (as.status === 'fulfilled') setAttendanceSummary(as.value);
    if (min.status === 'fulfilled') setMinistries(min.value);
    if (g.status === 'fulfilled') setGroups(g.value);
    if (ev.status === 'fulfilled') setEvents(ev.value);
    if (b.status === 'fulfilled') setBranches(b.value);
    if (ann.status === 'fulfilled') setAnnouncements(ann.value);
    if (ser.status === 'fulfilled') setSermons(ser.value);
    if (f.status === 'fulfilled') setFunds(f.value);
    if (acc.status === 'fulfilled') setAccounts(acc.value);
    if (j.status === 'fulfilled') setJournals(j.value);
    if (exp.status === 'fulfilled') setExpenses(exp.value);
    if (vol.status === 'fulfilled') setVolunteers(vol.value);
    if (sh.status === 'fulfilled') setShifts(sh.value);
    if (dr.status === 'fulfilled') setDsrs(dr.value);
    const [rp, co, wp, ar, bi] = await Promise.allSettled([
      client.listReadingPlans(),
      client.listCourses(),
      client.listWorshipPlans(),
      client.listAutomationRules(),
      client.listTenantPlatformInvoices(),
    ]);
    if (rp.status === 'fulfilled') setReadingPlans(rp.value);
    if (co.status === 'fulfilled') setCourses(co.value);
    if (wp.status === 'fulfilled') setWorshipPlans(wp.value);
    if (ar.status === 'fulfilled') setAutomationRules(ar.value);
    if (bi.status === 'fulfilled') setBillingInvoices(bi.value);
  }

  async function runAction(label: string, fn: () => Promise<void>) {
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(label);
      await loadAll(api);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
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
      await loadAll(api);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleBulkImport(e: React.FormEvent) {
    e.preventDefault();
    await runAction('Bulk member import completed.', async () => {
      const lines = bulkText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      const rows = lines.map((line) => {
        const [firstName = '', lastName = '', emailVal = '', phoneVal = ''] = line.split(',').map((s) => s.trim());
        return {
          firstName,
          lastName,
          email: emailVal || null,
          phone: phoneVal || null,
        };
      });
      const res = await api.importMembers(rows);
      setBulkText('');
      setNotice(`Imported ${res.imported}, skipped ${res.skippedDuplicates} duplicate(s).`);
    });
  }

  if (!principal) {
    return (
      <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, background: 'var(--cc-canvas)' }}>
        <Card title="CHURCH CONNECT — Admin Portal" subtitle="Sign in with an authorized church staff account" style={{ width: '100%', maxWidth: 420 }}>
          <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <Field label="Church Slug">
              <input style={inputStyle} value={tenantSlug} onChange={(e) => setTenantSlug(e.target.value)} required />
            </Field>
            <Field label="Email">
              <input style={inputStyle} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </Field>
            <Field label="Password">
              <input style={inputStyle} type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </Field>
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
            {error && <AlertBanner tone="danger" title="Authentication Failed">{error}</AlertBanner>}
          </form>
        </Card>
      </main>
    );
  }

  const brandName = principal.memberships.find((m) => m.tenantId === principal.activeTenantId)?.tenantName ?? 'Church Admin';

  return (
    <PortalShell
      brandName={brandName}
      brandSubtitle="Church Administration Portal"
      activeId={active}
      navItems={NAV_ITEMS}
      onSelect={(id) => {
        setActive(id);
        setError(null);
        setNotice(null);
      }}
      headerRight={
        <>
          <Badge tone="accent">{principal.activeRoleSlug ?? 'staff'}</Badge>
          <span style={{ fontSize: 13 }}>{principal.email}</span>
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
      {error && <div style={{ marginBottom: 14 }}><AlertBanner tone="danger" title="Action Error">{error}</AlertBanner></div>}
      {notice && <div style={{ marginBottom: 14 }}><AlertBanner tone="success" title="Updated">{notice}</AlertBanner></div>}

      {active === 'overview' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 14 }}>
            <StatCard label="Members" value={String(dashboard?.membersCount ?? 0)} accent />
            <StatCard label="Pending Visitors" value={String(dashboard?.pendingVisitorsCount ?? 0)} />
            <StatCard label="Total Check-Ins" value={String(dashboard?.totalCheckins ?? 0)} />
            <StatCard label="Ministries" value={String(dashboard?.ministriesCount ?? 0)} />
            <StatCard label="Upcoming Events" value={String(dashboard?.upcomingEventsCount ?? 0)} />
            <StatCard
              label="Confirmed Giving"
              value={dashboard?.givingSummaryTotal === null ? 'Restricted' : String(dashboard?.givingSummaryTotal ?? '0.00')}
              hint={dashboard?.givingSummaryTotal === null ? 'Requires finance:summary:read' : 'Aggregated only'}
            />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
            <Card title="Operational Breakdown" subtitle="Live PostgreSQL counts for the active tenant">
              <SimpleBarChart
                data={[
                  { label: 'Members', value: Number(dashboard?.membersCount ?? 0) },
                  { label: 'Visitors', value: Number(dashboard?.pendingVisitorsCount ?? 0) },
                  { label: 'Ministries', value: Number(dashboard?.ministriesCount ?? 0) },
                  { label: 'Groups', value: Number(dashboard?.groupsCount ?? 0) },
                  { label: 'Events', value: Number(dashboard?.upcomingEventsCount ?? 0) },
                  { label: 'Prayer', value: Number(dashboard?.openPrayerCount ?? 0) },
                ]}
              />
            </Card>
            <Card title="Attendance Trend" subtitle="Check-ins per recorded service session">
              {attendanceSummary.length === 0 ? (
                <EmptyState title="No sessions recorded yet" description="Create a service and session under Attendance to track trends." />
              ) : (
                <SimpleBarChart data={attendanceSummary.map((r) => ({ label: r.date.slice(5), value: r.count }))} />
              )}
            </Card>
          </div>
        </div>
      )}

      {active === 'members' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <Card title="Add Member">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAction('Member saved.', async () => {
                  await api.createMember({
                    firstName: newMember.firstName,
                    lastName: newMember.lastName,
                    email: newMember.email || null,
                    phone: newMember.phone || null,
                  });
                  setNewMember({ firstName: '', lastName: '', email: '', phone: '' });
                });
              }}
              style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, alignItems: 'end' }}
            >
              <Field label="First Name"><input style={inputStyle} required value={newMember.firstName} onChange={(e) => setNewMember({ ...newMember, firstName: e.target.value })} /></Field>
              <Field label="Last Name"><input style={inputStyle} required value={newMember.lastName} onChange={(e) => setNewMember({ ...newMember, lastName: e.target.value })} /></Field>
              <Field label="Email"><input style={inputStyle} type="email" value={newMember.email} onChange={(e) => setNewMember({ ...newMember, email: e.target.value })} /></Field>
              <Field label="Phone"><input style={inputStyle} value={newMember.phone} onChange={(e) => setNewMember({ ...newMember, phone: e.target.value })} /></Field>
              <Button type="submit">Save Member</Button>
            </form>
          </Card>

          <Card title="Bulk CSV Import (Deduplicates by Email/Phone)" subtitle="One row per line: firstName,lastName,email,phone">
            <form onSubmit={handleBulkImport} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <textarea style={{ ...inputStyle, minHeight: 74 }} placeholder="Jane,Doe,jane@example.org,0712345678" value={bulkText} onChange={(e) => setBulkText(e.target.value)} />
              <div><Button type="submit" variant="outline" disabled={!bulkText.trim()}>Import Rows</Button></div>
            </form>
          </Card>

          <Card title={`Directory (${members.length})`}>
            {members.length === 0 ? (
              <EmptyState title="No members recorded" description="Add members above or import authorized church records." />
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--cc-border)' }}>
                    <th style={{ padding: 8 }}>Number</th>
                    <th style={{ padding: 8 }}>Name</th>
                    <th style={{ padding: 8 }}>Status</th>
                    <th style={{ padding: 8 }}>Phone</th>
                    <th style={{ padding: 8 }}>Export</th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((m) => (
                    <tr key={m.id} style={{ borderBottom: '1px solid var(--cc-surface-muted)' }}>
                      <td style={{ padding: 8 }}>{m.membershipNumber}</td>
                      <td style={{ padding: 8 }}>{m.firstName} {m.lastName}</td>
                      <td style={{ padding: 8 }}><Badge tone="success">{m.membershipStatus}</Badge></td>
                      <td style={{ padding: 8 }}>{m.phone ?? '—'}</td>
                      <td style={{ padding: 8 }}>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void api.exportMemberData(m.id).then((d) => setExportPreview(JSON.stringify(d, null, 2))).catch((err) => setError((err as Error).message))}
                        >
                          Export JSON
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

      {active === 'visitors' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <Card title="Record Follow-up Activity">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAction('Follow-up recorded.', async () => {
                  await api.addVisitorFollowup(followupTarget, { activityType: 'call', notes: followupNotes, followupStatus: 'contacted' });
                  setFollowupNotes('');
                });
              }}
              style={{ display: 'grid', gridTemplateColumns: '1fr 2fr auto', gap: 10, alignItems: 'end' }}
            >
              <Field label="Visitor">
                <select style={inputStyle} required value={followupTarget} onChange={(e) => setFollowupTarget(e.target.value)}>
                  <option value="">Select visitor</option>
                  {visitors.map((v) => <option key={v.id} value={v.id}>{v.firstName} {v.lastName}</option>)}
                </select>
              </Field>
              <Field label="Notes"><input style={inputStyle} required value={followupNotes} onChange={(e) => setFollowupNotes(e.target.value)} /></Field>
              <Button type="submit">Log Follow-up</Button>
            </form>
          </Card>
          <Card title={`Visitors (${visitors.length})`}>
            {visitors.length === 0 ? (
              <EmptyState title="No visitors logged yet" description="Registrations submitted on the public website appear here automatically." />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {visitors.map((v) => (
                  <div key={v.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--cc-surface-muted)' }}>
                    <span><strong>{v.firstName} {v.lastName}</strong> {v.phone ? `· ${v.phone}` : ''}</span>
                    <Badge tone="info">{v.followupStatus}</Badge>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {active === 'attendance' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
            <Card title="Create Service Schedule">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runAction('Service created.', async () => {
                    await api.createService({ name: newService.name, dayOfWeek: Number(newService.dayOfWeek), startTime: newService.startTime });
                    setNewService({ name: '', dayOfWeek: 0, startTime: '09:00' });
                  });
                }}
                style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
              >
                <Field label="Service Name"><input style={inputStyle} required value={newService.name} onChange={(e) => setNewService({ ...newService, name: e.target.value })} /></Field>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <Field label="Day (0=Sun..6=Sat)"><input style={inputStyle} type="number" min={0} max={6} value={newService.dayOfWeek} onChange={(e) => setNewService({ ...newService, dayOfWeek: Number(e.target.value) })} /></Field>
                  <Field label="Start Time"><input style={inputStyle} type="time" value={newService.startTime} onChange={(e) => setNewService({ ...newService, startTime: e.target.value })} /></Field>
                </div>
                <Button type="submit">Add Service</Button>
              </form>
            </Card>
            <Card title="Open Attendance Session">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runAction('Session opened.', async () => {
                    await api.createAttendanceSession(newSession);
                  });
                }}
                style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
              >
                <Field label="Service">
                  <select style={inputStyle} required value={newSession.serviceId} onChange={(e) => setNewSession({ ...newSession, serviceId: e.target.value })}>
                    <option value="">Select service</option>
                    {services.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.startTime})</option>)}
                  </select>
                </Field>
                <Field label="Date"><input style={inputStyle} type="date" required value={newSession.sessionDate} onChange={(e) => setNewSession({ ...newSession, sessionDate: e.target.value })} /></Field>
                <Button type="submit">Open Session</Button>
              </form>
            </Card>
          </div>
          <Card title="Check-In Member (Duplicate-Safe)">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAction('Member checked in.', async () => {
                  await api.checkinMember(checkinForm.sessionId, { memberId: checkinForm.memberId, method: 'manual' });
                });
              }}
              style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 10, alignItems: 'end' }}
            >
              <Field label="Session">
                <select style={inputStyle} required value={checkinForm.sessionId} onChange={(e) => setCheckinForm({ ...checkinForm, sessionId: e.target.value })}>
                  <option value="">Select session</option>
                  {sessions.map((s) => <option key={String(s.id)} value={String(s.id)}>{String(s.service_name)} — {String(s.session_date).slice(0, 10)} ({String(s.checkin_count)})</option>)}
                </select>
              </Field>
              <Field label="Member">
                <select style={inputStyle} required value={checkinForm.memberId} onChange={(e) => setCheckinForm({ ...checkinForm, memberId: e.target.value })}>
                  <option value="">Select member</option>
                  {members.map((m) => <option key={m.id} value={m.id}>{m.firstName} {m.lastName}</option>)}
                </select>
              </Field>
              <Button type="submit">Check In</Button>
            </form>
          </Card>
        </div>
      )}

      {active === 'ministries' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
          <Card title={`Ministries (${ministries.length})`}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAction('Ministry created.', async () => {
                  await api.createMinistry(newMinistry);
                  setNewMinistry({ name: '', category: 'general', description: '' });
                });
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14 }}
            >
              <input style={inputStyle} placeholder="Ministry name" required value={newMinistry.name} onChange={(e) => setNewMinistry({ ...newMinistry, name: e.target.value })} />
              <input style={inputStyle} placeholder="Category" value={newMinistry.category} onChange={(e) => setNewMinistry({ ...newMinistry, category: e.target.value })} />
              <Button type="submit" size="sm">Add Ministry</Button>
            </form>
            {ministries.map((m) => <div key={m.id} style={{ padding: '6px 0', borderBottom: '1px solid var(--cc-surface-muted)' }}>{m.name} <Badge>{m.category}</Badge></div>)}
          </Card>
          <Card title={`Small Groups (${groups.length})`}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAction('Small group created.', async () => {
                  await api.createGroup(newGroup);
                  setNewGroup({ name: '', location: '', meetingDay: 'Wednesday', meetingTime: '18:00' });
                });
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14 }}
            >
              <input style={inputStyle} placeholder="Group name" required value={newGroup.name} onChange={(e) => setNewGroup({ ...newGroup, name: e.target.value })} />
              <input style={inputStyle} placeholder="Location" value={newGroup.location} onChange={(e) => setNewGroup({ ...newGroup, location: e.target.value })} />
              <Button type="submit" size="sm">Add Group</Button>
            </form>
            {groups.map((g) => <div key={g.id} style={{ padding: '6px 0', borderBottom: '1px solid var(--cc-surface-muted)' }}>{g.name}</div>)}
          </Card>
        </div>
      )}

      {active === 'events' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <Card title="Create Event">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAction('Event published.', async () => {
                  await api.createEvent({
                    title: newEvent.title,
                    location: newEvent.location || undefined,
                    startsAt: new Date(newEvent.startsAt).toISOString(),
                    endsAt: new Date(newEvent.endsAt).toISOString(),
                    capacity: newEvent.capacity ? Number(newEvent.capacity) : null,
                  });
                  setNewEvent({ title: '', location: '', startsAt: '', endsAt: '', capacity: '' });
                });
              }}
              style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, alignItems: 'end' }}
            >
              <Field label="Title"><input style={inputStyle} required value={newEvent.title} onChange={(e) => setNewEvent({ ...newEvent, title: e.target.value })} /></Field>
              <Field label="Location"><input style={inputStyle} value={newEvent.location} onChange={(e) => setNewEvent({ ...newEvent, location: e.target.value })} /></Field>
              <Field label="Starts"><input style={inputStyle} type="datetime-local" required value={newEvent.startsAt} onChange={(e) => setNewEvent({ ...newEvent, startsAt: e.target.value })} /></Field>
              <Field label="Ends"><input style={inputStyle} type="datetime-local" required value={newEvent.endsAt} onChange={(e) => setNewEvent({ ...newEvent, endsAt: e.target.value })} /></Field>
              <Field label="Capacity"><input style={inputStyle} type="number" min={1} value={newEvent.capacity} onChange={(e) => setNewEvent({ ...newEvent, capacity: e.target.value })} /></Field>
              <Button type="submit">Publish Event</Button>
            </form>
          </Card>
          <Card title={`Events (${events.length})`}>
            {events.length === 0 ? <EmptyState title="No events scheduled" description="Create events above to publish them to the website and member app." /> : events.map((ev) => (
              <div key={ev.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--cc-surface-muted)' }}>
                <span><strong>{ev.title}</strong> · {ev.location ?? 'TBA'}</span>
                <Badge tone="info">{ev.status}</Badge>
              </div>
            ))}
          </Card>
        </div>
      )}

      {active === 'volunteers' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
            <Card title="Register Volunteer">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runAction('Volunteer registered.', async () => {
                    await api.createVolunteer({ memberId: newVol.memberId, skills: newVol.skills.split(',').map((s) => s.trim()).filter(Boolean) });
                  });
                }}
                style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
              >
                <select style={inputStyle} required value={newVol.memberId} onChange={(e) => setNewVol({ ...newVol, memberId: e.target.value })}>
                  <option value="">Select member</option>
                  {members.map((m) => <option key={m.id} value={m.id}>{m.firstName} {m.lastName}</option>)}
                </select>
                <input style={inputStyle} placeholder="Skills (comma-separated)" value={newVol.skills} onChange={(e) => setNewVol({ ...newVol, skills: e.target.value })} />
                <Button type="submit">Add Volunteer</Button>
              </form>
            </Card>
            <Card title="Create Shift">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runAction('Shift created.', async () => {
                    await api.createShift({
                      title: newShift.title,
                      startsAt: new Date(newShift.startsAt).toISOString(),
                      endsAt: new Date(newShift.endsAt).toISOString(),
                    });
                    setNewShift({ title: '', startsAt: '', endsAt: '' });
                  });
                }}
                style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
              >
                <input style={inputStyle} placeholder="Shift title" required value={newShift.title} onChange={(e) => setNewShift({ ...newShift, title: e.target.value })} />
                <input style={inputStyle} type="datetime-local" required value={newShift.startsAt} onChange={(e) => setNewShift({ ...newShift, startsAt: e.target.value })} />
                <input style={inputStyle} type="datetime-local" required value={newShift.endsAt} onChange={(e) => setNewShift({ ...newShift, endsAt: e.target.value })} />
                <Button type="submit">Create Shift</Button>
              </form>
            </Card>
          </div>
          <Card title="Assign Volunteer (Overlap Conflict Protected)">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAction('Volunteer assigned.', async () => {
                  await api.assignVolunteer(assignForm.shiftId, assignForm.volunteerId);
                });
              }}
              style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 10, alignItems: 'end' }}
            >
              <select style={inputStyle} required value={assignForm.shiftId} onChange={(e) => setAssignForm({ ...assignForm, shiftId: e.target.value })}>
                <option value="">Select shift</option>
                {shifts.map((s) => <option key={String(s.id)} value={String(s.id)}>{String(s.title)}</option>)}
              </select>
              <select style={inputStyle} required value={assignForm.volunteerId} onChange={(e) => setAssignForm({ ...assignForm, volunteerId: e.target.value })}>
                <option value="">Select volunteer</option>
                {volunteers.map((v) => <option key={String(v.id)} value={String(v.id)}>{String(v.first_name)} {String(v.last_name)}</option>)}
              </select>
              <Button type="submit">Assign</Button>
            </form>
          </Card>
        </div>
      )}

      {active === 'finance' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <AlertBanner tone="warning" title="M-Pesa Integration Pending Configuration">
            Safaricom Daraja STK Push remains disabled until authorized sandbox/production credentials are configured. Balanced double-entry accounting triggers and reversal entries are enforced in PostgreSQL.
          </AlertBanner>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
            <Card title="Post Balanced Journal Entry">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runAction('Balanced journal entry posted.', async () => {
                    await api.createJournalEntry({
                      reference: newJe.reference,
                      description: newJe.description,
                      entryDate: new Date().toISOString().slice(0, 10),
                      postImmediately: true,
                      lines: [
                        { accountId: newJe.debitAccountId, debit: newJe.amount, credit: '0.00' },
                        { accountId: newJe.creditAccountId, debit: '0.00', credit: newJe.amount },
                      ],
                    });
                    setNewJe({ reference: '', description: '', debitAccountId: '', creditAccountId: '', amount: '' });
                  });
                }}
                style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
              >
                <input style={inputStyle} placeholder="Reference (e.g. JE-1001)" required value={newJe.reference} onChange={(e) => setNewJe({ ...newJe, reference: e.target.value })} />
                <input style={inputStyle} placeholder="Description" required value={newJe.description} onChange={(e) => setNewJe({ ...newJe, description: e.target.value })} />
                <select style={inputStyle} required value={newJe.debitAccountId} onChange={(e) => setNewJe({ ...newJe, debitAccountId: e.target.value })}>
                  <option value="">Debit Account</option>
                  {accounts.map((a) => <option key={a.id} value={a.id}>{(a as unknown as { account_code?: string }).account_code ?? a.accountCode} — {a.name}</option>)}
                </select>
                <select style={inputStyle} required value={newJe.creditAccountId} onChange={(e) => setNewJe({ ...newJe, creditAccountId: e.target.value })}>
                  <option value="">Credit Account</option>
                  {accounts.map((a) => <option key={a.id} value={a.id}>{(a as unknown as { account_code?: string }).account_code ?? a.accountCode} — {a.name}</option>)}
                </select>
                <input style={inputStyle} placeholder="Amount (e.g. 1500.00)" required value={newJe.amount} onChange={(e) => setNewJe({ ...newJe, amount: e.target.value })} />
                <Button type="submit">Post Entry</Button>
              </form>
            </Card>
            <Card title="Expense Requests (Separation of Duties)">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runAction('Expense submitted.', async () => {
                    await api.createExpense({ description: newExpense.description, amount: newExpense.amount });
                    setNewExpense({ description: '', amount: '' });
                  });
                }}
                style={{ display: 'flex', gap: 8, marginBottom: 12 }}
              >
                <input style={inputStyle} placeholder="Description" required value={newExpense.description} onChange={(e) => setNewExpense({ ...newExpense, description: e.target.value })} />
                <input style={{ ...inputStyle, maxWidth: 120 }} placeholder="Amount" required value={newExpense.amount} onChange={(e) => setNewExpense({ ...newExpense, amount: e.target.value })} />
                <Button type="submit" size="sm">Request</Button>
              </form>
              {expenses.map((ex) => (
                <div key={String(ex.id)} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderBottom: '1px solid var(--cc-surface-muted)' }}>
                  <span>{String(ex.description)} — {String(ex.currency)} {String(ex.amount)}</span>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <Badge>{String(ex.status)}</Badge>
                    {ex.status === 'pending' && (
                      <Button size="sm" variant="outline" onClick={() => void runAction('Expense approved.', () => api.decideExpense(String(ex.id), 'approved').then(() => undefined))}>
                        Approve
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </Card>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
            <Card title={`Funds (${funds.length})`}>
              {funds.map((f) => <div key={f.id}>{f.code} — {f.name} ({f.currency})</div>)}
            </Card>
            <Card title={`Journal Entries (${journals.length})`}>
              {journals.map((j) => (
                <div key={j.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderBottom: '1px solid var(--cc-surface-muted)' }}>
                  <span><strong>{j.reference}</strong> — {j.status}</span>
                  {j.status === 'posted' && (
                    <Button size="sm" variant="outline" onClick={() => void runAction('Journal reversed.', () => api.reverseJournalEntry(j.id, 'Adjustment').then(() => undefined))}>
                      Reverse
                    </Button>
                  )}
                </div>
              ))}
            </Card>
          </div>
        </div>
      )}

      {active === 'content' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
          <Card title={`Announcements (${announcements.length})`}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAction('Announcement published.', async () => {
                  await api.createAnnouncement(newAnn);
                  setNewAnn({ title: '', content: '' });
                });
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}
            >
              <input style={inputStyle} placeholder="Title" required value={newAnn.title} onChange={(e) => setNewAnn({ ...newAnn, title: e.target.value })} />
              <textarea style={{ ...inputStyle, minHeight: 70 }} placeholder="Message content" required value={newAnn.content} onChange={(e) => setNewAnn({ ...newAnn, content: e.target.value })} />
              <Button type="submit" size="sm">Publish</Button>
            </form>
            {announcements.map((a) => <div key={String(a.id)}><strong>{String(a.title)}</strong></div>)}
          </Card>
          <Card title={`Sermons (${sermons.length})`}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAction('Sermon published.', async () => {
                  await api.createSermon(newSermon);
                  setNewSermon({ title: '', speakerName: '', scriptureReference: '', summary: '' });
                });
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}
            >
              <input style={inputStyle} placeholder="Sermon title" required value={newSermon.title} onChange={(e) => setNewSermon({ ...newSermon, title: e.target.value })} />
              <input style={inputStyle} placeholder="Speaker" value={newSermon.speakerName} onChange={(e) => setNewSermon({ ...newSermon, speakerName: e.target.value })} />
              <input style={inputStyle} placeholder="Scripture reference" value={newSermon.scriptureReference} onChange={(e) => setNewSermon({ ...newSermon, scriptureReference: e.target.value })} />
              <Button type="submit" size="sm">Publish Sermon</Button>
            </form>
            {sermons.map((s) => <div key={String(s.id)}><strong>{String(s.title)}</strong></div>)}
          </Card>
        </div>
      )}

      {active === 'discipleship' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: 16 }}>
          <Card title={`Reading Plans (${readingPlans.length})`}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAction('Reading plan created.', async () => {
                  await api.createReadingPlan({ title: newPlan.title, durationDays: Number(newPlan.durationDays) });
                  setNewPlan({ title: '', durationDays: 30 });
                });
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}
            >
              <input style={inputStyle} placeholder="Plan title" required value={newPlan.title} onChange={(e) => setNewPlan({ ...newPlan, title: e.target.value })} />
              <input style={inputStyle} type="number" min={1} max={366} value={newPlan.durationDays} onChange={(e) => setNewPlan({ ...newPlan, durationDays: Number(e.target.value) })} />
              <Button type="submit" size="sm">Create Plan</Button>
            </form>
            {readingPlans.map((p) => <div key={String(p.id)}>{String(p.title)} ({String(p.duration_days)} days)</div>)}
          </Card>

          <Card title={`Discipleship Courses (${courses.length})`}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAction('Course created.', async () => {
                  await api.createCourse({ title: newCourse.title });
                  setNewCourse({ title: '' });
                });
              }}
              style={{ display: 'flex', gap: 8, marginBottom: 12 }}
            >
              <input style={inputStyle} placeholder="Course title" required value={newCourse.title} onChange={(e) => setNewCourse({ ...newCourse, title: e.target.value })} />
              <Button type="submit" size="sm">Add</Button>
            </form>
            {courses.map((c) => <div key={String(c.id)}>{String(c.title)} · {String(c.enrollment_count ?? 0)} enrolled</div>)}
          </Card>

          <Card title={`Worship Plans (${worshipPlans.length})`}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAction('Worship plan created.', async () => {
                  await api.createWorshipPlan(newWorship);
                  setNewWorship({ title: '', serviceDate: new Date().toISOString().slice(0, 10) });
                });
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}
            >
              <input style={inputStyle} placeholder="Service plan title" required value={newWorship.title} onChange={(e) => setNewWorship({ ...newWorship, title: e.target.value })} />
              <input style={inputStyle} type="date" required value={newWorship.serviceDate} onChange={(e) => setNewWorship({ ...newWorship, serviceDate: e.target.value })} />
              <Button type="submit" size="sm">Add Worship Plan</Button>
            </form>
            {worshipPlans.map((w) => <div key={String(w.id)}>{String(w.title)} — {String(w.service_date).slice(0, 10)}</div>)}
          </Card>

          <Card title={`Automation Rules (${automationRules.length})`} subtitle="Dry-run simulation until Valkey worker starts">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAction('Automation rule saved.', async () => {
                  await api.createAutomationRule({
                    name: newRule.name,
                    triggerEvent: newRule.triggerEvent,
                    actions: [{ type: 'in_app_notice' }],
                    isActive: false,
                  });
                  setNewRule({ name: '', triggerEvent: 'visitor.created' });
                });
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}
            >
              <input style={inputStyle} placeholder="Rule name" required value={newRule.name} onChange={(e) => setNewRule({ ...newRule, name: e.target.value })} />
              <select style={inputStyle} value={newRule.triggerEvent} onChange={(e) => setNewRule({ ...newRule, triggerEvent: e.target.value })}>
                <option value="visitor.created">visitor.created</option>
                <option value="member.created">member.created</option>
                <option value="event.published">event.published</option>
                <option value="donation.confirmed">donation.confirmed</option>
                <option value="prayer.created">prayer.created</option>
              </select>
              <Button type="submit" size="sm">Save Rule</Button>
            </form>
            {automationRules.map((r) => (
              <div key={String(r.id)} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 0' }}>
                <span>{String(r.name)}</span>
                <Button size="sm" variant="outline" onClick={() => void runAction('Dry-run simulation recorded.', () => api.testRunAutomationRule(String(r.id)).then(() => undefined))}>
                  Simulate
                </Button>
              </div>
            ))}
          </Card>

          <Card title={`Platform Subscription Invoices (${billingInvoices.length})`} subtitle="Separate from church tithes and offerings">
            {billingInvoices.length === 0 ? (
              <EmptyState title="No subscription invoices" description="Commercial platform invoices issued to this church appear here." />
            ) : (
              billingInvoices.map((inv) => (
                <div key={String(inv.id)} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0' }}>
                  <span>{String(inv.invoice_number)} — {String(inv.currency)} {String(inv.amount)}</span>
                  <Badge>{String(inv.status)}</Badge>
                </div>
              ))
            )}
          </Card>
        </div>
      )}

      {active === 'privacy' && (
        <Card title={`Data Subject & Account Deletion Requests (${dsrs.length})`}>
          {dsrs.length === 0 ? (
            <EmptyState title="No active privacy requests" description="External web account deletion requests appear here for verification." />
          ) : (
            dsrs.map((r) => (
              <div key={String(r.id)} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderBottom: '1px solid var(--cc-surface-muted)' }}>
                <span><strong>{String(r.requester_email)}</strong> — {String(r.request_type)}</span>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <Badge tone="warning">{String(r.status)}</Badge>
                  <select
                    style={{ ...inputStyle, width: 'auto', padding: '4px 8px' }}
                    value={String(r.status)}
                    onChange={(e) => void runAction('DSR status updated.', () => api.updateDsrStatus(String(r.id), e.target.value).then(() => undefined))}
                  >
                    <option value="pending">pending</option>
                    <option value="verifying">verifying</option>
                    <option value="in_progress">in_progress</option>
                    <option value="completed">completed</option>
                    <option value="rejected">rejected</option>
                  </select>
                </div>
              </div>
            ))
          )}
        </Card>
      )}

      {active === 'settings' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
          <Card title="Tenant Branding" subtitle={`Active slug: ${principal.activeTenantSlug}`}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAction('Branding saved.', async () => {
                  await api.updateBranding({
                    displayName: brandingForm.displayName || undefined,
                    tagline: brandingForm.tagline || undefined,
                    primaryColor: brandingForm.primaryColor,
                    accentColor: brandingForm.accentColor,
                  });
                });
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
            >
              <Field label="Display Name"><input style={inputStyle} value={brandingForm.displayName} onChange={(e) => setBrandingForm({ ...brandingForm, displayName: e.target.value })} /></Field>
              <Field label="Tagline"><input style={inputStyle} value={brandingForm.tagline} onChange={(e) => setBrandingForm({ ...brandingForm, tagline: e.target.value })} /></Field>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <Field label="Primary Color"><input style={inputStyle} value={brandingForm.primaryColor} onChange={(e) => setBrandingForm({ ...brandingForm, primaryColor: e.target.value })} /></Field>
                <Field label="Accent Color"><input style={inputStyle} value={brandingForm.accentColor} onChange={(e) => setBrandingForm({ ...brandingForm, accentColor: e.target.value })} /></Field>
              </div>
              <Button type="submit">Update Branding</Button>
            </form>
          </Card>
          <Card title={`Branches (${branches.length})`}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAction('Branch created.', async () => {
                  await api.createBranch({ name: newBranch.name, code: newBranch.code, city: newBranch.city || undefined });
                  setNewBranch({ name: '', code: '', city: '' });
                });
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}
            >
              <input style={inputStyle} placeholder="Branch Name" required value={newBranch.name} onChange={(e) => setNewBranch({ ...newBranch, name: e.target.value })} />
              <input style={inputStyle} placeholder="Code (e.g. MAIN)" required value={newBranch.code} onChange={(e) => setNewBranch({ ...newBranch, code: e.target.value })} />
              <input style={inputStyle} placeholder="City" value={newBranch.city} onChange={(e) => setNewBranch({ ...newBranch, city: e.target.value })} />
              <Button type="submit" size="sm">Add Branch</Button>
            </form>
            {branches.map((b) => <div key={b.id}><strong>{b.name}</strong> ({b.code})</div>)}
          </Card>
        </div>
      )}
    </PortalShell>
  );
}
