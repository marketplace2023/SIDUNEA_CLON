"use client";

import { ModuleTitle } from "@/components/shell/module-title";
import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { pageOf } from "@repo/contracts/common/page";
import {
  contract,
  contractEdit,
  contractEvidence,
  inbound,
  inboundEdit,
  site,
  siteInput,
  siteSetup,
  sourceOrder,
} from "@repo/contracts/agd/setup";
import { Button } from "@repo/ui/components/button";
import { Field, FormError, statusText, value } from "@/components/forms/fields";
import { Select, TextArea } from "@/components/support/support-ui";
import {
  instant,
  localTime,
  Pagination,
  QueryFeedback,
  usePurchasingScope,
} from "@/components/market/purchase-ui";
import { FileForm } from "@/components/messages/file-form";
import { InventoryMessage } from "@/components/messages/inventory";
import { api } from "@/lib/api/client";
import { ReceptionRecord } from "./receiving";
import { CustodyCharges } from "./custody-charges";

type Contract = z.output<typeof contract>;
type Inbound = z.output<typeof inbound>;
type Site = z.output<typeof site>;
type View = "contracts" | "inbounds" | "sites";

const labels = {
  contracts: "Contratos",
  inbounds: "Órdenes de ingreso",
  sites: "Recintos y capacidad",
};
const contractStates = {
  borrador: "Borrador",
  en_revision: "En revisión",
  vigente: "Vigente",
  reemplazado: "Reemplazado",
  vencido: "Vencido",
  terminado: "Terminado",
  anulado: "Anulado",
};
const inboundStates = {
  borrador: "Borrador",
  autorizada: "Autorizada",
  en_recepcion: "En recepción",
  recibida: "Recibida",
  cerrada: "Cerrada",
  cancelada: "Cancelada",
};
const chargeBases = {
  unidad: "Por unidad",
  unidad_dia: "Por unidad y día",
  servicio: "Por servicio",
  peso: "Por peso",
};
const panel = "grid min-w-0 gap-4 rounded-xl border bg-card p-5";
const columns =
  "grid items-start gap-5 lg:grid-cols-[minmax(270px,0.85fr)_minmax(0,1.4fr)]";
const compactDate = (instant: string) => {
  const date = new Date(instant);
  return new Date(date.getTime() - 4 * 3600_000).toISOString().slice(0, 16);
};

function CandidateSources({ onSelect }: { onSelect: (id: string) => void }) {
  const { scope } = usePurchasingScope();
  const cache = useQueryClient();
  const [cursor, setCursor] = useState<string>();
  const candidates = useQuery({
    queryKey: [...scope, "deposit-sources", cursor],
    queryFn: ({ signal }) =>
      api(
        `/v1/agd/contract-sources?limit=12${cursor ? "&cursor=" + cursor : ""}`,
        { schema: pageOf(sourceOrder), signal },
      ),
  });
  const draft = useMutation({
    mutationFn: (id: string) =>
      api("/v1/agd/contracts", {
        method: "POST",
        body: { sellerOrderId: id },
        schema: contract,
      }),
    onSuccess: async (item) => {
      onSelect(item.id);
      await cache.invalidateQueries({
        queryKey: [...scope, "deposit-contracts"],
      });
    },
  });
  return (
    <section className={panel}>
      <h2 className="font-semibold">Preparar un contrato desde un subpedido</h2>
      <QueryFeedback
        pending={candidates.isPending}
        error={candidates.error}
        empty={candidates.data?.items.length === 0}
      >
        No hay subpedidos de depósito confirmados.
      </QueryFeedback>
      <form
        className="grid gap-3 sm:flex sm:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          draft.mutate(value(new FormData(event.currentTarget), "source"));
        }}
      >
        <div className="min-w-0 flex-1">
          <Select
            name="source"
            label="Subpedido confirmado"
            key={cursor ?? "first"}
            required
            options={Object.fromEntries(
              (candidates.data?.items ?? []).map((item) => [
                item.id,
                `${item.code} · ${item.customer}`,
              ]),
            )}
          >
            <option value="">Selecciona un subpedido</option>
          </Select>
        </div>
        <Button
          type="submit"
          disabled={draft.isPending || !candidates.data?.items.length}
        >
          Abrir borrador
        </Button>
      </form>
      <FormError error={draft.error ? statusText(draft.error) : ""} />
      <Pagination
        cursor={cursor}
        next={candidates.data?.nextCursor}
        change={setCursor}
      />
    </section>
  );
}

