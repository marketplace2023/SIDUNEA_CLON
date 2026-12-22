// Keep this catalog aligned with the identity seed. Membership selection is scoped by the caller.
export const roleHomes = {
  comprador: {
    id: "PR-001",
    name: "Comprador, importador o exportador",
    path: "/app/compras",
    scope: "organizacion",
  },
  depositante: {
    id: "PR-002",
    name: "Depositante o consignatario",
    path: "/app/depositos",
    scope: "organizacion",
  },
  vendedor: {
    id: "PR-003",
    name: "Vendedor o prestador",
    path: "/app/ventas",
    scope: "organizacion",
  },
  transportista: {
    id: "PR-004",
    name: "Transportista",
    path: "/app/transporte",
    scope: "organizacion",
  },
  agente_aduanal: {
    id: "PR-005",
    name: "Agente aduanal",
    path: "/app/aduanas",
    scope: "organizacion",
  },
  operador_logistico: {
    id: "PR-006",
    name: "Operador logístico",
    path: "/app/logistica",
    scope: "organizacion",
  },
  acreedor: {
    id: "PR-007",
    name: "Acreedor prendario autorizado",
    path: "/app/garantias",
    scope: "organizacion",
  },
  alumno: {
    id: "PR-008",
    name: "Alumno",
    path: "/app/aprendizaje",
    scope: "organizacion",
  },
  instructor: {
    id: "PR-009",
    name: "Instructor",
    path: "/app/instructor",
    scope: "organizacion",
  },
  academia: {
    id: "PR-010",
    name: "Academia",
    path: "/app/academia",
    scope: "organizacion",
  },
  agd_gerente: {
    id: "PR-011",
    name: "Gerente AGD",
    path: "/app/agd/gerencia",
    scope: "organizacion",
  },
  agd_operaciones: {
    id: "PR-012",
    name: "Jefe de operaciones AGD",
    path: "/app/agd/operaciones",
    scope: "recinto",
  },
  agd_recepcion: {
    id: "PR-013",
    name: "Recepcionista AGD",
    path: "/app/agd/recepcion",
    scope: "recinto",
  },
  agd_custodio: {
    id: "PR-014",
    name: "Custodio AGD",
    path: "/app/agd/custodia",
    scope: "recinto",
  },
  agd_certificados: {
    id: "PR-015",
    name: "Oficial de certificados AGD",
    path: "/app/agd/titulos",
    scope: "organizacion",
  },
  agd_juridico: {
    id: "PR-016",
    name: "Jurídico y cumplimiento AGD",
    path: "/app/agd/juridico",
    scope: "organizacion",
  },
  agd_comercial: {
    id: "PR-017",
    name: "Comercial AGD",
    path: "/app/agd/comercial",
    scope: "organizacion",
  },
  finanzas: {
    id: "PR-018",
    name: "Caja y finanzas AGD o prestador",
    path: "/app/agd/finanzas",
    scope: "organizacion",
  },
  agd_despacho: {
    id: "PR-019",
    name: "Despacho AGD",
    path: "/app/agd/despacho",
    scope: "recinto",
  },
  agd_puerta: {
    id: "PR-020",
    name: "Vigilancia y puerta AGD",
    path: "/app/agd/gate",
    scope: "recinto",
  },
  agd_auditor: {
    id: "PR-021",
    name: "Auditor AGD",
    path: "/app/agd/auditoria",
    scope: "organizacion",
  },
  agd_hse: {
    id: "PR-022",
    name: "Mantenimiento y HSE AGD",
    path: "/app/agd/hse",
    scope: "recinto",
  },
  tos_planificador: {
    id: "PR-023",
    name: "Planificador TOS",
    path: "/app/tos/plan",
    scope: "recinto",
  },
  tos_patio: {
    id: "PR-024",
    name: "Operador de patio TOS",
    path: "/app/tos/patio",
    scope: "recinto",
  },
  tos_puerta: {
    id: "PR-025",
    name: "Operador de puerta TOS",
    path: "/app/tos/gate",
    scope: "recinto",
  },
  wms_supervisor: {
    id: "PR-026",
    name: "Supervisor WMS",
    path: "/app/wms/supervisor",
    scope: "recinto",
  },
  wms_operario: {
    id: "PR-027",
    name: "Operario WMS",
    path: "/app/wms/operacion",
    scope: "recinto",
  },
  aduana_coordinador: {
    id: "PR-028",
    name: "Coordinador aduanero",
    path: "/app/aduanas/coordinacion",
    scope: "organizacion",
  },
  erp_contador: {
    id: "PR-029",
    name: "Contador ERP",
    path: "/app/erp/contabilidad",
    scope: "organizacion",
  },
  org_admin: {
    id: "PR-030",
    name: "Administrador de organización",
    path: "/app/organizacion",
    scope: "organizacion",
  },
  moderador: {
    id: "PR-031",
    name: "Moderador del marketplace",
    path: "/app/moderacion",
    scope: "plataforma",
  },
  soporte: {
    id: "PR-032",
    name: "Soporte",
    path: "/app/soporte",
    scope: "plataforma",
  },
  ti: {
    id: "PR-033",
    name: "Administrador técnico",
    path: "/app/ti",
    scope: "plataforma",
  },
  superadmin: {
    id: "PR-034",
    name: "Superadministrador",
    path: "/app/administracion",
    scope: "plataforma",
  },
  revisor_documental: {
    id: "PR-035",
    name: "Revisor documental autorizado",
    path: "/app/revision-documental",
    scope: "organizacion",
  },
  naviera: {
    id: "PR-036",
    name: "Naviera, aerolínea o porteador",
    path: "/app/manifiestos",
    scope: "organizacion",
  },
  riesgo_aduanero: {
    id: "PR-037",
    name: "Administrador de riesgo aduanero",
    path: "/app/aduanas/selectividad",
    scope: "organizacion",
  },
  reconocedor: {
    id: "PR-038",
    name: "Reconocedor aduanero",
    path: "/app/aduanas/reconocimientos",
    scope: "organizacion",
  },
  resguardo: {
    id: "PR-039",
    name: "Resguardo aduanero",
    path: "/app/aduanas/resguardo",
    scope: "recinto",
  },
} as const;
export type RoleCode = keyof typeof roleHomes;
export function isRole(value: string): value is RoleCode {
  return Object.hasOwn(roleHomes, value);
}
export function roleHome(roles: ReadonlySet<string>, hasOrg: boolean) {
  const priority: RoleCode[] = [
    "erp_contador",
    "agente_aduanal",
    "naviera",
    "riesgo_aduanero",
    "reconocedor",
    "resguardo",
    "aduana_coordinador",
    "agd_gerente",
    "agd_operaciones",
    "agd_juridico",
    "agd_comercial",
    "agd_recepcion",
    "agd_puerta",
    "agd_despacho",
    "wms_operario",
    "wms_supervisor",
    "depositante",
    "finanzas",
    "superadmin",
    "ti",
    "moderador",
    "soporte",
    "vendedor",
    "org_admin",
  ];
  const role = [...priority, ...Object.keys(roleHomes).filter(isRole)].find(
    (code) => roles.has(code),
  );
  return role
    ? roleHomes[role].path
    : hasOrg
      ? "/app/organizacion"
      : "/app/overview";
}
