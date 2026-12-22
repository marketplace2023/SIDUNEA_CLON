export type PortCompany = {
  id: string;
  name: string;
  type: string;
  address: string;
  source: string;
  position?: [number, number];
};

export const puertoCabello: [number, number] = [10.4783, -68.0083];

export const portCompanies: PortCompany[] = [
  {
    id: "bolipuertos",
    name: "Bolipuertos Puerto Cabello",
    type: "Terminal de contenedores",
    address: "Avenida 1, Puerto Cabello",
    position: [10.468889, -67.998611],
    source: "https://waykite.com/view/facilities/VEPBLBOPBL",
  },
  {
    id: "ran",
    name: "Ran Aduanas",
    type: "Aduana y logística",
    address: "Calle Valencia, edificio Torre Ejecutiva",
    position: [10.4712, -68.0087],
    source:
      "https://venezuela.worldplaces.me/es/review/88205342-ran-aduanas-puerto-cabello.html",
  },
  {
    id: "ocamar",
    name: "OCAMAR",
    type: "Terminal portuario",
    address: "Costa de Puerto Cabello",
    source: "https://ocamar.com.ve/terminal-portuario/",
  },
  {
    id: "caroma",
    name: "Aduanera Caroma",
    type: "Aduana y logística",
    address:
      "Av. Juan José Flores con Av. Falcón, C.C. Profesional Juan José Flores",
    source: "https://aduaneracaroma.com/",
  },
  {
    id: "dlc",
    name: "DLC Asesores Aduaneros",
    type: "Agencia aduanal",
    address:
      "Calle Plaza con calle Bermúdez, Centro Comercial Profesional Plaza",
    source: "https://www.dlc-customs.com/contacto/",
  },
  {
    id: "enova",
    name: "Enova Maritime",
    type: "Agencia aduanal",
    address: "Calle 34, local 4-12, Rancho Grande",
    source: "https://enovamaritime.com/services/agente-aduanal/",
  },
  {
    id: "maraly",
    name: "Maraly Express",
    type: "Transporte y logística",
    address: "Calle Plaza, C.C. Consolidado, local 2",
    source: "https://maralyexpress.com.ve/",
  },
];