function ContractForm({
  item,
  onSaved,
}: {
  item: Contract;
  onSaved: (item: Contract) => Promise<void>;
}) {
  const { scope } = usePurchasingScope();
  const sites = useQuery({
    queryKey: [...scope, "deposit-sites"],
    queryFn: ({ signal }) =>
      api("/v1/agd/sites", { schema: siteSetup, signal }),
  });
  const evidence = useQuery({
    queryKey: [...scope, "deposit-evidence"],
    queryFn: ({ signal }) =>
      api("/v1/agd/contract-evidence", {
        schema: z.array(contractEvidence),
        signal,
      }),
  });
  const save = useMutation({
    mutationFn: (form: FormData) =>
      api(`/v1/agd/contracts/${item.id}`, {
        method: "PATCH",
        ifMatch: item.rowVersion,
        schema: contract,
        body: contractEdit.parse({
          siteId: value(form, "site"),
          goodsDescription: value(form, "goods"),
          declaredValue: value(form, "declared"),
          startsOn: value(form, "starts"),
          endsOn: value(form, "ends"),
          dayCountRule: value(form, "dayRule"),
          signedDocumentVersionId: value(form, "signature") || null,
        }),
      }),
    onSuccess: onSaved,
  });
  const signatureOptions = Object.fromEntries(
    (evidence.data ?? []).map((item) => [
      item.id,
      `${item.title} · Versión ${item.version}`,
    ]),
  );
  if (
    item.signedDocumentVersionId &&
    !signatureOptions[item.signedDocumentVersionId]
  )
    signatureOptions[item.signedDocumentVersionId] =
      "Versión del contrato vinculada";
  if (sites.isPending || evidence.isPending || sites.error || evidence.error)
    return (
      <QueryFeedback
        pending={sites.isPending || evidence.isPending}
        error={sites.error ?? evidence.error}
      />
    );
  return (
    <form
      className="grid gap-3 rounded-lg border p-4"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate(new FormData(event.currentTarget));
      }}
    >
      <Select
        name="site"
        label="Recinto de depósito"
        required
        defaultValue={item.siteId ?? ""}
        options={Object.fromEntries(
          (sites.data?.sites ?? []).map((site) => [site.id, site.recintoName]),
        )}
      >
        <option value="">Selecciona un recinto configurado</option>
      </Select>
      <TextArea
        name="goods"
        label="Mercancía"
        required
        minLength={3}
        maxLength={3000}
        defaultValue={item.goodsDescription}
        rows={3}
      />
      <Field
        label={`Valor declarado (${item.currency})`}
        name="declared"
        type="number"
        min="0"
        step="0.01"
        required
        defaultValue={item.declaredValue ?? ""}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label="Inicio de vigencia"
          name="starts"
          type="date"
          required
          defaultValue={item.startsOn ?? ""}
        />
        <Field
          label="Fin de vigencia"
          name="ends"
          type="date"
          required
          defaultValue={item.endsOn ?? ""}
        />
      </div>
      <Select
        name="dayRule"
        label="Cómputo del almacenaje"
        defaultValue={item.dayCountRule}
        options={{
          calendario_entrada_incluida: "Días calendario",
          periodos_24h: "Períodos de 24 horas",
        }}
      />
      <Select
        name="signature"
        label="Documento firmado aprobado"
        defaultValue={item.signedDocumentVersionId ?? ""}
        options={signatureOptions}
      >
        <option value="">Vincular después</option>
      </Select>
      <Link
        href="/app/documentos"
        className="text-sm underline underline-offset-4"
      >
        Gestionar documentos
      </Link>
      <FormError error={save.error ? statusText(save.error) : ""} />
      <Button
        type="submit"
        variant="outline"
        disabled={save.isPending}
        className="justify-self-start"
      >
        {item.status === "en_revision"
          ? "Guardar y volver a borrador"
          : "Guardar datos del contrato"}
      </Button>
    </form>
  );
}

