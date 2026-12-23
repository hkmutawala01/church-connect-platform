export interface DesignThemeInput {
  primaryColor?: string;
  secondaryColor?: string;
  accentColor?: string;
  fontFamily?: string;
}

export const defaultTokens = {
  colors: {
    primary: '#0B1F3A',
    primaryDark: '#071529',
    primarySoft: '#163156',
    secondary: '#1E3A5F',
    accent: '#C69C4A',
    accentSoft: '#F5ECDA',
    surface: '#FFFFFF',
    canvas: '#F4F6F9',
    surfaceMuted: '#EDF1F6',
    border: '#DDE3EC',
    text: '#102033',
    textMuted: '#52637A',
    success: '#1A7A54',
    successSoft: '#E6F5EE',
    warning: '#B47412',
    warningSoft: '#FDF4E3',
    danger: '#B42318',
    dangerSoft: '#FEECEB',
    info: '#1D5B8F',
    infoSoft: '#E8F2FA',
  },
  radius: {
    sm: '6px',
    md: '10px',
    lg: '14px',
    xl: '20px',
    full: '9999px',
  },
  spacing: {
    xs: '4px',
    sm: '8px',
    md: '16px',
    lg: '24px',
    xl: '32px',
    '2xl': '48px',
  },
  typography: {
    fontSans: '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif',
    fontDisplay: '"Georgia", "Iowan Old Style", "Times New Roman", serif',
    fontMono: '"JetBrains Mono", "Cascadia Code", ui-monospace, monospace',
  },
  shadow: {
    card: '0 1px 2px rgba(11, 31, 58, 0.05), 0 6px 20px rgba(11, 31, 58, 0.04)',
    elevated: '0 12px 32px rgba(11, 31, 58, 0.12)',
  },
} as const;

export function buildTenantCssVars(input?: DesignThemeInput): Record<string, string> {
  const safeHex = (value: string | undefined, fallback: string): string =>
    value && /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;

  return {
    '--cc-primary': safeHex(input?.primaryColor, defaultTokens.colors.primary),
    '--cc-primary-dark': defaultTokens.colors.primaryDark,
    '--cc-secondary': safeHex(input?.secondaryColor, defaultTokens.colors.secondary),
    '--cc-accent': safeHex(input?.accentColor, defaultTokens.colors.accent),
    '--cc-accent-soft': defaultTokens.colors.accentSoft,
    '--cc-surface': defaultTokens.colors.surface,
    '--cc-canvas': defaultTokens.colors.canvas,
    '--cc-surface-muted': defaultTokens.colors.surfaceMuted,
    '--cc-border': defaultTokens.colors.border,
    '--cc-text': defaultTokens.colors.text,
    '--cc-text-muted': defaultTokens.colors.textMuted,
    '--cc-success': defaultTokens.colors.success,
    '--cc-success-soft': defaultTokens.colors.successSoft,
    '--cc-warning': defaultTokens.colors.warning,
    '--cc-warning-soft': defaultTokens.colors.warningSoft,
    '--cc-danger': defaultTokens.colors.danger,
    '--cc-danger-soft': defaultTokens.colors.dangerSoft,
    '--cc-info': defaultTokens.colors.info,
    '--cc-info-soft': defaultTokens.colors.infoSoft,
    '--cc-font-sans': input?.fontFamily
      ? `${input.fontFamily}, ${defaultTokens.typography.fontSans}`
      : defaultTokens.typography.fontSans,
  };
}
