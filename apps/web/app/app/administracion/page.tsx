"use client";
import { ModuleTitle } from "@/components/shell/module-title";
import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { organizationResult } from "@repo/contracts/identity/organizations";
import { pendingAccount } from "@repo/contracts/identity/organization-routes";
import {
  recoveryCodeResult,
  recoveryRequestRow,
} from "@repo/contracts/identity/recovery";
import { Button } from "@repo/ui/components/button";
import { api } from "@/lib/api/client";
import {
  Field,
  FormError,
  inputStyle,
  statusText,
  value,
} from "@/components/forms/fields";
import { useWorkspace } from "@/components/shell/workspace";
import { Authorizations } from "@/components/forms/authorizations";
import { ExchangeRates } from "@/components/forms/exchange-rates";

const reviewRow = organizationResult.extend({
  rifVersionId: z.uuid().nullable(),
  documentId: z.uuid().optional(),
  evidenceRowVersion: z.number().int().optional(),
});
export default function Administration() {
  const profile = useWorkspace();
  const scope = [
    profile.active?.organizationId ?? null,
    profile.active?.recintoId ?? null,
  ];
  const verify =
    profile.permissions.includes("identity.org.verify") &&
    profile.memberships.some(
      (member) =>
        member.organizationId === profile.active?.organizationId &&
        member.kind === "plataforma",
    );
  const recovery =
    verify && profile.permissions.includes("identity.recovery.approve");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState<string>();
  const [companyStatus, setCompanyStatus] = useState("en_revision");
  const companies = useQuery({
    queryKey: [...scope, "company-review", companyStatus],
    enabled: verify,
    queryFn: ({ signal }) =>
      api(`/v1/platform/organizations?status=${companyStatus}`, {
        schema: z.array(reviewRow),
        signal,
      }),
  });
  const accounts = useQuery({
    queryKey: [...scope, "pending-accounts"],
    enabled: verify,
    queryFn: ({ signal }) =>
      api("/v1/platform/users?status=pendiente", {
        schema: z.array(pendingAccount),
        signal,
      }),
  });
  const recoveries = useQuery({
    queryKey: [...scope, "recoveries"],
    enabled: recovery,
    queryFn: ({ signal }) =>
      api("/v1/platform/recovery-requests", {
        schema: z.array(recoveryRequestRow),
        signal,
      }),
  });
  async function action(work: () => Promise<void>) {
    setError("");
    setBusy(true);
    try {
      await work();
    } catch (error) {
      setError(statusText(error));
    } finally {
      setBusy(false);
    }
  }
  function review(
    event: FormEvent<HTMLFormElement>,
    row: z.output<typeof reviewRow>,
  ) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent)
      .submitter as HTMLButtonElement | null;
    const result = submitter?.value ?? "verificada";
    const reason = value(new FormData(event.currentTarget), "reason").trim();
    void action(async () => {
      await api(`/v1/platform/organizations/${row.id}/review`, {
        method: "POST",
        schema: organizationResult,
        ifMatch: row.rowVersion,
        body: {
          result,
          rifVersionId: row.rifVersionId,
          evidenceRowVersion: row.evidenceRowVersion,
          ...(reason ? { reason } : {}),
        },
      });
      await companies.refetch();
    });
  }
  function changeCompany(
    event: FormEvent<HTMLFormElement>,
    row: z.output<typeof reviewRow>,
  ) {
    event.preventDefault();
    const reason = value(new FormData(event.currentTarget), "reason");
    const transition = row.status === "verificada" ? "suspend" : "reactivate";
    void action(async () => {
      await api(`/v1/platform/organizations/${row.id}/${transition}`, {
        method: "POST",
        schema: organizationResult,
        ifMatch: row.rowVersion,
        body: { reason },
      });
      await companies.refetch();
    });
  }
  return (
    <section className="space-y-5">
      <ModuleTitle>Administración</ModuleTitle>
      {verify && <ExchangeRates />}
      {profile.memberships.some(
        (member) =>
          member.organizationId === profile.active?.organizationId &&
          member.kind === "plataforma",
      ) && <Authorizations platform />}
      {!verify ? (
        <p>No tienes acceso a la administración de plataforma.</p>
      ) : (
        <>
          <FormError error={error} />
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="space-y-3 rounded-xl border p-5">
              <h2 className="font-semibold">Empresas</h2>
              <label className="grid gap-1 text-sm">
                Estado de empresa
                <select
                  className={inputStyle}
                  value={companyStatus}
                  onChange={(event) => setCompanyStatus(event.target.value)}
                >
                  <option value="en_revision">En revisión</option>
                  <option value="observada">Observadas</option>
                  <option value="verificada">Verificadas</option>
                  <option value="suspendida">Suspendidas</option>
                </select>
              </label>
              {companies.isPending ? (
                <p role="status">Cargando empresas…</p>
              ) : companies.error ? (
                <FormError error={statusText(companies.error)} />
              ) : companies.data?.length ? (
                <ul className="divide-y">
                  {companies.data.map((row) => (
                    <li key={row.id} className="space-y-2 py-3">
                      <p>
                        <strong>{row.legalName}</strong> · {row.taxId}
                      </p>
                      {row.status === "en_revision" &&
                        (row.documentId ? (
                          <Link
                            className="text-sm underline"
                            href={`/app/documentos/${row.documentId}`}
                          >
                            Consultar expediente del RIF
                          </Link>
                        ) : (
                          <p className="text-sm text-muted-foreground">
                            El RIF no está disponible en este contexto.
                          </p>
                        ))}
                      {row.status === "en_revision" &&
                        row.rifVersionId &&
                        row.evidenceRowVersion && (
                          <form
                            onSubmit={(event) => review(event, row)}
                            className="grid gap-2"
                          >
                            <Field
                              label="Motivo (obligatorio para observar)"
                              name="reason"
                            />
                            <div className="flex gap-2">
                              <Button
                                type="submit"
                                disabled={busy}
                                value="verificada"
                              >
                                Verificar
                              </Button>
                              <Button
                                variant="outline"
                                type="submit"
                                disabled={busy}
                                value="observada"
                              >
                                Observar
                              </Button>
                            </div>
                          </form>
                        )}
                      {(row.status === "verificada" ||
                        row.status === "suspendida") && (
                        <form
                          onSubmit={(event) => changeCompany(event, row)}
                          className="grid gap-2"
                        >
                          <Field
                            label="Motivo del cambio"
                            name="reason"
                            required
                            minLength={3}
                            maxLength={1000}
                          />
                          <Button
                            type="submit"
                            variant="outline"
                            disabled={busy}
                          >
                            {row.status === "verificada"
                              ? "Suspender empresa"
                              : "Reactivar empresa"}
                          </Button>
                        </form>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No hay empresas con este estado.</p>
              )}
            </section>
            <section className="space-y-3 rounded-xl border p-5">
              <h2 className="font-semibold">Cuentas pendientes</h2>
              {accounts.isPending ? (
                <p role="status">Cargando cuentas…</p>
              ) : accounts.error ? (
                <FormError error={statusText(accounts.error)} />
              ) : accounts.data?.length ? (
                <ul className="divide-y">
                  {accounts.data.map((row) => (
                    <li
                      key={row.id}
                      className="flex items-center justify-between gap-2 py-3"
                    >
                      <p>
                        {row.fullName}{" "}
                        <span className="text-sm text-muted-foreground">
                          · {row.login}
                        </span>
                      </p>
                      <Button
                        disabled={busy}
                        variant="outline"
                        onClick={() =>
                          void action(async () => {
                            await api(`/v1/platform/users/${row.id}/activate`, {
                              method: "POST",
                              schema: z.void(),
                            });
                            await accounts.refetch();
                          })
                        }
                      >
                        Activar cuenta
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No hay cuentas pendientes.</p>
              )}
            </section>
            {recovery && (
              <section className="space-y-3 rounded-xl border p-5">
                <h2 className="font-semibold">Recuperación de cuentas</h2>
                {code && (
                  <div className="space-y-2 rounded-md border p-3 text-sm">
                    <p role="status">
                      Código de un solo uso, válido 30 minutos.
                    </p>
                    <p className="break-all font-mono">{code}</p>
                    <Button
                      variant="outline"
                      onClick={() => setCode(undefined)}
                    >
                      Ocultar código
                    </Button>
                  </div>
                )}
                {recoveries.isPending ? (
                  <p role="status">Cargando solicitudes…</p>
                ) : recoveries.error ? (
                  <FormError error={statusText(recoveries.error)} />
                ) : recoveries.data?.length ? (
                  <ul className="divide-y">
                    {recoveries.data.map((row) => (
                      <li key={row.id} className="space-y-2 py-3">
                        <p>
                          <strong>{row.login}</strong>
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {row.reason}
                        </p>
                        <form
                          className="grid gap-2"
                          onSubmit={(event) => {
                            event.preventDefault();
                            const form = new FormData(event.currentTarget);
                            const submitter = (event.nativeEvent as SubmitEvent)
                              .submitter as HTMLButtonElement | null;
                            void action(async () => {
                              if (submitter?.value === "reject") {
                                await api(
                                  `/v1/platform/recovery-requests/${row.id}/reject`,
                                  {
                                    method: "POST",
                                    schema: z.void(),
                                    body: { reason: value(form, "reason") },
                                  },
                                );
                              } else {
                                const result = await api(
                                  `/v1/platform/recovery-requests/${row.id}/approve`,
                                  {
                                    method: "POST",
                                    schema: recoveryCodeResult,
                                    body: {
                                      resetMfa: form.get("reset") === "on",
                                    },
                                  },
                                );
                                setCode(result.code);
                              }
                              await recoveries.refetch();
                            });
                          }}
                        >
                          <label className="flex gap-2 text-sm">
                            <input type="checkbox" name="reset" /> Restablecer
                            segundo factor al completar el canje
                          </label>
                          <Field label="Motivo si rechazas" name="reason" />
                          <div className="flex gap-2">
                            <Button
                              disabled={busy}
                              type="submit"
                              value="approve"
                            >
                              Aprobar
                            </Button>
                            <Button
                              disabled={busy}
                              variant="outline"
                              type="submit"
                              value="reject"
                            >
                              Rechazar
                            </Button>
                          </div>
                        </form>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>No hay solicitudes pendientes.</p>
                )}
              </section>
            )}
          </div>
        </>
      )}
    </section>
  );
}
