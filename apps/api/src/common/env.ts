import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  API_HOST: z.string().default('0.0.0.0'),
  CORS_ALLOWED_ORIGINS: z.string().default('http://localhost:3000,http://localhost:3001,http://localhost:3002,http://localhost:3003'),
  DATABASE_URL: z.string().min(1).default('postgresql://app_runtime:change-me@localhost:5432/church_connect'),
  AUTH_MODE: z.enum(['local', 'oidc']).default('local'),
  JWT_SECRET: z.string().min(16).default('dev-only-jwt-secret-replace-before-production-use'),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(86400).default(900),
  JWT_REFRESH_TTL_SECONDS: z.coerce.number().int().min(300).max(2592000).default(604800),
  DATA_ENCRYPTION_KEY: z.string().min(16).default('dev-only-field-encryption-key-replace-in-prod'),
  MFA_ISSUER: z.string().default('Church Connect'),
  OIDC_ISSUER_URL: z.string().url().optional(),
  OIDC_AUDIENCE: z.string().optional(),
  TRUST_PROXY: z.string().default('false'),
  MPESA_MODE: z.enum(['disabled', 'sandbox', 'production']).default('disabled'),
  MPESA_CONSUMER_KEY: z.string().optional(),
  MPESA_CONSUMER_SECRET: z.string().optional(),
  MPESA_SHORTCODE: z.string().optional(),
  MPESA_PASSKEY: z.string().optional(),
  MPESA_CALLBACK_BASE_URL: z.string().optional(),
  MPESA_CALLBACK_TOKEN: z.string().optional(),
  VALKEY_URL: z.string().optional(),
  QUEUE_ENABLED: z.string().default('false'),
  S3_ENDPOINT: z.string().optional(),
  S3_BUCKET: z.string().optional(),
  SMS_PROVIDER: z.string().default('disabled'),
  WHATSAPP_PROVIDER: z.string().default('disabled'),
  AI_MODE: z.string().default('disabled'),
  ALLOW_PUBLIC_TENANT_SELF_JOIN: z.string().default('false'),
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

const PLACEHOLDER_SECRET_PATTERN = /(replace[-_]?with|change[-_]?me|dev-only|example|placeholder)/i;

export function assertProductionEnvSafe(parsed: Pick<AppEnv, 'NODE_ENV' | 'JWT_SECRET' | 'DATA_ENCRYPTION_KEY' | 'AUTH_MODE' | 'OIDC_ISSUER_URL' | 'OIDC_AUDIENCE'>): void {
  if (parsed.NODE_ENV !== 'production') {
    return;
  }
  if (
    parsed.JWT_SECRET.length < 32 ||
    PLACEHOLDER_SECRET_PATTERN.test(parsed.JWT_SECRET)
  ) {
    throw new Error(
      'Production startup blocked: JWT_SECRET must be a random value of at least 32 characters and must not contain a placeholder token.',
    );
  }
  if (
    parsed.DATA_ENCRYPTION_KEY.length < 32 ||
    PLACEHOLDER_SECRET_PATTERN.test(parsed.DATA_ENCRYPTION_KEY)
  ) {
    throw new Error(
      'Production startup blocked: DATA_ENCRYPTION_KEY must be a random value of at least 32 characters and must not contain a placeholder token.',
    );
  }
  if (parsed.AUTH_MODE === 'oidc' && (!parsed.OIDC_ISSUER_URL || !parsed.OIDC_AUDIENCE)) {
    throw new Error(
      'Production startup blocked: AUTH_MODE=oidc requires OIDC_ISSUER_URL and OIDC_AUDIENCE; refusing to fall back to local JWT verification.',
    );
  }
}

export function getEnv(): AppEnv {
  if (cachedEnv) {
    return cachedEnv;
  }
  const parsed = envSchema.parse(process.env);
  assertProductionEnvSafe(parsed);
  if (parsed.AUTH_MODE === 'oidc' && (!parsed.OIDC_ISSUER_URL || !parsed.OIDC_AUDIENCE)) {
    throw new Error('AUTH_MODE=oidc requires OIDC_ISSUER_URL and OIDC_AUDIENCE.');
  }
  cachedEnv = parsed;
  return parsed;
}

export function getTrustProxySetting(): boolean | number | string {
  const raw = getEnv().TRUST_PROXY.trim().toLowerCase();
  if (raw === 'true') return true;
  if (raw === 'false' || raw === '') return false;
  if (/^\d+$/.test(raw)) return Number(raw);
  return getEnv().TRUST_PROXY.trim();
}
