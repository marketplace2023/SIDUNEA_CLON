export interface Membership {
  id: string;
  organization_id: string;
  trade_name: string;
  kind: string;
  org_status: string;
  recinto_id: string | null;
  role_code: string;
  requires_mfa: boolean;
  valid_until: Date | string | null;
}

export function activeMemberships(
  memberships: Membership[],
  organizationId: string | null,
  recintoId: string | null,
) {
  return memberships.filter(
    (member) =>
      member.organization_id === organizationId &&
      (!member.recinto_id || member.recinto_id === recintoId),
  );
}
