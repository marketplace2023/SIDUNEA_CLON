import type { Problem } from "@repo/contracts/common/problem";

export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    public readonly detail?: string,
    public readonly errors?: Problem["errors"],
    public readonly priceChanges?: Problem["priceChanges"],
  ) {
    super(detail ?? code);
  }
}
