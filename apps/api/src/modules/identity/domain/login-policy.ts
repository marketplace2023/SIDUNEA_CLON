export function limitReached(counts: {
  login_and_ip: number;
  login_only: number;
  ip_only: number;
}) {
  return (
    counts.login_and_ip >= 5 || counts.login_only >= 20 || counts.ip_only >= 50
  );
}
