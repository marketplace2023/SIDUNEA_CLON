const modules = {
  identity: [],
  "audit-support": ["identity"],
  documents: ["identity", "audit-support"],
  messaging: ["identity", "audit-support"],
  "local-observations": ["identity", "audit-support", "documents"],
  marketplace: ["identity", "audit-support", "documents", "local-observations"],
  lms: ["identity", "audit-support", "documents", "local-observations"],
  wms: [
    "identity",
    "audit-support",
    "documents",
    "local-observations",
    "marketplace",
    "lms",
  ],
  "agd-core": [
    "identity",
    "audit-support",
    "documents",
    "local-observations",
    "marketplace",
    "lms",
    "wms",
  ],
};
const firstLevels = Object.keys(modules);
for (const module of ["agd-titles", "customs", "tax-compliance", "tos"]) {
  modules[module] =
    module === "tax-compliance" ? [...firstLevels, "customs"] : firstLevels;
}
modules["erp-core"] = Object.keys(modules);
modules.payments = Object.keys(modules);
modules["agd-release"] = Object.keys(modules);
const folder = "(?:^|/)modules/";

module.exports = {
  forbidden: [
    { name: "no-cycles", severity: "error", from: {}, to: { circular: true } },
    {
      name: "platform-to-module",
      severity: "error",
      from: { path: "(?:^|/)platform/" },
      to: { path: folder },
    },
    {
      name: "domain-infra",
      severity: "error",
      from: { path: "(?:^|/)modules/[^/]+/domain/" },
      to: { path: "(?:^|/)(?:@nestjs/|drizzle-orm(?:/|$)|pg(?:/|$))" },
    },
    {
      name: "no-unresolved-source",
      severity: "error",
      from: { path: "^src/" },
      to: { couldNotResolve: true },
    },
    ...Object.entries(modules).flatMap(([name, allowed]) => [
      {
        name: "use-index-" + name,
        severity: "error",
        from: { path: folder, pathNot: folder + name + "/" },
        to: {
          path: folder + name + "/",
          pathNot: folder + name + "/index\\.ts$",
        },
      },
      {
        name: "level-" + name,
        severity: "error",
        from: { path: folder + name + "/" },
        to: {
          path: folder,
          pathNot: folder + "(?:" + [name, ...allowed].join("|") + ")/",
        },
      },
    ]),
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    tsConfig: { fileName: "tsconfig.json" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "node", "default", "types"],
    },
  },
};
