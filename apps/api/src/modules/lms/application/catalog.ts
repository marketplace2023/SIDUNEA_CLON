// RE-001, p. 13. Solo los cuatro LMS-CR tienen título y duración documentados.
// Las demás entradas y la asignación a rutas son propuestas para revisión.
export const routes: { title: string; courses: [string, string, number][] }[] =
  [
    {
      title: "Inducción al ecosistema AGD (operativa y normativa)",
      courses: [
        ["PROP-01", "Introducción al ecosistema AGD", 1],
        ["LMS-CR02", "Inducción de seguridad y salud portuaria", 8],
      ],
    },
    {
      title: "Recepción y custodia de mercancías (almacén y control)",
      courses: [
        ["PROP-03", "Ingreso y actas de recepción", 1],
        ["PROP-04", "Custodia y control de incidencias", 1],
      ],
    },
    {
      title: "Títulos, garantías y marco jurídico AGD",
      courses: [
        ["LMS-CR05", "Régimen AGD y contratos de depósito", 6],
        ["PROP-06", "Títulos y certificados de depósito", 1],
        ["PROP-07", "Registro de garantías", 1],
      ],
    },
    {
      title: "Despacho, gate y trazabilidad documental",
      courses: [
        ["PROP-08", "Autorización de despacho", 1],
        ["PROP-09", "Citas y control de puertas", 1],
        ["PROP-10", "Trazabilidad del retiro", 1],
      ],
    },
    {
      title: "Operación TOS: escalas, muelles y asignación de recursos",
      courses: [
        ["LMS-CR11", "TOS: escalas y muelles", 8],
        ["PROP-12", "Planificación de patio", 1],
        ["PROP-13", "Asignación de equipos", 1],
      ],
    },
    {
      title: "Gestión de inventarios (WMS): kardex, conteos y conciliación",
      courses: [
        ["PROP-14", "Ubicaciones y movimientos", 1],
        ["LMS-CR15", "Inventario, kardex y conteos", 10],
        ["PROP-16", "Conciliación de existencias", 1],
      ],
    },
    {
      title: "Aduanas y control documental portuario",
      courses: [
        ["PROP-17", "Expediente aduanero", 1],
        ["PROP-18", "Control de documentos de transporte", 1],
        ["PROP-19", "Seguimiento de trámites", 1],
      ],
    },
    {
      title: "Gestión comercial y ERP operativo (órdenes y servicios)",
      courses: [
        ["PROP-20", "Cotizaciones y pedidos", 1],
        ["PROP-21", "Contratación de servicios", 1],
        ["PROP-22", "Conciliación de cargos", 1],
      ],
    },
    {
      title: "Formación y desarrollo de competencias (actualización continua)",
      courses: [
        ["PROP-23", "Evaluación práctica con rúbricas", 1],
        ["PROP-24", "Seguimiento de competencias", 1],
      ],
    },
  ];
