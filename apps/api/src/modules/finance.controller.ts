import { Body, Controller, Get, Headers, HttpStatus, Inject, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { sha256Hex, verifyWebhookToken } from '@church-connect/auth';
import type { AuthenticatedPrincipal } from '@church-connect/types';
import {
  createAccountSchema,
  createDonationSchema,
  createExpenseRequestSchema,
  createFundSchema,
  createJournalEntrySchema,
  decideExpenseSchema,
  formatMinorUnitsToMoney,
  mpesaStkRequestSchema,
  parseMoneyToMinorUnits,
  reverseJournalEntrySchema,
} from '@church-connect/validation';
import { AuditService } from '../common/audit.service';
import { CurrentPrincipal, Public, RequirePermissions } from '../common/auth.guard';
import { DatabaseService } from '../common/database.service';
import { RequireFeature } from '../common/entitlement.guard';
import { getEnv } from '../common/env';
import { DomainError } from '../common/errors';
import { serializeAccount, serializeFund } from '../common/serializers';

function requireTenantId(principal: AuthenticatedPrincipal): string {
  if (!principal.activeTenantId) {
    throw new DomainError(HttpStatus.BAD_REQUEST, 'NO_ACTIVE_TENANT', 'An active church tenant context is required.');
  }
  return principal.activeTenantId;
}

@ApiTags('finance')
@ApiBearerAuth()
@Controller('api/v1')
export class FinanceController {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  @Get('finance/summary')
  @RequirePermissions('finance:summary:read')
  async summary(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const byFund = await tx.query<{ name: string; code: string; currency: string; total: string }>(
        `SELECT f.name, f.code, f.currency, COALESCE(SUM(d.amount), 0)::text AS total
         FROM funds f
         LEFT JOIN donations d ON d.fund_id = f.id AND d.status = 'confirmed'
         GROUP BY f.id, f.name, f.code, f.currency
         ORDER BY f.name`,
      );
      const ledgerBalance = await tx.query<{ total_debit: string; total_credit: string }>(
        `SELECT COALESCE(SUM(jl.debit), 0)::text AS total_debit,
                COALESCE(SUM(jl.credit), 0)::text AS total_credit
         FROM journal_lines jl
         INNER JOIN journal_entries je ON je.id = jl.journal_entry_id AND je.status = 'posted'`,
      );
      const byCurrency = await tx.query<{
        currency: string;
        total_debit: string;
        total_credit: string;
      }>(
        `SELECT je.currency,
                COALESCE(SUM(jl.debit), 0)::text AS total_debit,
                COALESCE(SUM(jl.credit), 0)::text AS total_credit
         FROM journal_lines jl
         INNER JOIN journal_entries je ON je.id = jl.journal_entry_id AND je.status = 'posted'
         GROUP BY je.currency
         ORDER BY je.currency`,
      );
      const currencies = byCurrency.rows.map((r) => ({
        currency: r.currency.trim(),
        totalDebit: r.total_debit,
        totalCredit: r.total_credit,
        balanced: r.total_debit === r.total_credit,
      }));
      return {
        funds: byFund.rows.map((f) => ({ ...f, currency: String(f.currency).trim() })),
        postedDebitTotal: ledgerBalance.rows[0]?.total_debit ?? '0.00',
        postedCreditTotal: ledgerBalance.rows[0]?.total_credit ?? '0.00',
        balanced: currencies.every((c) => c.balanced),
        currencies,
        mpesaStatus: getEnv().MPESA_MODE,
      };
    });
  }

  @Get('finance/funds')
  @RequirePermissions('finance:summary:read')
  async listFunds(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query('SELECT * FROM funds ORDER BY name');
      return res.rows.map((r) => serializeFund(r as Record<string, any>));
    });
  }

  @Post('finance/funds')
  @RequirePermissions('giving:record')
  @RequireFeature('giving')
  async createFund(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createFundSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `INSERT INTO funds (tenant_id, name, code, restricted, currency, description)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [tenantId, input.name, input.code, input.restricted, input.currency, input.description ?? null],
      );
      return serializeFund(res.rows[0] as Record<string, any>);
    });
  }

  @Get('finance/accounts')
  @RequirePermissions('accounting:read')
  @RequireFeature('accounting')
  async listAccounts(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query('SELECT * FROM accounts ORDER BY account_code');
      return res.rows.map((r) => serializeAccount(r as Record<string, any>));
    });
  }

  @Post('finance/accounts')
  @RequirePermissions('accounting:journal:post')
  @RequireFeature('accounting')
  async createAccount(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createAccountSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `INSERT INTO accounts (tenant_id, account_code, name, account_type, currency)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [tenantId, input.accountCode, input.name, input.accountType, input.currency],
      );
      return serializeAccount(res.rows[0] as Record<string, any>);
    });
  }

  @Get('finance/journal-entries')
  @RequirePermissions('accounting:read')
  @RequireFeature('accounting')
  async listJournals(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `SELECT je.id, je.tenant_id, je.reference, je.description, je.currency, je.status, je.entry_date, je.reversal_of_id, je.created_at,
                COALESCE(SUM(jl.debit), 0)::text AS total_debit,
                COALESCE(SUM(jl.credit), 0)::text AS total_credit
         FROM journal_entries je
         LEFT JOIN journal_lines jl ON jl.journal_entry_id = je.id
         GROUP BY je.id
         ORDER BY je.entry_date DESC, je.created_at DESC
         LIMIT 100`,
      );
      return res.rows;
    });
  }

  @Post('finance/journal-entries')
  @RequirePermissions('accounting:journal:post')
  @RequireFeature('accounting')
  async createJournal(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createJournalEntrySchema.parse(body);
    const totalDebit = input.lines.reduce((acc, l) => acc + parseMoneyToMinorUnits(l.debit), 0n);
    const totalCredit = input.lines.reduce((acc, l) => acc + parseMoneyToMinorUnits(l.credit), 0n);

    return this.database.withTenant(tenantId, async (tx) => {
      const accountIds = Array.from(new Set(input.lines.map((l) => l.accountId)));
      const accountRes = await tx.query<{ id: string; currency: string; is_active: boolean }>(
        'SELECT id, currency, is_active FROM accounts WHERE id = ANY($1::uuid[])',
        [accountIds],
      );
      if (accountRes.rows.length !== accountIds.length) {
        throw new DomainError(
          HttpStatus.BAD_REQUEST,
          'INVALID_ACCOUNT',
          'One or more journal line accounts do not exist within this tenant.',
        );
      }
      for (const acc of accountRes.rows) {
        if (!acc.is_active) {
          throw new DomainError(HttpStatus.UNPROCESSABLE_ENTITY, 'ACCOUNT_INACTIVE', 'Journal accounts must be active.');
        }
        if (acc.currency.trim() !== input.currency) {
          throw new DomainError(
            HttpStatus.UNPROCESSABLE_ENTITY,
            'CURRENCY_MISMATCH',
            'All journal line accounts must use the same currency as the journal entry.',
          );
        }
      }
      const jeRes = await tx.query<{ id: string }>(
        `INSERT INTO journal_entries (tenant_id, reference, description, currency, entry_date, status, created_by_user_id)
         VALUES ($1, $2, $3, $4, $5, 'draft', $6) RETURNING id`,
        [tenantId, input.reference, input.description, input.currency, input.entryDate, principal.userId],
      );
      const jeId = jeRes.rows[0]!.id;

      for (const line of input.lines) {
        await tx.query(
          `INSERT INTO journal_lines (tenant_id, journal_entry_id, account_id, debit, credit, memo)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [tenantId, jeId, line.accountId, line.debit, line.credit, line.memo ?? null],
        );
      }

      if (input.postImmediately) {
        await tx.query("UPDATE journal_entries SET status = 'posted' WHERE id = $1", [jeId]);
      }

      await this.audit.record(tx, {
        tenantId,
        actorUserId: principal.userId,
        scope: 'tenant',
        action: input.postImmediately ? 'journal.posted' : 'journal.drafted',
        resourceType: 'journal_entry',
        resourceId: jeId,
        metadata: {
          reference: input.reference,
          totalDebit: formatMinorUnitsToMoney(totalDebit),
          totalCredit: formatMinorUnitsToMoney(totalCredit),
        },
      });

      return {
        id: jeId,
        reference: input.reference,
        status: input.postImmediately ? 'posted' : 'draft',
        totalDebit: formatMinorUnitsToMoney(totalDebit),
        totalCredit: formatMinorUnitsToMoney(totalCredit),
      };
    });
  }

  @Post('finance/journal-entries/:id/reverse')
  @RequirePermissions('accounting:journal:post')
  @RequireFeature('accounting')
  async reverseJournal(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const tenantId = requireTenantId(principal);
    const input = reverseJournalEntrySchema.parse(body);

    return this.database.withTenant(tenantId, async (tx) => {
      const origRes = await tx.query<{
        id: string;
        reference: string;
        description: string;
        currency: string;
        status: string;
        entry_date: string;
      }>('SELECT id, reference, description, currency, status, entry_date::text AS entry_date FROM journal_entries WHERE id = $1', [id]);
      const orig = origRes.rows[0];
      if (!orig) {
        throw new DomainError(HttpStatus.NOT_FOUND, 'JOURNAL_NOT_FOUND', 'Journal entry not found.');
      }
      if (orig.status !== 'posted') {
        throw new DomainError(HttpStatus.UNPROCESSABLE_ENTITY, 'JOURNAL_NOT_POSTED', 'Only posted journal entries can be reversed.');
      }

      const lines = await tx.query<{
        account_id: string;
        debit: string;
        credit: string;
        memo: string | null;
      }>('SELECT account_id, debit::text, credit::text, memo FROM journal_lines WHERE journal_entry_id = $1', [id]);

      // Mark original as reversed (allowed by DB trigger)
      await tx.query("UPDATE journal_entries SET status = 'reversed' WHERE id = $1", [id]);

      const reversalRef = `${orig.reference}-REV`;
      const revDate = input.entryDate ?? new Date().toISOString().slice(0, 10);
      const revRes = await tx.query<{ id: string }>(
        `INSERT INTO journal_entries (tenant_id, reference, description, currency, entry_date, status, reversal_of_id, created_by_user_id)
         VALUES ($1, $2, $3, $4, $5, 'draft', $6, $7) RETURNING id`,
        [
          tenantId,
          reversalRef,
          `Reversal of ${orig.reference}: ${input.reason}`,
          orig.currency.trim(),
          revDate,
          orig.id,
          principal.userId,
        ],
      );
      const revId = revRes.rows[0]!.id;

      for (const l of lines.rows) {
        // Flip debit and credit
        await tx.query(
          `INSERT INTO journal_lines (tenant_id, journal_entry_id, account_id, debit, credit, memo)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [tenantId, revId, l.account_id, l.credit, l.debit, l.memo ?? `Reversal: ${orig.reference}`],
        );
      }

      await tx.query("UPDATE journal_entries SET status = 'posted' WHERE id = $1", [revId]);
      await this.audit.record(tx, {
        tenantId,
        actorUserId: principal.userId,
        scope: 'tenant',
        action: 'journal.reversed',
        resourceType: 'journal_entry',
        resourceId: revId,
        metadata: { reversedEntryId: orig.id, reason: input.reason },
      });

      return { originalId: orig.id, reversalEntryId: revId, reference: reversalRef, status: 'posted' };
    });
  }

  @Get('finance/expenses')
  @RequirePermissions('accounting:read')
  @RequireFeature('accounting')
  async listExpenses(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query('SELECT * FROM expense_requests ORDER BY created_at DESC LIMIT 100');
      return res.rows;
    });
  }

  @Post('finance/expenses')
  @RequirePermissions('accounting:read')
  @RequireFeature('accounting')
  async createExpense(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createExpenseRequestSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `INSERT INTO expense_requests (tenant_id, requested_by_user_id, account_id, description, amount, currency, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'pending') RETURNING *`,
        [tenantId, principal.userId, input.accountId ?? null, input.description, input.amount, input.currency],
      );
      await this.audit.record(tx, {
        tenantId,
        actorUserId: principal.userId,
        scope: 'tenant',
        action: 'expense.requested',
        resourceType: 'expense_request',
        resourceId: res.rows[0]!.id,
      });
      return res.rows[0];
    });
  }

  @Post('finance/expenses/:id/decision')
  @RequirePermissions('expenses:approve')
  @RequireFeature('accounting')
  async decideExpense(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const tenantId = requireTenantId(principal);
    const input = decideExpenseSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const expRes = await tx.query<{ id: string; requested_by_user_id: string | null; status: string }>(
        'SELECT id, requested_by_user_id, status FROM expense_requests WHERE id = $1',
        [id],
      );
      const expense = expRes.rows[0];
      if (!expense) {
        throw new DomainError(HttpStatus.NOT_FOUND, 'EXPENSE_NOT_FOUND', 'Expense request not found.');
      }
      if (expense.status !== 'pending') {
        throw new DomainError(HttpStatus.CONFLICT, 'EXPENSE_ALREADY_DECIDED', 'Expense request is no longer pending.');
      }
      // Separation of duties: prevent self-approval
      if (expense.requested_by_user_id === principal.userId) {
        throw new DomainError(
          HttpStatus.FORBIDDEN,
          'SELF_APPROVAL_FORBIDDEN',
          'Requesters cannot approve or reject their own expense request.',
        );
      }

      const updated = await tx.query(
        "UPDATE expense_requests SET status = $1 WHERE id = $2 AND status = 'pending' RETURNING *",
        [input.decision, id],
      );
      if (!updated.rows[0]) {
        throw new DomainError(HttpStatus.CONFLICT, 'EXPENSE_ALREADY_DECIDED', 'Expense request is no longer pending.');
      }
      await tx.query(
        'INSERT INTO expense_approvals (tenant_id, expense_id, approver_user_id, decision, comment) VALUES ($1, $2, $3, $4, $5)',
        [tenantId, id, principal.userId, input.decision, input.comment ?? null],
      );
      await this.audit.record(tx, {
        tenantId,
        actorUserId: principal.userId,
        scope: 'tenant',
        action: `expense.${input.decision}`,
        resourceType: 'expense_request',
        resourceId: id,
      });
      return updated.rows[0];
    });
  }

  @Get('finance/donations')
  @RequirePermissions('giving:individual:read')
  @RequireFeature('giving')
  async listDonations(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        'SELECT id, tenant_id, fund_id, member_id, amount, currency, channel, status, reference, donated_at FROM donations ORDER BY donated_at DESC LIMIT 100',
      );
      return res.rows.map((r) => ({
        id: r.id,
        tenantId: r.tenant_id,
        fundId: r.fund_id,
        memberId: r.member_id,
        amount: { amount: String(r.amount), currency: String(r.currency).trim() },
        channel: r.channel,
        status: r.status,
        reference: r.reference,
        donatedAt: r.donated_at,
      }));
    });
  }

  @Post('finance/donations')
  @RequirePermissions('giving:record')
  @RequireFeature('giving')
  async createDonation(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createDonationSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const fundRes = await tx.query<{ currency: string; is_active: boolean }>(
        'SELECT currency, is_active FROM funds WHERE id = $1',
        [input.fundId],
      );
      const fund = fundRes.rows[0];
      if (!fund || !fund.is_active) {
        throw new DomainError(HttpStatus.BAD_REQUEST, 'INVALID_FUND', 'Donation fund does not exist or is inactive.');
      }
      if (fund.currency.trim() !== input.currency) {
        throw new DomainError(
          HttpStatus.UNPROCESSABLE_ENTITY,
          'CURRENCY_MISMATCH',
          'Donation currency must match the selected fund currency.',
        );
      }
      const res = await tx.query<{ id: string }>(
        `INSERT INTO donations (tenant_id, fund_id, member_id, amount, currency, channel, reference, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'confirmed') RETURNING *`,
        [tenantId, input.fundId, input.memberId ?? null, input.amount, input.currency, input.channel, input.reference],
      );
      await this.audit.record(tx, {
        tenantId,
        actorUserId: principal.userId,
        scope: 'tenant',
        action: 'donation.recorded',
        resourceType: 'donation',
        resourceId: res.rows[0]!.id,
        metadata: { amount: input.amount, currency: input.currency, channel: input.channel },
      });
      return res.rows[0];
    });
  }

  @Post('payments/mpesa/stk-push')
  @RequirePermissions('giving:record')
  async initiateStkPush(@Body() body: unknown) {
    const input = mpesaStkRequestSchema.parse(body);
    const env = getEnv();
    if (env.MPESA_MODE === 'disabled') {
      throw new DomainError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'PENDING_CONFIGURATION',
        'Safaricom Daraja M-Pesa integration is not yet configured. Supply sandbox or production credentials to enable STK Push.',
        { mode: env.MPESA_MODE, accountReference: input.accountReference },
      );
    }
    return {
      status: 'pending_configuration',
      mode: env.MPESA_MODE,
      message: 'Daraja HTTP dispatch activates once paybill/till credentials and callback URL verification are finalized.',
    };
  }

  @Public()
  @Post('payments/mpesa/callback')
  async mpesaCallback(
    @Body() payload: Record<string, unknown>,
    @Headers('x-callback-token') callbackToken?: string,
  ) {
    const env = getEnv();
    if (!env.MPESA_CALLBACK_TOKEN || !verifyWebhookToken(env.MPESA_CALLBACK_TOKEN, callbackToken)) {
      throw new DomainError(HttpStatus.UNAUTHORIZED, 'INVALID_CALLBACK_SIGNATURE', 'Callback verification failed.');
    }
    const externalRef = String(
      (payload.CheckoutRequestID as string | undefined) ??
        (payload.TransID as string | undefined) ??
        '',
    ).trim();
    if (!externalRef) {
      throw new DomainError(HttpStatus.BAD_REQUEST, 'MISSING_REFERENCE', 'Provider reference is required.');
    }

    const payloadHash = sha256Hex(JSON.stringify(payload));
    const inserted = await this.database.withProvider((tx) =>
      tx.query<{ id: string }>(
        `INSERT INTO payment_callbacks (provider, external_reference, payload_hash, verified, processing_status)
         VALUES ('mpesa_daraja', $1, $2, TRUE, 'processed')
         ON CONFLICT (provider, external_reference) DO NOTHING
         RETURNING id`,
        [externalRef, payloadHash],
      ),
    );
    if (inserted.rows.length === 0) {
      return { status: 'duplicate_ignored', externalReference: externalRef };
    }
    return { status: 'accepted', id: inserted.rows[0]!.id, externalReference: externalRef };
  }
}
