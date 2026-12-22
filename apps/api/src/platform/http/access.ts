import { SetMetadata } from "@nestjs/common";

export type AccessPolicy =
  | { type: "public" | "session" | "partial" }
  | { type: "permission" | "platform"; permission: string };

export const ACCESS = Symbol("access");
export const RECENT_MFA = Symbol("recent-mfa");
export const ALLOW_SUSPENDED = Symbol("allow-suspended");

export const Public = () =>
  SetMetadata(ACCESS, { type: "public" } satisfies AccessPolicy);
export const SessionOnly = () =>
  SetMetadata(ACCESS, { type: "session" } satisfies AccessPolicy);
export const PartialSession = () =>
  SetMetadata(ACCESS, { type: "partial" } satisfies AccessPolicy);
export const Requires = (permission: string) =>
  SetMetadata(ACCESS, {
    type: "permission",
    permission,
  } satisfies AccessPolicy);
export const PlatformMode = (permission: string) =>
  SetMetadata(ACCESS, { type: "platform", permission } satisfies AccessPolicy);
export const RecentMfa = () => SetMetadata(RECENT_MFA, true);
export const AllowSuspended = () => SetMetadata(ALLOW_SUSPENDED, true);
