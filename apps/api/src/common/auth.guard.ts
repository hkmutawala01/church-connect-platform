import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
  SetMetadata,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { createRemoteJWKSet, jwtVerify, SignJWT } from 'jose';
import type { AuthenticatedPrincipal, AuthMembership } from '@church-connect/types';
import { getRoleTemplate, hasPermission } from '@church-connect/permissions';
import { DatabaseService } from './database.service';
import { getEnv } from './env';
import { DomainError } from './errors';

export const IS_PUBLIC_KEY = 'cc_is_public';
export const REQUIRED_PERMS_KEY = 'cc_required_perms';
export const REQUIRE_PLATFORM_KEY = 'cc_require_platform';

export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
export const RequirePermissions = (...permissions: string[]) => SetMetadata(REQUIRED_PERMS_KEY, permissions);
export const RequirePlatformOperator = () => SetMetadata(REQUIRE_PLATFORM_KEY, true);

export interface RequestWithPrincipal extends Request {
  principal?: AuthenticatedPrincipal;
}

export const CurrentPrincipal = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthenticatedPrincipal => {
  const req = ctx.switchToHttp().getRequest<RequestWithPrincipal>();
  if (!req.principal) {
    throw new DomainError(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', 'Authentication is required.');
  }
  return req.principal;
});

@Injectable()
export class TokenService {
  private readonly secretKey: Uint8Array;
  private jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

  constructor() {
    this.secretKey = new TextEncoder().encode(getEnv().JWT_SECRET);
  }

  async signAccessToken(payload: { sub: string; email: string; tenantId: string | null }): Promise<string> {
    const env = getEnv();
    return new SignJWT({ email: payload.email, tid: payload.tenantId })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(payload.sub)
      .setIssuedAt()
      .setIssuer('church-connect-api')
      .setAudience('church-connect-clients')
      .setExpirationTime(`${env.JWT_ACCESS_TTL_SECONDS}s`)
      .sign(this.secretKey);
  }

  async verifyAccessToken(token: string): Promise<{ sub: string; email?: string; tid?: string | null }> {
    const env = getEnv();
    if (env.AUTH_MODE === 'oidc' && env.OIDC_ISSUER_URL) {
      if (!this.jwks) {
        this.jwks = createRemoteJWKSet(new URL(`${env.OIDC_ISSUER_URL.replace(/\/$/, '')}/protocol/openid-connect/certs`));
      }
      const { payload } = await jwtVerify(token, this.jwks, {
        issuer: env.OIDC_ISSUER_URL,
        audience: env.OIDC_AUDIENCE,
      });
      if (!payload.sub) {
        throw new Error('Missing subject claim.');
      }
      return {
        sub: payload.sub,
        email: typeof payload.email === 'string' ? payload.email : undefined,
        tid: null,
      };
    }

    const { payload } = await jwtVerify(token, this.secretKey, {
      issuer: 'church-connect-api',
      audience: 'church-connect-clients',
    });
    if (!payload.sub) {
      throw new Error('Missing subject claim.');
    }
    return {
      sub: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : undefined,
      tid: typeof payload.tid === 'string' ? payload.tid : null,
    };
  }
}

@Injectable()
export class AuthPrincipalService {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  async resolvePrincipal(userId: string, preferredTenantId?: string | null): Promise<AuthenticatedPrincipal> {
    const userRes = await this.database.query<{
      id: string;
      email: string;
      is_platform_operator: boolean;
      mfa_enabled: boolean;
      status: string;
      first_name: string | null;
      last_name: string | null;
    }>(
      `SELECT u.id, u.email, u.is_platform_operator, u.mfa_enabled, u.status,
              p.first_name, p.last_name
       FROM users u
       LEFT JOIN user_profiles p ON p.user_id = u.id
       WHERE u.id = $1`,
      [userId],
    );
    const user = userRes.rows[0];
    if (!user || user.status !== 'active') {
      throw new DomainError(HttpStatus.UNAUTHORIZED, 'ACCOUNT_INACTIVE', 'User account is missing or inactive.');
    }

    // Load active memberships inside narrowly scoped auth_lookup RLS context
    const memRes = await this.database.withAuthLookup(userId, (tx) =>
      tx.query<{
        tenant_id: string;
        tenant_name: string;
        tenant_slug: string;
        tenant_status: string;
        role_id: string;
        role_slug: string;
        role_name: string;
        branch_id: string | null;
        status: 'active' | 'invited' | 'suspended';
      }>(
        `SELECT tm.tenant_id, t.name AS tenant_name, t.slug AS tenant_slug, t.status AS tenant_status,
                tm.role_id, r.slug AS role_slug, r.name AS role_name, tm.branch_id, tm.status
         FROM tenant_memberships tm
         INNER JOIN tenants t ON t.id = tm.tenant_id
         INNER JOIN roles r ON r.id = tm.role_id
         WHERE tm.user_id = $1 AND tm.status = 'active' AND t.status IN ('active', 'pending')`,
        [userId],
      ),
    );

