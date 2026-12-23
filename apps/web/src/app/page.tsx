'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ChurchConnectApiClient } from '@church-connect/api-client';
import { buildTenantCssVars } from '@church-connect/design-system';
import type { PublicSitePayload } from '@church-connect/types';
import { AlertBanner, Badge, Button, Card, EmptyState, Field, inputStyle } from '@church-connect/ui';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';
const DEFAULT_SLUG = process.env.NEXT_PUBLIC_DEFAULT_TENANT_SLUG ?? 'hkm-ministries';

export default function PublicChurchHomePage() {
  const api = useMemo(() => new ChurchConnectApiClient({ baseUrl: API_URL }), []);
  const [slug] = useState(DEFAULT_SLUG);
  const [site, setSite] = useState<PublicSitePayload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [visitorStatus, setVisitorStatus] = useState<string | null>(null);
  const [prayerStatus, setPrayerStatus] = useState<string | null>(null);
  const [vForm, setVForm] = useState({ firstName: '', lastName: '', email: '', phone: '', notes: '', consentContact: true });
  const [pForm, setPForm] = useState({ title: '', body: '', visibility: 'prayer_team', isAnonymous: false });

  useEffect(() => {
    api
      .getPublicSite(slug)
      .then(setSite)
      .catch(() => {
        setLoadError('Live tenant content will appear once the API server and PostgreSQL database are running.');
      });
  }, [api, slug]);

  const tenantVars = buildTenantCssVars(
    site
      ? {
          primaryColor: site.branding.primaryColor,
          secondaryColor: site.branding.secondaryColor,
          accentColor: site.branding.accentColor,
          fontFamily: site.branding.fontFamily,
        }
      : undefined,
  ) as React.CSSProperties;

  const displayName = site?.branding.displayName ?? 'Church Home';
  const tagline = site?.branding.tagline ?? 'Connected in faith, service, and community.';

  async function handleVisitorSubmit(e: React.FormEvent) {
    e.preventDefault();
    setVisitorStatus(null);
    try {
      const res = await api.submitPublicVisitor(slug, {
        ...vForm,
        email: vForm.email || null,
        phone: vForm.phone || null,
        visitorSource: 'website',
      });
      setVisitorStatus(res.message);
      setVForm({ firstName: '', lastName: '', email: '', phone: '', notes: '', consentContact: true });
    } catch (err) {
      setVisitorStatus((err as Error).message);
    }
  }

  async function handlePrayerSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPrayerStatus(null);
    try {
      const res = await api.submitPublicPrayer(slug, pForm);
      setPrayerStatus(res.message);
      setPForm({ title: '', body: '', visibility: 'prayer_team', isAnonymous: false });
    } catch (err) {
      setPrayerStatus((err as Error).message);
    }
  }

  return (
    <div style={tenantVars}>
      <header style={{ background: 'var(--cc-primary)', color: '#ffffff', borderBottom: '3px solid var(--cc-accent)' }}>
        <div style={{ maxWidth: 1160, margin: '0 auto', padding: '18px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontSize: 19, fontWeight: 700, fontFamily: 'var(--cc-font-display)' }}>{displayName}</div>
            <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.72)' }}>{tagline}</div>
          </div>
          <nav aria-label="Primary" style={{ display: 'flex', gap: 18, fontSize: 14, alignItems: 'center', flexWrap: 'wrap' }}>
            <a href="#services" style={{ textDecoration: 'none' }}>Services</a>
            <a href="#ministries" style={{ textDecoration: 'none' }}>Ministries</a>
            <a href="#events" style={{ textDecoration: 'none' }}>Events</a>
            <a href="#giving" style={{ textDecoration: 'none' }}>Giving</a>
            <a href="#visit" style={{ textDecoration: 'none' }}>Plan a Visit</a>
            <Link href="/account-deletion" style={{ color: 'var(--cc-accent)', textDecoration: 'none', fontWeight: 600 }}>
              Account Deletion
            </Link>
          </nav>
        </div>
      </header>

      <section style={{ background: 'linear-gradient(135deg, var(--cc-primary) 0%, #17345a 100%)', color: '#ffffff', padding: '68px 24px' }}>
        <div style={{ maxWidth: 1160, margin: '0 auto' }}>
          <Badge tone="accent">{site ? `Tenant: ${site.tenant.slug}` : 'Configurable Church Website'}</Badge>
          <h1 style={{ fontFamily: 'var(--cc-font-display)', fontSize: 44, lineHeight: 1.12, maxWidth: 680, margin: '18px 0 14px' }}>
            {displayName}
          </h1>
          <p style={{ fontSize: 17, lineHeight: 1.6, maxWidth: 600, color: 'rgba(255,255,255,0.84)', margin: '0 0 28px' }}>
            {tagline} Browse service schedules, upcoming gatherings, ministries, and connect with our congregation team.
          </p>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <a href="#visit" style={{ textDecoration: 'none' }}>
              <Button variant="accent" size="lg">Register as a Visitor</Button>
            </a>
            <a href="#prayer" style={{ textDecoration: 'none' }}>
              <Button variant="outline" size="lg">Submit Prayer Request</Button>
            </a>
          </div>
        </div>
      </section>

      <main style={{ maxWidth: 1160, margin: '0 auto', padding: '40px 24px', display: 'flex', flexDirection: 'column', gap: 28 }}>
        {loadError && (
          <AlertBanner tone="warning" title="API Connection Pending">
            {loadError}
          </AlertBanner>
        )}

        <div id="services" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 20 }}>
          <Card title="Service Schedules" subtitle="Loaded directly from tenant configuration">
            {site?.services.length ? (
              <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.8 }}>
                {site.services.map((s) => (
                  <li key={s.id}><strong>{s.name}</strong> — {s.startTime}</li>
                ))}
              </ul>
            ) : (
              <EmptyState title="No schedules published yet" description="Authorized church administrators can add service times in the administration portal." />
            )}
          </Card>

          <Card title="Branches & Locations" subtitle="Configured campuses">
            {site?.branches.length ? (
              <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.8 }}>
                {site.branches.map((b) => (
                  <li key={b.id}><strong>{b.name}</strong>{b.city ? `, ${b.city}` : ''}</li>
                ))}
              </ul>
            ) : (
              <EmptyState title="No branches configured yet" description="Real branch names are entered during onboarding — no placeholder locations are fabricated." />
            )}
          </Card>
        </div>

        <div id="ministries" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 20 }}>
          <Card title="Ministries & Departments">
            {site?.ministries.length ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {site.ministries.map((m) => (
                  <div key={m.id} style={{ paddingBottom: 10, borderBottom: '1px solid var(--cc-border)' }}>
                    <strong>{m.name}</strong>
                    {m.description && <p style={{ margin: '3px 0 0', fontSize: 13, color: 'var(--cc-text-muted)' }}>{m.description}</p>}
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState title="Ministries pending setup" description="Published departments will display here automatically." />
            )}
          </Card>

          <Card title="Upcoming Events">
            {site?.events.length ? (
              <div id="events" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {site.events.map((ev) => (
                  <div key={ev.id} style={{ paddingBottom: 10, borderBottom: '1px solid var(--cc-border)' }}>
                    <strong>{ev.title}</strong>
                    <div style={{ fontSize: 12, color: 'var(--cc-text-muted)' }}>
                      {new Date(ev.startsAt).toLocaleString()} {ev.location ? `· ${ev.location}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState title="No upcoming events" description="Published public events will appear here." />
            )}
          </Card>
        </div>

        <div id="giving">
          <Card
            title="Online Giving"
            subtitle="Transparent designated funds"
            action={<Badge tone={site?.integrationState.mpesa === 'active' ? 'success' : 'warning'}>M-Pesa: {site?.integrationState.mpesa ?? 'pending_configuration'}</Badge>}
          >
            <p style={{ marginTop: 0, fontSize: 14, color: 'var(--cc-text-muted)' }}>
              Designated funds configured for this church are listed below. Live mobile money checkout activates once verified payment gateway credentials are provisioned.
            </p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {(site?.funds ?? []).map((f) => (
                <Badge key={f.id} tone={f.restricted ? 'info' : 'neutral'}>
                  {f.name} ({f.currency})
                </Badge>
              ))}
            </div>
          </Card>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 20 }}>
          <Card title="Plan a Visit">
            <form id="visit" onSubmit={handleVisitorSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <Field label="First Name">
                  <input style={inputStyle} required value={vForm.firstName} onChange={(e) => setVForm({ ...vForm, firstName: e.target.value })} />
                </Field>
                <Field label="Last Name">
                  <input style={inputStyle} required value={vForm.lastName} onChange={(e) => setVForm({ ...vForm, lastName: e.target.value })} />
                </Field>
              </div>
              <Field label="Phone (Kenya E.164 or 07...)">
                <input style={inputStyle} value={vForm.phone} onChange={(e) => setVForm({ ...vForm, phone: e.target.value })} />
              </Field>
              <Field label="Email">
                <input style={inputStyle} type="email" value={vForm.email} onChange={(e) => setVForm({ ...vForm, email: e.target.value })} />
              </Field>
              <Field label="How can we welcome you?">
                <textarea style={{ ...inputStyle, minHeight: 74 }} value={vForm.notes} onChange={(e) => setVForm({ ...vForm, notes: e.target.value })} />
              </Field>
              <label style={{ display: 'flex', gap: 8, fontSize: 13, alignItems: 'center' }}>
                <input type="checkbox" checked={vForm.consentContact} onChange={(e) => setVForm({ ...vForm, consentContact: e.target.checked })} />
                I consent to follow-up contact regarding my visit.
              </label>
              <Button type="submit">Register Visit</Button>
              {visitorStatus && <div style={{ fontSize: 13, color: 'var(--cc-success)' }}>{visitorStatus}</div>}
            </form>
          </Card>

          <Card title="Prayer Request">
            <form id="prayer" onSubmit={handlePrayerSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <Field label="Subject">
                <input style={inputStyle} required value={pForm.title} onChange={(e) => setPForm({ ...pForm, title: e.target.value })} />
              </Field>
              <Field label="Prayer Details">
                <textarea style={{ ...inputStyle, minHeight: 112 }} required value={pForm.body} onChange={(e) => setPForm({ ...pForm, body: e.target.value })} />
              </Field>
              <Field label="Visibility">
                <select style={inputStyle} value={pForm.visibility} onChange={(e) => setPForm({ ...pForm, visibility: e.target.value })}>
                  <option value="prayer_team">Prayer Team</option>
                  <option value="pastors_only">Pastors Only</option>
                  <option value="public_wall">Public Prayer Wall</option>
                </select>
              </Field>
              <label style={{ display: 'flex', gap: 8, fontSize: 13, alignItems: 'center' }}>
                <input type="checkbox" checked={pForm.isAnonymous} onChange={(e) => setPForm({ ...pForm, isAnonymous: e.target.checked })} />
                Submit anonymously
              </label>
              <Button type="submit" variant="accent">Send Prayer Request</Button>
              {prayerStatus && <div style={{ fontSize: 13, color: 'var(--cc-success)' }}>{prayerStatus}</div>}
            </form>
          </Card>
        </div>
      </main>

      <footer style={{ borderTop: '1px solid var(--cc-border)', background: '#ffffff', padding: '24px', marginTop: 32 }}>
        <div style={{ maxWidth: 1160, margin: '0 auto', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, fontSize: 13, color: 'var(--cc-text-muted)' }}>
          <span>{displayName} — Powered by CHURCH CONNECT</span>
          <Link href="/account-deletion">Privacy &amp; Account Deletion Request</Link>
        </div>
      </footer>
    </div>
  );
}
