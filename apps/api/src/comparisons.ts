import { custodyComparisons } from "./modules/agd-core/index.js";
import { transferComparisons } from "./modules/tos/index.js";
import { financeComparisons } from "./modules/erp-core/index.js";
import { sealComparisons } from "./modules/audit-support/index.js";
export const nightlyDefinitions = [
  ...custodyComparisons,
  ...transferComparisons,
  ...financeComparisons,
  ...sealComparisons,
];