function ContractDetails({
  id,
  goToInbound,
}: {
  id: string;
  goToInbound: (item: Contract) => void;
}) {
  const { scope, profile } = usePurchasingScope();
  const [showCharges, setShowCharges] = useState(false);
  const cache = useQueryClient();
  const key = [...scope, "deposit-contract", id];
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      api(`/v1/agd/contracts/${id}`, { schema: contract, signal }),
  });
  const item = query.data;
  async function onSaved(updated: Contract) {
    cache.setQueryData(key, updated);
    await cache.invalidateQueries({
      queryKey: [...scope, "deposit-contracts"],
    });
  }
  const command = useMutation({
    mutationFn: ({
      item,
      action,
    }: {
      item: Contract;
      action: "submit" | "approve";
    }) =>
      api(`/v1/agd/contracts/${item.id}/${action}`, {
        method: "POST",
        ifMatch: item.rowVersion,
        schema: contract,
      }),
    onSuccess: onSaved,
  });
  if (!item)
    return <QueryFeedback pending={query.isPending} error={query.error} />;
  const canDraft = profile.permissions.includes("agd.contract.draft");
  const canApprove = profile.permissions.includes("agd.contract.approve");
  const canCreate = profile.permissions.includes("agd.inbound.create");
  return (
    <article className={panel} aria-label="Detalle del contrato">
      <header>
        <p className="text-sm text-muted-foreground">
          {contractStates[item.status]} · {item.sellerOrderCode}
        </p>
        <h2 className="text-xl font-semibold">{item.code}</h2>
        <p className="mt-1 text-sm">
          {item.customer}
          {item.siteName ? ` · ${item.siteName}` : ""}
        </p>
        {item.startsOn && item.endsOn && (
          <p className="text-sm text-muted-foreground">
            {item.startsOn} al {item.endsOn}
          </p>
        )}
      </header>
      {item.goodsDescription && (
        <p className="whitespace-pre-wrap break-words text-sm">
          {item.goodsDescription}
        </p>
      )}
      <div>
        <h3 className="mb-2 font-semibold">Tarifas contratadas</h3>
        <ul className="divide-y rounded-lg border">
          {item.rates.map((rate, index) => (
            <li
              key={index}
              className="flex flex-wrap justify-between gap-2 p-3 text-sm"
            >
              <div className="min-w-0">
                <p className="break-words font-medium">{rate.concept}</p>
                <p className="text-muted-foreground">
                  {chargeBases[rate.chargeBasis]}
                  {rate.uomCode ? ` · ${rate.uomCode}` : ""}
                </p>
              </div>
              <p className="tabular-nums">
                {rate.unitPrice} {item.currency}
              </p>
            </li>
          ))}
        </ul>
      </div>
      {!!item.sourceTerms.length && (
        <section className="space-y-2 rounded-lg bg-muted/60 p-4">
          <h3 className="font-semibold">Condiciones aceptadas</h3>
          {item.sourceTerms.map((term) => (
            <p key={term} className="whitespace-pre-wrap break-words text-sm">
              {term}
            </p>
          ))}
        </section>
      )}
      {item.signedDocumentId &&
        profile.permissions.includes("docs.document.read") &&
        profile.memberships.some(
          (m) =>
            m.organizationId === profile.active?.organizationId &&
            m.kind === "agd",
        ) && (
          <Link
            href={`/app/documentos/${item.signedDocumentId}`}
            className="text-sm underline underline-offset-4"
          >
            Ver documento firmado
          </Link>
        )}
      {item.startsOn &&
        profile.permissions.includes("ops.message.read") &&
        !["borrador", "en_revision", "anulado"].includes(item.status) && (
          <InventoryMessage contractId={item.id} />
        )}
      {canDraft && ["borrador", "en_revision"].includes(item.status) && (
        <ContractForm key={item.rowVersion} item={item} onSaved={onSaved} />
      )}
      <FormError error={command.error ? statusText(command.error) : ""} />
      {item.startsOn &&
        !["borrador", "en_revision", "anulado"].includes(item.status) && (
          <div className="grid gap-3">
            <Button
              type="button"
              variant="outline"
              className="justify-self-start"
              aria-expanded={showCharges}
              onClick={() => setShowCharges(!showCharges)}
            >
              {showCharges ? "Ocultar cargos" : "Ver cargos de custodia"}
            </Button>
            {showCharges && <CustodyCharges contractId={item.id} />}
          </div>
        )}
      <div className="flex flex-wrap gap-2">
        {canDraft &&
          item.status === "borrador" &&
          item.signedDocumentVersionId && (
            <Button
              disabled={command.isPending}
              onClick={() => command.mutate({ item, action: "submit" })}
            >
              Enviar a revisión
            </Button>
          )}
        {canApprove &&
          item.status === "en_revision" &&
          item.draftedBy !== profile.user.id && (
            <Button
              disabled={command.isPending}
              onClick={() => command.mutate({ item, action: "approve" })}
            >
              Aprobar contrato
            </Button>
          )}
        {canCreate && item.status === "vigente" && (
          <Button onClick={() => goToInbound(item)}>
            Preparar orden de ingreso
          </Button>
        )}
      </div>
    </article>
  );
}

