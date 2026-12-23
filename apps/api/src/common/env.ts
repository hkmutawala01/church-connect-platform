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
  OIDC_ISSUER_URL: z.string().optional(),
  OIDC_AUDIENCE: z.string().optional(),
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
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (cachedEnv) {
    return cachedEnv;
  }
  const parsed = envSchema.parse(process.env);
  if (parsed.NODE_ENV === 'production') {
    if (parsed.JWT_SECRET.startsWith('dev-only-') || parsed.JWT_SECRET.length < 32) {
      throw new Error('Production startup blocked: JWT_SECRET must be at least 32 characters and not a dev placeholder.');
    }
    if (parsed.DATA_ENCRYPTION_KEY.startsWith('dev-only-') || parsed.DATA_ENCRYPTION_KEY.length < 32) {
      throw new Error('Production startup blocked: DATA_ENCRYPTION_KEY must be at least 32 characters and not a dev placeholder.');
    }
  }
  cachedEnv = parsed;
  return parsed;
}
