"use client";

import { useEffect, useRef, useState } from "react";
import type { Map as LeafletMap, LayerGroup } from "leaflet";
import "leaflet/dist/leaflet.css";
import { IconArrowUpRight, IconSearch } from "@repo/ui/components/portal-icons";
import { portCompanies, puertoCabello } from "./puerto-cabello-directory";

const mapLink = "https://www.google.com/maps/search/?api=1&query=";
function normalize(text: string) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

export function PortMap() {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const markers = useRef<LayerGroup | null>(null);
  const [ready, setReady] = useState(false);
  const [mapError, setMapError] = useState("");
  const [term, setTerm] = useState("");
  const [active, setActive] = useState("");
  const query = normalize(term);
  const companies = portCompanies.filter((company) =>
    normalize([company.name, company.type, company.address].join(" ")).includes(
      query,
    ),
  );
  const selected = companies.find((company) => company.id === active);

  useEffect(() => {
    const node = container.current;
    if (!node) return;
    let disposed = false;
    let instance: LeafletMap | undefined;
    let observer: ResizeObserver | undefined;
    void import("leaflet")
      .then((L) => {
        if (disposed) return;
        instance = L.map(node, {
          scrollWheelZoom: false,
          zoomControl: false,
        }).setView(puertoCabello, 14);
        map.current = instance;
        L.control
          .zoom({ zoomInTitle: "Acercar", zoomOutTitle: "Alejar" })
          .addTo(instance);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
          maxZoom: 19,
        })
          .on("tileerror", () =>
            setMapError(
              "Algunas imágenes del mapa no cargaron. Puedes abrir la zona en Google Maps.",
            ),
          )
          .addTo(instance);
        markers.current = L.layerGroup().addTo(instance);
        observer = new ResizeObserver(() => instance?.invalidateSize());
        observer.observe(node);
        setReady(true);
      })
      .catch(() => {
        if (!disposed)
          setMapError(
            "El mapa no pudo cargar. El directorio sigue disponible.",
          );
      });
    return () => {
      disposed = true;
      observer?.disconnect();
      instance?.remove();
      map.current = null;
      markers.current = null;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    let disposed = false;
    void import("leaflet").then((L) => {
      if (disposed || !markers.current) return;
      markers.current.clearLayers();
      for (const company of portCompanies) {
        if (
          !company.position ||
          !normalize(
            [company.name, company.type, company.address].join(" "),
          ).includes(query)
        )
          continue;
        const marker = L.marker(company.position, {
          title: company.name,
          alt: company.name,
          icon: L.divIcon({
            className: "agd-port-pin",
            html:
              company.id === active
                ? '<span style="display:block;width:24px;height:24px;border:3px solid white;border-radius:50%;background:#0c2942;box-shadow:0 2px 8px #17384c"></span>'
                : '<span style="display:block;width:20px;height:20px;border:3px solid white;border-radius:50%;background:#087569;box-shadow:0 2px 8px #17384c"></span>',
            iconSize: [24, 24],
            iconAnchor: [12, 12],
          }),
        });
        const label = document.createElement("span");
        label.textContent = company.name;
        marker.bindTooltip(label, { direction: "top", offset: [0, -10] });
        marker.on("click", () => setActive(company.id));
        marker.addTo(markers.current);
      }
    });
    return () => {
      disposed = true;
    };
  }, [active, query, ready]);

  function locate(id: string) {
    const company = portCompanies.find((item) => item.id === id);
    setActive(id);
    if (company?.position) map.current?.setView(company.position, 16);
  }

  return (
    <section
      aria-labelledby="port-map-heading"
      className="overflow-hidden rounded-2xl border border-agd-line bg-white shadow-sm"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-agd-line p-4 sm:px-6">
        <div>
          <h2
            id="port-map-heading"
            className="text-xl font-semibold tracking-tight"
          >
            Servicios en Puerto Cabello
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Directorio público de terminales y empresas que atienden la zona
            portuaria.
          </p>
        </div>
        <a
          href={
            mapLink +
            encodeURIComponent(
              "servicios portuarios y agencias aduanales cerca de Puerto Cabello, Venezuela",
            )
          }
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 rounded-lg border border-agd-line px-3 py-2 text-sm font-semibold text-teal-800 hover:bg-teal-50"
        >
          Buscar más en Google Maps
          <IconArrowUpRight size={16} aria-hidden="true" />
        </a>
      </header>
      <div className="grid lg:grid-cols-[minmax(290px,0.8fr)_minmax(0,1.5fr)]">
        <div className="relative isolate order-first min-h-[320px] bg-[#dcecf0] lg:order-last">
          <div
            ref={container}
            className="absolute inset-0"
            aria-label="Mapa geográfico de Puerto Cabello"
          />
          <button
            type="button"
            className="absolute top-3 right-3 z-[500] rounded-lg bg-white px-3 py-2 text-xs font-semibold text-teal-800 shadow-md"
            onClick={() => map.current?.setView(puertoCabello, 14)}
          >
            Centrar en el puerto
          </button>
          {!ready && !mapError && (
            <p
              role="status"
              className="absolute bottom-3 left-3 rounded bg-white p-2 text-sm"
            >
              Cargando mapa…
            </p>
          )}
        </div>
        <div className="flex min-w-0 flex-col border-t border-agd-line lg:border-t-0 lg:border-r">
          <label className="m-4 flex items-center gap-2 rounded-lg border border-agd-line px-3 py-2">
            <IconSearch
              size={17}
              className="shrink-0 text-teal-700"
              aria-hidden="true"
            />
            <span className="sr-only">
              Buscar empresa, actividad o dirección
            </span>
            <input
              type="search"
              value={term}
              onChange={(event) => setTerm(event.target.value)}
              placeholder="Empresa, actividad o dirección"
              className="min-w-0 flex-1 text-sm"
            />
          </label>
          {selected && (
            <div className="mx-4 mb-3 rounded-xl bg-teal-50 p-3 text-sm">
              <p className="font-semibold text-teal-950">{selected.name}</p>
              <p className="mt-1 text-slate-700">{selected.address}</p>
              <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 font-medium text-teal-800">
                <a
                  className="underline"
                  href={selected.source}
                  target="_blank"
                  rel="noreferrer"
                >
                  Fuente
                </a>
                <a
                  className="underline"
                  href={
                    mapLink +
                    encodeURIComponent(
                      selected.name + " Puerto Cabello " + selected.address,
                    )
                  }
                  target="_blank"
                  rel="noreferrer"
                >
                  Ver en Google Maps
                </a>
              </div>
            </div>
          )}
          {companies.length ? (
            <ul className="max-h-72 divide-y divide-agd-line overflow-auto border-t border-agd-line">
              {companies.map((company) => (
                <li key={company.id}>
                  <button
                    type="button"
                    aria-pressed={company.id === active}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-50 aria-pressed:bg-teal-50"
                    onClick={() => locate(company.id)}
                  >
                    <span>
                      <strong className="block text-sm">{company.name}</strong>
                      <span className="text-xs text-slate-600">
                        {company.type}
                      </span>
                    </span>
                    <span className="shrink-0 rounded bg-slate-100 px-2 py-1 text-xs text-slate-700">
                      {company.position ? "En el mapa" : "Dirección"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-4 pb-4 text-sm text-slate-600">
              No se encontraron empresas con esa búsqueda.
            </p>
          )}
        </div>
      </div>
      <footer className="border-t border-agd-line px-4 py-3 text-xs text-slate-600 sm:px-6">
        {mapError && (
          <p role="status" className="mb-1 text-amber-900">
            {mapError}
          </p>
        )}
        <p>
          Las fichas con coordenadas publicadas aparecen como marcadores. El
          directorio es parcial y sus empresas pueden operar dentro o fuera del
          recinto portuario.
        </p>
      </footer>
    </section>
  );
}
