import type { CheckResult, RejectionReason } from '@photo-validator/shared';

export interface Rejection {
  reason: RejectionReason;
  detail: string;
}

/** A validator either passes (rejection = null) or names the reason it failed. */
export interface ValidatorOutcome<Extra = Record<string, never>> {
  check: CheckResult;
  rejection: Rejection | null;
  extra: Extra;
}

export function pass<Extra>(
  check: Omit<CheckResult, 'passed'>,
  extra: Extra,
): ValidatorOutcome<Extra> {
  return { check: { ...check, passed: true }, rejection: null, extra };
}

export function fail<Extra>(
  check: Omit<CheckResult, 'passed'>,
  rejection: Rejection,
  extra: Extra,
): ValidatorOutcome<Extra> {
  return { check: { ...check, passed: false }, rejection, extra };
}
