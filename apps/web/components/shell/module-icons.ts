import * as I from "@repo/ui/components/portal-icons";

export const moduleIcons: Record<string, typeof I.IconHome> = {
  overview: I.IconHome,
  paneles: I.IconLayoutDashboard,
  compras: I.IconShoppingBag,
  carrito: I.IconShoppingCart,
  favoritos: I.IconHeart,
  ventas: I.IconReceipt,
  organizacion: I.IconBuilding,
  aprendizaje: I.IconSchool,
  documentos: I.IconFolder,
  notificaciones: I.IconBell,
  soporte: I.IconLifebuoy,
  configuracion: I.IconSettings,
  aduanas: I.IconShieldCheck,
  manifiestos: I.IconShip,
  "aduanas/selectividad": I.IconRoute,
  "aduanas/regimenes": I.IconStack2,
  mensajes: I.IconMail,
  transporte: I.IconTruck,
  transferencias: I.IconRoute,
  erp: I.IconCoins,
  incidentes: I.IconAlertTriangle,
  administracion: I.IconUsers,
  ti: I.IconActivity,
};

/** Ícono del módulo a partir de la ruta relativa a /app (p. ej. "tos/gate"). */
export function moduleIcon(path: string) {
  return (
    moduleIcons[path] ??
    moduleIcons[path.split("/")[0] ?? ""] ??
    (path.startsWith("tos")
      ? I.IconShip
      : path.startsWith("wms")
        ? I.IconBuildingWarehouse
        : I.IconStack2)
  );
}

const areas: [string[], string][] = [
  [["agd"], "Operación AGD"],
  [["tos"], "Terminal portuaria"],
  [["wms"], "Almacén"],
  [["erp", "conciliaciones"], "ERP y finanzas"],
  [["aduanas", "manifiestos", "revision-documental"], "Aduana y cumplimiento"],
  [["compras", "carrito", "favoritos", "ventas", "moderacion"], "Marketplace"],
  [["depositos", "garantias"], "Depósito y custodia"],
  [
    ["transporte", "transferencias", "logistica", "mensajes", "piloto"],
    "Logística",
  ],
  [["academia", "aprendizaje", "instructor"], "Academia"],
  [["soporte", "incidentes"], "Soporte"],
  [["documentos"], "Documentos"],
  [
    ["administracion", "organizacion", "configuracion", "ti", "notificaciones"],
    "Gestión",
  ],
  [["paneles", "overview", "perfiles"], "Panel de control"],
];

/** Área funcional del ecosistema a la que pertenece una ruta. */
export function moduleArea(path: string) {
  const head = path.split("/")[0] ?? "";
  return areas.find(([keys]) => keys.includes(head))?.[1] ?? "Módulo";
}