function ContractsView({
  goToInbound,
}: {
  goToInbound: (item: Contract) => void;
}) {
  const { scope, profile } = usePurchasingScope();
  const [selected, setSelected] = useState<string>();
  const [cursor, setCursor] = useState<string>();
  const contracts = useQuery({
    queryKey: [...scope, "deposit-contracts", cursor],
    queryFn: ({ signal }) =>
      api(`/v1/agd/contracts?limit=15${cursor ? "&cursor=" + cursor : ""}`, {
        schema: pageOf(contract),
        signal,
      }),
  });
  return (
    <div className={columns}>
      <section className={panel}>
        <h2 className="font-semibold">Contratos de depósito</h2>
        <QueryFeedback
          pending={contracts.isPending}
          error={contracts.error}
          empty={contracts.data?.items.length === 0}
        >
          Todavía no hay contratos.
        </QueryFeedback>
        <ul className="divide-y">
          {contracts.data?.items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                aria-pressed={item.id === selected}
                onClick={() => setSelected(item.id)}
                className={`w-full rounded-md p-3 text-left hover:bg-muted ${item.id === selected ? "bg-muted" : ""}`}
              >
                <span className="block font-medium">{item.code}</span>
                <span className="block text-sm text-muted-foreground">
                  {item.customer} · {contractStates[item.status]}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <Pagination
          cursor={cursor}
          next={contracts.data?.nextCursor}
          change={setCursor}
        />
        {selected &&
          profile.permissions.includes("agd.contract.draft") &&
          !profile.active?.recintoId && (
            <Button variant="outline" onClick={() => setSelected(undefined)}>
              Abrir otro subpedido
            </Button>
          )}
      </section>
      {selected ? (
        <ContractDetails
          key={selected}
          id={selected}
          goToInbound={goToInbound}
        />
      ) : profile.permissions.includes("agd.contract.draft") &&
        !profile.active?.recintoId ? (
        <CandidateSources onSelect={setSelected} />
      ) : (
        <p className="rounded-xl border border-dashed p-5 text-sm">
          Selecciona un contrato para ver su vigencia y sus tarifas.
        </p>
      )}
    </div>
  );
}

function InboundForm({
  item,
  source,
  onSaved,
}: {
  item?: Inbound;
  source?: Contract;
  onSaved: (item: Inbound) => Promise<void>;
}) {
  const [lineKeys, setLineKeys] = useState(() =>
    Array.from({ length: item?.lines.length ?? 1 }, (_, i) => i),
  );
  const [nextKey, setNextKey] = useState(lineKeys.length);
  const uom = item?.lines[0]?.uom ?? source?.capacityUom ?? "";
  const save = useMutation({
    mutationFn: (form: FormData) => {
      const body = inboundEdit.parse({
        origin: value(form, "origin"),
        expectedAt: instant(value(form, "expected")),
        lines: lineKeys.map((key) => ({
          description: value(form, "description" + key),
          quantity: value(form, "quantity" + key),
          uom,
          blReference: value(form, "bl" + key) || null,
        })),
      });
      return item
        ? api(`/v1/agd/inbound-orders/${item.id}`, {
            method: "PATCH",
            body,
            schema: inbound,
            ifMatch: item.rowVersion,
          })
        : api("/v1/agd/inbound-orders", {
            method: "POST",
            body: { ...body, contractId: source?.id },
            schema: inbound,
          });
    },
    onSuccess: onSaved,
  });
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate(new FormData(event.currentTarget));
      }}
    >
      <Field
        name="origin"
        label="Origen de la mercancía"
        minLength={2}
        maxLength={150}
        required
        defaultValue={item?.origin}
      />
      <Field
        name="expected"
        label="Llegada prevista · Caracas"
        type="datetime-local"
        required
        defaultValue={item ? compactDate(item.expectedAt) : undefined}
      />
      {lineKeys.map((key, i) => (
        <fieldset key={key} className="grid gap-3 rounded-lg border p-3">
          <legend className="px-1 text-sm font-medium">
            Mercancía {i + 1}
          </legend>
          <Field
            name={"description" + key}
            label="Descripción"
            minLength={2}
            maxLength={150}
            required
            defaultValue={item?.lines[key]?.description}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              name={"quantity" + key}
              label={`Cantidad esperada (${uom})`}
              type="number"
              min="0.0001"
              step="0.0001"
              required
              defaultValue={item?.lines[key]?.quantity}
            />
            <Field
              name={"bl" + key}
              label="Referencia BL"
              maxLength={100}
              defaultValue={item?.lines[key]?.blReference ?? ""}
            />
          </div>
          {lineKeys.length > 1 && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() =>
                setLineKeys((keys) => keys.filter((item) => item !== key))
              }
              className="justify-self-start"
            >
              Quitar línea {i + 1}
            </Button>
          )}
        </fieldset>
      ))}
      <FormError error={save.error ? statusText(save.error) : ""} />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={lineKeys.length === 50}
          onClick={() => {
            setLineKeys([...lineKeys, nextKey]);
            setNextKey(nextKey + 1);
          }}
        >
          Agregar línea
        </Button>
        <Button type="submit" disabled={save.isPending}>
          {item ? "Guardar orden" : "Crear borrador de ingreso"}
        </Button>
      </div>
    </form>
  );
}

