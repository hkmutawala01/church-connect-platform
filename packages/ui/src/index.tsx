'use client';

import React from 'react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'accent' | 'outline' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
}

export function Button({
  variant = 'primary',
  size = 'md',
  style,
  children,
  ...rest
}: ButtonProps) {
  const padding = size === 'sm' ? '7px 12px' : size === 'lg' ? '12px 22px' : '9px 16px';
  const fontSize = size === 'sm' ? 13 : size === 'lg' ? 15 : 14;
  const variants: Record<NonNullable<ButtonProps['variant']>, React.CSSProperties> = {
    primary: { background: 'var(--cc-primary)', color: '#ffffff', border: '1px solid var(--cc-primary)' },
    accent: { background: 'var(--cc-accent)', color: '#071529', border: '1px solid var(--cc-accent)' },
    outline: { background: '#ffffff', color: 'var(--cc-primary)', border: '1px solid var(--cc-border)' },
    ghost: { background: 'transparent', color: 'var(--cc-text)', border: '1px solid transparent' },
    danger: { background: 'var(--cc-danger)', color: '#ffffff', border: '1px solid var(--cc-danger)' },
  };
  return (
    <button
      {...rest}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        padding,
        fontSize,
        fontWeight: 600,
        borderRadius: 8,
        cursor: rest.disabled ? 'not-allowed' : 'pointer',
        opacity: rest.disabled ? 0.6 : 1,
        transition: 'opacity 120ms ease',
        ...variants[variant],
        ...style,
      }}
    >
      {children}
    </button>
  );
}

export function Card({
  title,
  subtitle,
  action,
  children,
  style,
}: {
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  style?: React.CSSProperties;
}) {
  return (
    <section
      style={{
        background: 'var(--cc-surface)',
        border: '1px solid var(--cc-border)',
        borderRadius: 12,
        padding: 20,
        boxShadow: '0 1px 2px rgba(11, 31, 58, 0.04)',
        ...style,
      }}
    >
      {(title || action) && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 14 }}>
          <div>
            {title && <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--cc-primary)' }}>{title}</h3>}
            {subtitle && <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--cc-text-muted)' }}>{subtitle}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Badge({
  tone = 'neutral',
  children,
}: {
  tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'accent' | 'info';
  children: React.ReactNode;
}) {
  const palette = {
    neutral: { bg: 'var(--cc-surface-muted)', fg: 'var(--cc-text-muted)' },
    success: { bg: 'var(--cc-success-soft)', fg: 'var(--cc-success)' },
    warning: { bg: 'var(--cc-warning-soft)', fg: 'var(--cc-warning)' },
    danger: { bg: 'var(--cc-danger-soft)', fg: 'var(--cc-danger)' },
    accent: { bg: 'var(--cc-accent-soft)', fg: '#6e5218' },
    info: { bg: 'var(--cc-info-soft)', fg: 'var(--cc-info)' },
  }[tone];

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: '3px 9px',
        fontSize: 12,
        fontWeight: 600,
        borderRadius: 999,
        background: palette.bg,
        color: palette.fg,
        whiteSpace: 'nowrap',
      }}
    >
      {children}
    </span>
  );
}

export function StatCard({
  label,
  value,
  hint,
  accent,
}: {
  label: string;
  value: string | number;
  hint?: string;
  accent?: boolean;
}) {
  return (
    <div
      style={{
        background: accent ? 'var(--cc-primary)' : 'var(--cc-surface)',
        color: accent ? '#ffffff' : 'var(--cc-text)',
        border: `1px solid ${accent ? 'var(--cc-primary)' : 'var(--cc-border)'}`,
        borderRadius: 12,
        padding: 18,
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
      }}
    >
      <span style={{ fontSize: 12, fontWeight: 600, letterSpacing: '0.03em', textTransform: 'uppercase', color: accent ? 'rgba(255,255,255,0.75)' : 'var(--cc-text-muted)' }}>
        {label}
      </span>
      <span style={{ fontSize: 28, fontWeight: 700, lineHeight: 1.1 }}>{value}</span>
      {hint && (
        <span style={{ fontSize: 12, color: accent ? 'var(--cc-accent)' : 'var(--cc-text-muted)' }}>
          {hint}
        </span>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div style={{ padding: '28px 16px', textAlign: 'center', color: 'var(--cc-text-muted)' }}>
      <p style={{ margin: 0, fontWeight: 700, color: 'var(--cc-text)', fontSize: 15 }}>{title}</p>
      <p style={{ margin: '6px auto 14px', maxWidth: 420, fontSize: 13 }}>{description}</p>
      {action}
    </div>
  );
}

export function AlertBanner({
  tone = 'info',
  title,
  children,
}: {
  tone?: 'info' | 'warning' | 'danger' | 'success';
  title: string;
  children?: React.ReactNode;
}) {
  const palette = {
    info: { bg: 'var(--cc-info-soft)', border: '#b8d7f0', fg: 'var(--cc-info)' },
    warning: { bg: 'var(--cc-warning-soft)', border: '#f0d7a5', fg: 'var(--cc-warning)' },
    danger: { bg: 'var(--cc-danger-soft)', border: '#f4c0bc', fg: 'var(--cc-danger)' },
    success: { bg: 'var(--cc-success-soft)', border: '#b3e0cc', fg: 'var(--cc-success)' },
  }[tone];
  return (
    <div
      role="status"
      style={{
        background: palette.bg,
        border: `1px solid ${palette.border}`,
        color: palette.fg,
        borderRadius: 10,
        padding: '12px 16px',
        fontSize: 13,
      }}
    >
      <strong style={{ display: 'block', marginBottom: children ? 3 : 0 }}>{title}</strong>
      {children}
    </div>
  );
}

export function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  return (
    <label htmlFor={htmlFor} style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 13, fontWeight: 600, color: 'var(--cc-text)' }}>
      <span>{label}</span>
      {children}
    </label>
  );
}

