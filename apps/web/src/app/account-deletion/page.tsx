'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { ChurchConnectApiClient } from '@church-connect/api-client';
import { AlertBanner, Button, Card, Field, inputStyle } from '@church-connect/ui';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';
const DEFAULT_SLUG = process.env.NEXT_PUBLIC_DEFAULT_TENANT_SLUG ?? 'hkm-ministries';

export default function AccountDeletionPage() {
  const api = useMemo(() => new ChurchConnectApiClient({ baseUrl: API_URL }), []);
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setResult(null);
    setError(null);
    try {
      const res = await api.submitAccountDeletionRequest(DEFAULT_SLUG, {
        email,
        phone: phone || undefined,
        reason: reason || undefined,
        confirmDeletion: confirmed,
      });
      setResult(`Request logged (Reference: ${res.id}). Status: ${res.status}.`);
      setEmail('');
      setPhone('');
      setReason('');
      setConfirmed(false);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <main style={{ maxWidth: 640, margin: '48px auto', padding: '0 20px' }}>
      <p style={{ marginBottom: 16 }}>
        <Link href="/" style={{ fontSize: 13, color: 'var(--cc-primary)' }}>&larr; Back to church home</Link>
      </p>
      <Card
        title="Account & Personal Data Deletion Request"
        subtitle="External web request channel supporting mobile and web member accounts."
      >
        <p style={{ fontSize: 14, color: 'var(--cc-text-muted)', lineHeight: 1.6, marginTop: 0 }}>
          Submitting this request initiates identity verification prior to deleting personal profile data,
          in accordance with data protection and statutory financial retention rules.
        </p>
        <form onSubmit={onSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Field label="Account Email">
            <input style={inputStyle} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Registered Phone (optional)">
            <input style={inputStyle} value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
          <Field label="Reason (optional)">
            <textarea style={{ ...inputStyle, minHeight: 80 }} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <label style={{ display: 'flex', gap: 8, fontSize: 13, alignItems: 'center' }}>
            <input type="checkbox" required checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            I confirm that I am requesting permanent account and eligible personal data deletion.
          </label>
          <Button type="submit" variant="danger" disabled={!confirmed}>Submit Deletion Request</Button>
        </form>
        {result && <div style={{ marginTop: 14 }}><AlertBanner tone="success" title="Request Received">{result}</AlertBanner></div>}
        {error && <div style={{ marginTop: 14 }}><AlertBanner tone="danger" title="Submission Error">{error}</AlertBanner></div>}
      </Card>
    </main>
  );
}
