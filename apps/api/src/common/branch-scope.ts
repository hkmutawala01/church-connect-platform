import { HttpStatus } from '@nestjs/common';
import type { AuthenticatedPrincipal } from '@church-connect/types';
import { DomainError } from './errors';

/**
 * Branch ABAC helpers.
 * A membership pinned to a branch (`activeBranchId`) may only read/write records
 * belonging to that branch. Tenant-wide rows (branch_id NULL) remain visible for
 * shared catalogue resources (services, ministries, groups, events) but are not
 * implicitly writable/accessible for strictly branch-owned people records.
 */
export function branchScopeId(principal: AuthenticatedPrincipal): string | null {
  return principal.activeBranchId ?? null;
}

export function enforceBranchWrite(
  principal: AuthenticatedPrincipal,
  requestedBranchId: string | null | undefined,
): string | null {
  const pinned = branchScopeId(principal);
  if (!pinned) {
    return requestedBranchId ?? null;
  }
  if (requestedBranchId && requestedBranchId !== pinned) {
    throw new DomainError(
      HttpStatus.FORBIDDEN,
      'BRANCH_SCOPE_VIOLATION',
      'Your account is restricted to a single branch and cannot act on another branch.',
    );
  }
  return pinned;
}

export function assertRecordBranch(
  principal: AuthenticatedPrincipal,
  recordBranchId: string | null | undefined,
): void {
  const pinned = branchScopeId(principal);
  if (pinned && recordBranchId !== pinned) {
    throw new DomainError(
      HttpStatus.FORBIDDEN,
      'BRANCH_SCOPE_VIOLATION',
      'This record belongs to a different branch than your assigned branch.',
    );
  }
}