export const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '9px 12px',
  borderRadius: 8,
  border: '1px solid var(--cc-border)',
  background: '#ffffff',
  color: 'var(--cc-text)',
  fontSize: 14,
};

export function SimpleBarChart({
  data,
}: {
  data: Array<{ label: string; value: number }>;
}) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, height: 120, paddingTop: 12 }}>
      {data.map((point) => (
        <div key={point.label} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, height: '100%', justifyContent: 'flex-end' }}>
          <span style={{ fontSize: 11, color: 'var(--cc-text-muted)', fontWeight: 600 }}>{point.value}</span>
          <div
            style={{
              width: '100%',
              maxWidth: 42,
              height: `${Math.max(4, (point.value / max) * 76)}%`,
              background: 'linear-gradient(180deg, var(--cc-accent) 0%, var(--cc-primary) 100%)',
              borderRadius: '6px 6px 2px 2px',
            }}
          />
          <span style={{ fontSize: 11, color: 'var(--cc-text-muted)' }}>{point.label}</span>
        </div>
      ))}
    </div>
  );
}

export interface NavItem {
  id: string;
  label: string;
  section?: string;
}

export function PortalShell({
  brandName,
  brandSubtitle,
  activeId,
  navItems,
  onSelect,
  headerRight,
  children,
}: {
  brandName: string;
  brandSubtitle: string;
  activeId: string;
  navItems: NavItem[];
  onSelect: (id: string) => void;
  headerRight?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '250px minmax(0, 1fr)', minHeight: '100vh', background: 'var(--cc-canvas)' }}>
      <aside
        style={{
          background: 'var(--cc-primary)',
          color: '#ffffff',
          display: 'flex',
          flexDirection: 'column',
          padding: '20px 14px',
          borderRight: '1px solid rgba(255,255,255,0.08)',
        }}
      >
        <div style={{ padding: '4px 10px 18px', borderBottom: '1px solid rgba(255,255,255,0.12)', marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              aria-hidden
              style={{
                width: 34,
                height: 34,
                borderRadius: 9,
                background: 'var(--cc-accent)',
                color: '#071529',
                display: 'grid',
                placeItems: 'center',
                fontWeight: 800,
                fontSize: 14,
                flexShrink: 0,
              }}
            >
              {brandName.slice(0, 2).toUpperCase()}
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 15, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {brandName}
              </div>
              <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.68)' }}>{brandSubtitle}</div>
            </div>
          </div>
        </div>
        <nav aria-label={brandSubtitle} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          {navItems.map((item) => {
            const active = item.id === activeId;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelect(item.id)}
                style={{
                  textAlign: 'left',
                  padding: '9px 12px',
                  borderRadius: 8,
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: 14,
                  fontWeight: active ? 700 : 500,
                  background: active ? 'rgba(198,156,74,0.2)' : 'transparent',
                  color: active ? '#f6d893' : 'rgba(255,255,255,0.82)',
                }}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </aside>
      <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <header
          style={{
            height: 62,
            background: '#ffffff',
            borderBottom: '1px solid var(--cc-border)',
            padding: '0 24px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--cc-text-muted)' }}>{brandSubtitle}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>{headerRight}</div>
        </header>
        <main style={{ padding: 24, maxWidth: 1360, width: '100%' }}>{children}</main>
      </div>
    </div>
  );
}