    const memberships: AuthMembership[] = [];
    for (const row of memRes.rows) {
      const permRes = await this.database.query<{ key: string }>(
        `SELECT p.key
         FROM role_permissions rp
         INNER JOIN permissions p ON p.id = rp.permission_id
         WHERE rp.role_id = $1`,
        [row.role_id],
      );
      memberships.push({
        tenantId: row.tenant_id,
        tenantName: row.tenant_name,
        tenantSlug: row.tenant_slug,
        roleSlug: row.role_slug,
        roleName: row.role_name,
        branchId: row.branch_id,
        status: row.status,
        permissions: permRes.rows.map((p) => p.key),
      });
    }

    // Derive active tenant strictly from verified memberships (never trust unverified client tenant id)
    let activeMembership: AuthMembership | undefined;
    if (preferredTenantId) {
      activeMembership = memberships.find((m) => m.tenantId === preferredTenantId);
      if (!activeMembership && !user.is_platform_operator) {
        throw new DomainError(
          HttpStatus.FORBIDDEN,
          'TENANT_ACCESS_DENIED',
          'Authenticated user does not hold an active membership in the requested church tenant.',
        );
      }
    } else {
      activeMembership = memberships[0];
    }

    const permissions = new Set<string>(activeMembership?.permissions ?? []);
    if (user.is_platform_operator) {
      const platformTemplate = getRoleTemplate('platform_admin');
      for (const perm of platformTemplate?.permissions ?? []) {
        permissions.add(perm);
      }
    }

    return {
      userId: user.id,
      email: user.email,
      firstName: user.first_name ?? '',
      lastName: user.last_name ?? '',
      isPlatformOperator: user.is_platform_operator,
      mfaEnabled: user.mfa_enabled,
      activeTenantId: activeMembership?.tenantId ?? null,
      activeTenantSlug: activeMembership?.tenantSlug ?? null,
      activeRoleSlug: activeMembership?.roleSlug ?? null,
      activeBranchId: activeMembership?.branchId ?? null,
      permissions: Array.from(permissions),
      memberships,
    };
  }
}

@Injectable()
export class AuthAndPermissionsGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(TokenService) private readonly tokenService: TokenService,
    @Inject(AuthPrincipalService) private readonly principalService: AuthPrincipalService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const req = context.switchToHttp().getRequest<RequestWithPrincipal>();
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new DomainError(HttpStatus.UNAUTHORIZED, 'MISSING_TOKEN', 'Bearer access token required.');
    }

    const rawToken = authHeader.slice('Bearer '.length).trim();
    let claims: { sub: string; email?: string; tid?: string | null };
    try {
      claims = await this.tokenService.verifyAccessToken(rawToken);
    } catch {
      throw new DomainError(HttpStatus.UNAUTHORIZED, 'INVALID_TOKEN', 'Access token is invalid or expired.');
    }

    const headerTenantId = typeof req.headers['x-tenant-id'] === 'string' ? req.headers['x-tenant-id'].trim() : undefined;
    const preferredTenantId = headerTenantId || claims.tid || null;

    const principal = await this.principalService.resolvePrincipal(claims.sub, preferredTenantId);
    req.principal = principal;

    const requirePlatform = this.reflector.getAllAndOverride<boolean>(REQUIRE_PLATFORM_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (requirePlatform && !principal.isPlatformOperator) {
      throw new DomainError(HttpStatus.FORBIDDEN, 'PLATFORM_ONLY', 'Platform operator privilege required.');
    }

    const requiredPerms =
      this.reflector.getAllAndOverride<string[]>(REQUIRED_PERMS_KEY, [context.getHandler(), context.getClass()]) ?? [];

    for (const permission of requiredPerms) {
      const ok = hasPermission(
        {
          userId: principal.userId,
          isPlatformOperator: principal.isPlatformOperator,
          activeTenantId: principal.activeTenantId,
          activeBranchId: principal.activeBranchId,
          permissions: principal.permissions,
        },
        {
          permission,
          resourceTenantId: permission.startsWith('platform:') ? null : principal.activeTenantId,
        },
      );
      if (!ok) {
        throw new DomainError(
          HttpStatus.FORBIDDEN,
          'FORBIDDEN_PERMISSION',
          `Missing required permission: ${permission}`,
        );
      }
    }

    return true;
  }
}
