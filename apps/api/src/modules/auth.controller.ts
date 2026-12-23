import { Body, Controller, Get, HttpStatus, Inject, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import {
  buildTotpUri,
  decryptSecretField,
  encryptSecretField,
  generateOpaqueToken,
  generateTotpSecret,
  hashPassword,
  sha256Hex,
  verifyPassword,
  verifyTotpCodeStep,
} from '@church-connect/auth';
import type { AuthenticatedPrincipal, AuthTokens } from '@church-connect/types';
import {
  acceptInviteSchema,
  loginSchema,
  mfaEnrollSchema,
  registerSchema,
  switchTenantSchema,
} from '@church-connect/validation';
import { AuditService } from '../common/audit.service';
import { AuthPrincipalService, CurrentPrincipal, Public, TokenService } from '../common/auth.guard';
import { DatabaseService } from '../common/database.service';
import { getEnv } from '../common/env';
import { DomainError } from '../common/errors';

@ApiTags('auth')
@Controller('api/v1/auth')
export class AuthController {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(TokenService) private readonly tokenService: TokenService,
    @Inject(AuthPrincipalService) private readonly principalService: AuthPrincipalService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private async recordAuthAudit(
    actorUserId: string | null,
    tenantId: string | null,
    action: string,
    metadata: Record<string, unknown> = {},
    resourceId: string | null = actorUserId,
  ): Promise<void> {
    try {
      if (tenantId) {
        await this.database.withTenant(tenantId, (tx) =>
          this.audit.record(tx, {
            tenantId,
            actorUserId,
            scope: 'tenant',
            action,
            resourceType: 'user',
            resourceId,
            metadata,
          }),
        );
      } else {
        await this.database.withPlatform((tx) =>
          this.audit.record(tx, {
            tenantId: null,
            actorUserId,
            scope: 'platform',
            action,
            resourceType: 'user',
            resourceId,
            metadata,
          }),
        );
      }
    } catch {
      // Auditing a failed side-effect must not block authentication itself.
    }
  }

  private async issueSession(
    userId: string,
    email: string,
    activeTenantId: string | null,
    req?: Request,
  ): Promise<AuthTokens> {
    const env = getEnv();
    const accessToken = await this.tokenService.signAccessToken({
      sub: userId,
      email,
      tenantId: activeTenantId,
    });
    const refreshToken = generateOpaqueToken(32);
    const expiresAt = new Date(Date.now() + env.JWT_REFRESH_TTL_SECONDS * 1000);

    await this.database.query(
      `INSERT INTO auth_sessions (user_id, active_tenant_id, refresh_token_hash, ip_address, user_agent, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        userId,
        activeTenantId,
        sha256Hex(refreshToken),
        req?.ip ?? null,
        req?.headers['user-agent'] ?? null,
        expiresAt.toISOString(),
      ],
    );

    return {
      accessToken,
      refreshToken,
      tokenType: 'Bearer',
      expiresIn: env.JWT_ACCESS_TTL_SECONDS,
    };
  }

  @Public()
  @Post('register')
  async register(@Body() body: unknown, @Req() req: Request) {
    const input = registerSchema.parse(body);
    const email = input.email.toLowerCase();
    const existing = await this.database.query('SELECT id FROM users WHERE email = $1', [email]);
    if (existing.rows.length > 0) {
      throw new DomainError(HttpStatus.CONFLICT, 'EMAIL_EXISTS', 'An account with this email already exists.');
    }

    const passwordHash = await hashPassword(input.password);
    const userRes = await this.database.query<{ id: string }>(
      `INSERT INTO users (email, phone, password_hash, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [email, input.phone ?? null, passwordHash],
    );
    const userId = userRes.rows[0]!.id;

    await this.database.query(
      'INSERT INTO user_profiles (user_id, first_name, last_name) VALUES ($1, $2, $3)',
      [userId, input.firstName, input.lastName],
    );

    // Public self-registration only joins a tenant automatically when explicitly enabled.
    // Default posture is invitation/administrator-managed membership.
    const selfJoinEnabled = getEnv().ALLOW_PUBLIC_TENANT_SELF_JOIN.toLowerCase() === 'true';
    let tenantId: string | null = null;
    if (input.tenantSlug && selfJoinEnabled) {
      const tRes = await this.database.query<{ id: string }>(
        "SELECT id FROM tenants WHERE slug = $1 AND status = 'active'",
        [input.tenantSlug],
      );
      if (tRes.rows[0]) {
        tenantId = tRes.rows[0].id;
        const memberRole = await this.database.query<{ id: string }>(
          "SELECT id FROM roles WHERE tenant_id IS NULL AND slug = 'member'",
        );
        if (memberRole.rows[0]) {
          await this.database.withTenant(tenantId, async (tx) => {
            await tx.query(
              `INSERT INTO tenant_memberships (tenant_id, user_id, role_id, status)
               VALUES ($1, $2, $3, 'active') ON CONFLICT (tenant_id, user_id) DO NOTHING`,
              [tenantId, userId, memberRole.rows[0]!.id],
            );
          });
        }
      }
    }

    const principal = await this.principalService.resolvePrincipal(userId, tenantId);
    const tokens = await this.issueSession(userId, email, principal.activeTenantId, req);
    await this.recordAuthAudit(userId, principal.activeTenantId, 'auth.registered', {
      selfJoinedTenant: Boolean(tenantId),
    });
    return { tokens, principal };
  }

  @Public()
  @Post('accept-invite')
  async acceptInvite(@Body() body: unknown, @Req() req: Request) {
    const input = acceptInviteSchema.parse(body);
    const tokenHash = sha256Hex(input.token);
    const userRes = await this.database.query<{
      id: string;
      email: string;
      status: string;
      invite_expires_at: string | null;
    }>(
      'SELECT id, email, status, invite_expires_at FROM users WHERE invite_token_hash = $1',
      [tokenHash],
    );
    const user = userRes.rows[0];
    if (
      !user ||
      user.status !== 'invited' ||
      !user.invite_expires_at ||
      new Date(user.invite_expires_at).getTime() < Date.now()
    ) {
      throw new DomainError(HttpStatus.BAD_REQUEST, 'INVALID_INVITE', 'Invitation token is invalid or expired.');
    }

    const passwordHash = await hashPassword(input.password);
    await this.database.query(
      `UPDATE users
       SET password_hash = $1, status = 'active', phone = COALESCE($2, phone),
           invite_token_hash = NULL, invite_expires_at = NULL, updated_at = NOW()
       WHERE id = $3`,
      [passwordHash, input.phone ?? null, user.id],
    );
    await this.database.query(
      `INSERT INTO user_profiles (user_id, first_name, last_name) VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO UPDATE SET first_name = EXCLUDED.first_name, last_name = EXCLUDED.last_name, updated_at = NOW()`,
      [user.id, input.firstName, input.lastName],
    );

    const invitedTenants = await this.database.withAuthLookup(user.id, (tx) =>
      tx.query<{ tenant_id: string }>(
        "SELECT tenant_id FROM tenant_memberships WHERE user_id = $1 AND status = 'invited'",
        [user.id],
      ),
    );
    for (const row of invitedTenants.rows) {
      await this.database.withTenant(row.tenant_id, (tx) =>
        tx.query(
          "UPDATE tenant_memberships SET status = 'active', updated_at = NOW() WHERE tenant_id = $1 AND user_id = $2 AND status = 'invited'",
          [row.tenant_id, user.id],
        ),
      );
    }

    const preferredTenantId = invitedTenants.rows[0]?.tenant_id ?? null;
    const principal = await this.principalService.resolvePrincipal(user.id, preferredTenantId);
    const tokens = await this.issueSession(user.id, user.email, principal.activeTenantId, req);
    await this.recordAuthAudit(user.id, principal.activeTenantId, 'auth.invite_accepted');
    return { tokens, principal };
  }

  @Public()
  @Post('login')
  async login(@Body() body: unknown, @Req() req: Request) {
    const input = loginSchema.parse(body);
    const email = input.email.toLowerCase();
    const userRes = await this.database.query<{
      id: string;
      email: string;
      password_hash: string | null;
      status: string;
      mfa_enabled: boolean;
      mfa_secret_encrypted: string | null;
      mfa_last_totp_step: string | null;
    }>(
      `SELECT id, email, password_hash, status, mfa_enabled, mfa_secret_encrypted, mfa_last_totp_step
       FROM users WHERE email = $1`,
      [email],
    );

    const user = userRes.rows[0];
    if (!user || !user.password_hash || user.status !== 'active') {
      throw new DomainError(HttpStatus.UNAUTHORIZED, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    const valid = await verifyPassword(input.password, user.password_hash);
    if (!valid) {
      await this.recordAuthAudit(null, null, 'auth.login_failed', { email });
      throw new DomainError(HttpStatus.UNAUTHORIZED, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    if (user.mfa_enabled && user.mfa_secret_encrypted) {
      if (!input.totpCode) {
        throw new DomainError(HttpStatus.UNAUTHORIZED, 'MFA_REQUIRED', 'Six-digit authenticator code required.');
      }
      const secret = decryptSecretField(user.mfa_secret_encrypted, getEnv().DATA_ENCRYPTION_KEY);
      const step = verifyTotpCodeStep(secret, input.totpCode);
      const lastStep = user.mfa_last_totp_step !== null ? Number(user.mfa_last_totp_step) : null;
      if (step === null || (lastStep !== null && step <= lastStep)) {
        throw new DomainError(HttpStatus.UNAUTHORIZED, 'MFA_INVALID', 'Invalid or already-used authenticator code.');
      }
      await this.database.query('UPDATE users SET mfa_last_totp_step = $1 WHERE id = $2', [step, user.id]);
    }

    let preferredTenantId: string | null = null;
    if (input.tenantSlug) {
      const tRes = await this.database.query<{ id: string }>(
        'SELECT id FROM tenants WHERE slug = $1',
        [input.tenantSlug],
      );
      preferredTenantId = tRes.rows[0]?.id ?? null;
    }

    const principal = await this.principalService.resolvePrincipal(user.id, preferredTenantId);
    await this.database.query('UPDATE users SET last_login_at = NOW() WHERE id = $1', [user.id]);
    const tokens = await this.issueSession(user.id, user.email, principal.activeTenantId, req);
    await this.recordAuthAudit(user.id, principal.activeTenantId, 'auth.login');
    return { tokens, principal };
  }

  @Public()
  @Post('refresh')
  async refresh(@Body() body: { refreshToken?: string }, @Req() req: Request) {
    if (!body?.refreshToken || typeof body.refreshToken !== 'string') {
      throw new DomainError(HttpStatus.BAD_REQUEST, 'MISSING_REFRESH_TOKEN', 'Refresh token required.');
    }
    const tokenHash = sha256Hex(body.refreshToken);
    const sessRes = await this.database.query<{
      id: string;
      user_id: string;
      active_tenant_id: string | null;
      expires_at: string;
      revoked_at: string | null;
    }>(
      'SELECT id, user_id, active_tenant_id, expires_at, revoked_at FROM auth_sessions WHERE refresh_token_hash = $1',
      [tokenHash],
    );
    const session = sessRes.rows[0];
    if (!session || session.revoked_at || new Date(session.expires_at).getTime() < Date.now()) {
      throw new DomainError(HttpStatus.UNAUTHORIZED, 'INVALID_REFRESH_TOKEN', 'Refresh token is expired or revoked.');
    }

    // Rotate refresh token atomically: only one concurrent refresh can claim the session.
    const revoked = await this.database.query<{ id: string }>(
      'UPDATE auth_sessions SET revoked_at = NOW() WHERE id = $1 AND revoked_at IS NULL RETURNING id',
      [session.id],
    );
    if (revoked.rows.length === 0) {
      throw new DomainError(HttpStatus.UNAUTHORIZED, 'INVALID_REFRESH_TOKEN', 'Refresh token has already been used.');
    }
    const principal = await this.principalService.resolvePrincipal(session.user_id, session.active_tenant_id);
    const tokens = await this.issueSession(principal.userId, principal.email, principal.activeTenantId, req);
    await this.recordAuthAudit(principal.userId, principal.activeTenantId, 'auth.session_refreshed');
    return { tokens, principal };
  }

  @ApiBearerAuth()
  @Post('logout')
  async logout(@Body() body: { refreshToken?: string }, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    if (body?.refreshToken) {
      await this.database.query(
        'UPDATE auth_sessions SET revoked_at = NOW() WHERE refresh_token_hash = $1 AND user_id = $2',
        [sha256Hex(body.refreshToken), principal.userId],
      );
    }
    await this.recordAuthAudit(principal.userId, principal.activeTenantId, 'auth.logout');
    return { status: 'logged_out' };
  }

  @ApiBearerAuth()
  @Get('me')
  me(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    return principal;
  }

  @ApiBearerAuth()
  @Post('switch-tenant')
  async switchTenant(
    @Body() body: unknown,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Req() req: Request,
  ) {
    const { tenantId } = switchTenantSchema.parse(body);
    const nextPrincipal = await this.principalService.resolvePrincipal(principal.userId, tenantId);
    const tokens = await this.issueSession(nextPrincipal.userId, nextPrincipal.email, nextPrincipal.activeTenantId, req);
    await this.recordAuthAudit(principal.userId, nextPrincipal.activeTenantId, 'auth.tenant_switched', { tenantId });
    return { tokens, principal: nextPrincipal };
  }

  @ApiBearerAuth()
  @Post('mfa/enroll')
  async enrollMfa(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const input = mfaEnrollSchema.parse(body);
    const env = getEnv();
    const userRes = await this.database.query<{
      password_hash: string | null;
      mfa_enabled: boolean;
      mfa_secret_encrypted: string | null;
      mfa_last_totp_step: string | null;
    }>(
      'SELECT password_hash, mfa_enabled, mfa_secret_encrypted, mfa_last_totp_step FROM users WHERE id = $1',
      [principal.userId],
    );
    const user = userRes.rows[0];
    if (!user?.password_hash || !(await verifyPassword(input.password, user.password_hash))) {
      throw new DomainError(HttpStatus.UNAUTHORIZED, 'INVALID_CREDENTIALS', 'Current password is required to change MFA.');
    }
    if (user.mfa_enabled && user.mfa_secret_encrypted) {
      if (!input.totpCode) {
        throw new DomainError(HttpStatus.UNAUTHORIZED, 'MFA_REQUIRED', 'Current authenticator code required.');
      }
      const currentSecret = decryptSecretField(user.mfa_secret_encrypted, env.DATA_ENCRYPTION_KEY);
      const step = verifyTotpCodeStep(currentSecret, input.totpCode);
      const lastStep = user.mfa_last_totp_step !== null ? Number(user.mfa_last_totp_step) : null;
      if (step === null || (lastStep !== null && step <= lastStep)) {
        throw new DomainError(HttpStatus.UNAUTHORIZED, 'MFA_INVALID', 'Invalid or already-used authenticator code.');
      }
      await this.database.query('UPDATE users SET mfa_last_totp_step = $1 WHERE id = $2', [step, principal.userId]);
    }

    const secret = generateTotpSecret();
    const encrypted = encryptSecretField(secret, env.DATA_ENCRYPTION_KEY);
    await this.database.query(
      'UPDATE users SET mfa_secret_encrypted = $1, mfa_enabled = FALSE, mfa_last_totp_step = NULL WHERE id = $2',
      [encrypted, principal.userId],
    );
    await this.recordAuthAudit(principal.userId, principal.activeTenantId, 'auth.mfa_enrollment_started');
    return {
      secret,
      otpauthUri: buildTotpUri(secret, principal.email, env.MFA_ISSUER),
    };
  }

  @ApiBearerAuth()
  @Post('mfa/verify')
  async verifyMfa(@Body() body: { code?: string }, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    if (!body?.code || !/^\d{6}$/.test(body.code)) {
      throw new DomainError(HttpStatus.BAD_REQUEST, 'INVALID_CODE', 'Six-digit TOTP code required.');
    }
    const res = await this.database.query<{
      mfa_secret_encrypted: string | null;
      mfa_last_totp_step: string | null;
    }>(
      'SELECT mfa_secret_encrypted, mfa_last_totp_step FROM users WHERE id = $1',
      [principal.userId],
    );
    const encrypted = res.rows[0]?.mfa_secret_encrypted;
    if (!encrypted) {
      throw new DomainError(HttpStatus.BAD_REQUEST, 'MFA_NOT_ENROLLED', 'Start MFA enrollment first.');
    }
    const secret = decryptSecretField(encrypted, getEnv().DATA_ENCRYPTION_KEY);
    const step = verifyTotpCodeStep(secret, body.code);
    const lastStep = res.rows[0]?.mfa_last_totp_step != null ? Number(res.rows[0]!.mfa_last_totp_step) : null;
    if (step === null || (lastStep !== null && step <= lastStep)) {
      throw new DomainError(HttpStatus.UNAUTHORIZED, 'MFA_INVALID', 'Invalid or already-used authenticator code.');
    }
    await this.database.query(
      'UPDATE users SET mfa_enabled = TRUE, mfa_last_totp_step = $1 WHERE id = $2',
      [step, principal.userId],
    );
    await this.recordAuthAudit(principal.userId, principal.activeTenantId, 'auth.mfa_enabled');
    return { mfaEnabled: true };
  }
}