function InboundsView({ source }: { source?: Contract }) {
  const { scope, profile } = usePurchasingScope();
  const cache = useQueryClient();
  const [selectedSnapshot, setSelected] = useState<Inbound>();
  const [cursor, setCursor] = useState<string>();
  const list = useQuery({
    queryKey: [...scope, "deposit-inbounds", cursor],
    staleTime: 0,
    queryFn: ({ signal }) =>
      api(
        `/v1/agd/inbound-orders?limit=15${cursor ? "&cursor=" + cursor : ""}`,
        { schema: pageOf(inbound), signal },
      ),
  });
  const refreshed = list.data?.items.find(
    (item) => item.id === selectedSnapshot?.id,
  );
  const selected =
    refreshed && refreshed.rowVersion >= (selectedSnapshot?.rowVersion ?? 0)
      ? refreshed
      : selectedSnapshot;
  async function save(updated: Inbound) {
    setSelected(updated);
    await Promise.all([
      cache.invalidateQueries({ queryKey: [...scope, "deposit-inbounds"] }),
      cache.invalidateQueries({ queryKey: [...scope, "deposit-sites"] }),
    ]);
  }
  const authorize = useMutation({
    mutationFn: (item: Inbound) =>
      api(`/v1/agd/inbound-orders/${item.id}/authorize`, {
        method: "POST",
        ifMatch: item.rowVersion,
        schema: inbound,
      }),
    onSuccess: save,
  });
  const canEdit = profile.permissions.includes("agd.inbound.create");
  const canAuthorize = profile.permissions.includes("agd.inbound.authorize");
  const client = !profile.memberships.some(
    (m) =>
      m.organizationId === profile.active?.organizationId && m.kind === "agd",
  );
  return (
    <div className={columns}>
      <section className={panel}>
        <h2 className="font-semibold">Órdenes de ingreso</h2>
        <QueryFeedback
          pending={list.isPending}
          error={list.error}
          empty={list.data?.items.length === 0}
        >
          Todavía no hay órdenes de ingreso.
        </QueryFeedback>
        <ul className="divide-y">
          {list.data?.items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                aria-pressed={item.id === selected?.id}
                onClick={() => {
                  authorize.reset();
                  setSelected(item);
                }}
                className={`w-full rounded-md p-3 text-left hover:bg-muted ${selected?.id === item.id ? "bg-muted" : ""}`}
              >
                <span className="block font-medium">{item.code}</span>
                <span className="block text-sm text-muted-foreground">
                  {inboundStates[item.status]} · {localTime(item.expectedAt)}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <Pagination
          cursor={cursor}
          next={list.data?.nextCursor}
          change={setCursor}
        />
        {canEdit && client && (
          <details className="border-t pt-3">
            <summary className="cursor-pointer text-sm font-medium">
              Anunciar con un archivo X12 943
            </summary>
            <div className="mt-3">
              <FileForm
                path="/v1/agd/inbound-files"
                label="Cargar 943"
                accept=".edi,.x12,.txt"
                hint="El archivo debe llevar el código del contrato en N9*CT. Crea una orden de ingreso en borrador."
                done={() => list.refetch()}
              />
            </div>
          </details>
        )}
      </section>
      {selected ? (
        <article className={panel}>
          <header>
            <p className="text-sm text-muted-foreground">
              {selected.contractCode} · {selected.siteName} ·{" "}
              {inboundStates[selected.status]}
            </p>
            <h2 className="text-xl font-semibold">{selected.code}</h2>
            {selected.authorizedAt && (
              <p className="text-sm">
                Autorizada el {localTime(selected.authorizedAt)}
              </p>
            )}
          </header>
          {selected.status === "borrador" && canEdit ? (
            <InboundForm
              key={selected.id + ":" + selected.rowVersion}
              item={selected}
              onSaved={save}
            />
          ) : (
            <div className="space-y-2 text-sm">
              <p>
                {localTime(selected.expectedAt)} · {selected.origin}
              </p>
              <ul className="divide-y rounded-lg border">
                {selected.lines.map((line, index) => (
                  <li key={index} className="p-3">
                    {line.description} · {line.quantity} {line.uom}
                    {line.blReference ? ` · BL ${line.blReference}` : ""}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <FormError
            error={authorize.error ? statusText(authorize.error) : ""}
          />
          {canAuthorize && selected.status === "borrador" && (
            <Button
              disabled={authorize.isPending}
              onClick={() => authorize.mutate(selected)}
              className="justify-self-start"
            >
              Autorizar ingreso
            </Button>
          )}
          {(selected.status === "recibida" || selected.status === "cerrada") &&
            profile.permissions.includes("agd.custody.read") && (
              <ReceptionRecord key={selected.id} orderId={selected.id} />
            )}
        </article>
      ) : source && canEdit ? (
        <article className={panel}>
          <h2 className="text-lg font-semibold">
            Nuevo ingreso · {source.code}
          </h2>
          <p className="text-sm text-muted-foreground">{source.siteName}</p>
          <InboundForm key={source.id} source={source} onSaved={save} />
        </article>
      ) : (
        <p className="rounded-xl border border-dashed p-5 text-sm">
          Selecciona una orden o prepara un ingreso desde un contrato vigente.
        </p>
      )}
    </div>
  );
}

const unit = z.object({ code: z.string(), name: z.string() });
function SiteForm({
  item,
  facilities,
  units,
  refresh,
}: {
  item?: Site;
  facilities: Record<string, string>;
  units: Record<string, string>;
  refresh: () => Promise<unknown>;
}) {
  const save = useMutation({
    mutationFn: (form: FormData) => {
      const input = siteInput.parse({
        recintoId: item?.recintoId ?? value(form, "recinto"),
        releaseValidityHours: Number(value(form, "validity")),
        capacityUnits: value(form, "capacity"),
        capacityUom: value(form, "unit"),
      });
      return item
        ? api(`/v1/agd/sites/${item.id}`, {
            method: "PATCH",
            ifMatch: item.rowVersion,
            schema: site,
            body: {
              releaseValidityHours: input.releaseValidityHours,
              capacityUnits: input.capacityUnits,
              capacityUom: input.capacityUom,
            },
          })
        : api("/v1/agd/sites", { method: "POST", schema: site, body: input });
    },
    onSuccess: refresh,
  });
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate(new FormData(event.currentTarget));
      }}
    >
      {!item && (
        <Select name="recinto" label="Recinto" required options={facilities}>
          <option value="">Selecciona un recinto</option>
        </Select>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          name="validity"
          label="Vigencia de salida (horas)"
          type="number"
          min={1}
          max={168}
          required
          defaultValue={item?.releaseValidityHours ?? 24}
        />
        <Field
          name="capacity"
          label="Capacidad de ingreso"
          type="number"
          min="0.0001"
          step="0.0001"
          required
          defaultValue={item?.capacityUnits}
        />
        <Select
          name="unit"
          label="Unidad de capacidad"
          required
          options={units}
          defaultValue={item?.capacityUom ?? ""}
        >
          <option value="">Selecciona una unidad</option>
        </Select>
      </div>
      <FormError error={save.error ? statusText(save.error) : ""} />
      <Button
        type="submit"
        disabled={save.isPending}
        variant="outline"
        className="justify-self-start"
      >
        {item ? "Actualizar capacidad" : "Configurar recinto"}
      </Button>
    </form>
  );
}

function SitesView() {
  const { scope, profile } = usePurchasingScope();
  const canManage = profile.permissions.includes("agd.site.manage");
  const sites = useQuery({
    queryKey: [...scope, "deposit-sites"],
    queryFn: ({ signal }) =>
      api("/v1/agd/sites", { schema: siteSetup, signal }),
  });
  const uoms = useQuery({
    enabled: canManage,
    queryKey: [null, null, "deposit-uom"],
    queryFn: ({ signal }) =>
      api("/v1/catalogs/uom", { schema: z.array(unit), signal }),
  });
  const units = Object.fromEntries(
    (uoms.data ?? []).map((item) => [item.code, `${item.name} (${item.code})`]),
  );
  const available =
    sites.data?.facilities.filter(
      (facility) =>
        !sites.data?.sites.some((site) => site.recintoId === facility.id),
    ) ?? [];
  return (
    <section className="grid gap-4">
      <QueryFeedback
        pending={sites.isPending}
        error={sites.error}
        empty={sites.data?.sites.length === 0}
      >
        Todavía no hay recintos de depósito configurados.
      </QueryFeedback>
      {canManage && (
        <QueryFeedback pending={uoms.isPending} error={uoms.error} />
      )}
      {sites.data?.sites.map((item) => (
        <article key={item.id} className={panel}>
          <div>
            <h2 className="font-semibold">{item.recintoName}</h2>
            <p className="text-sm text-muted-foreground">
              {item.authorized
                ? "Habilitación vigente"
                : "Sin habilitación vigente"}{" "}
              · {item.occupiedUnits} ocupadas + {item.reservedUnits} reservadas
              de {item.capacityUnits} {item.capacityUom}
            </p>
          </div>
          {canManage && uoms.data && (
            <SiteForm
              key={item.rowVersion}
              item={item}
              facilities={{}}
              units={units}
              refresh={sites.refetch}
            />
          )}
        </article>
      ))}
      {canManage && uoms.data && available.length > 0 && (
        <section className={panel}>
          <h2 className="font-semibold">Configurar capacidad de un recinto</h2>
          <SiteForm
            key={available.map((item) => item.id).join(",")}
            facilities={Object.fromEntries(
              available.map((item) => [item.id, item.name]),
            )}
            units={units}
            refresh={sites.refetch}
          />
        </section>
      )}
      {canManage && (
        <Link
          href="/app/organizacion"
          className="justify-self-start text-sm underline underline-offset-4"
        >
          Gestionar recintos y habilitaciones
        </Link>
      )}
    </section>
  );
}

export function DepositWorkspace({
  initial = "contracts",
}: {
  initial?: View;
}) {
  const { profile } = usePurchasingScope();
  const agd = profile.memberships.some(
    (item) =>
      item.organizationId === profile.active?.organizationId &&
      item.kind === "agd",
  );
  const [view, setView] = useState<View>(initial);
  const [source, setSource] = useState<Contract>();
  if (!profile.permissions.includes("agd.contract.read"))
    return <p>Tu rol no tiene acceso a los contratos de depósito.</p>;
  return (
    <section className="grid gap-5">
      <ModuleTitle>{agd ? "Depósito y almacén" : "Mis depósitos"}</ModuleTitle>
      <nav aria-label="Depósito" className="flex flex-wrap gap-2">
        {(["contracts", "inbounds", ...(agd ? ["sites"] : [])] as View[]).map(
          (item) => (
            <Button
              key={item}
              variant={view === item ? "default" : "outline"}
              aria-pressed={view === item}
              onClick={() => {
                setSource(undefined);
                setView(item);
              }}
            >
              {labels[item]}
            </Button>
          ),
        )}
      </nav>
      {view === "contracts" && (
        <ContractsView
          goToInbound={(item) => {
            setSource(item);
            setView("inbounds");
          }}
        />
      )}
      {view === "inbounds" && (
        <InboundsView key={source?.id ?? "orders"} source={source} />
      )}
      {view === "sites" && agd && <SitesView />}
    </section>
  );
}
