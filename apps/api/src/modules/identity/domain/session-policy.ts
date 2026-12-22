import type { NextStep } from "@repo/contracts/identity/auth";

export function sessionNext(state: {
  mustChange: boolean;
  needsMfa: boolean;
  configured: boolean;
  verifiedAt: Date | null;
}): NextStep {
  if (state.mustChange) return "change_password";
  if (state.needsMfa && !state.configured) return "mfa_setup";
  if (state.needsMfa && !state.verifiedAt) return "mfa_verify";
  return "app";
}
