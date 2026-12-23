import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuditService } from './common/audit.service';
import { AuthAndPermissionsGuard, AuthPrincipalService, TokenService } from './common/auth.guard';
import { DatabaseService } from './common/database.service';
import { EntitlementGuard } from './common/entitlement.guard';
import { AuthController } from './modules/auth.controller';
import { CareController } from './modules/care.controller';
import { DigitalMinistryController } from './modules/digital.controller';
import { FinanceController } from './modules/finance.controller';
import { HealthController } from './modules/health.controller';
import { OperationsController } from './modules/operations.controller';
import { PlatformController } from './modules/platform.controller';
import { PublicSiteController } from './modules/public.controller';

@Module({
  controllers: [
    HealthController,
    AuthController,
    PublicSiteController,
    PlatformController,
    OperationsController,
    FinanceController,
    CareController,
    DigitalMinistryController,
  ],
  providers: [
    DatabaseService,
    AuditService,
    TokenService,
    AuthPrincipalService,
    {
      provide: APP_GUARD,
      useClass: AuthAndPermissionsGuard,
    },
    {
      provide: APP_GUARD,
      useClass: EntitlementGuard,
    },
  ],
})
export class AppModule {}
