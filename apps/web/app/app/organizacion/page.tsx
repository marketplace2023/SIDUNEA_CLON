"use client";
import { ModuleTitle } from "@/components/shell/module-title";
import { Competencies } from "@/components/lms/certificates";
import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { organizationResult } from "@repo/contracts/identity/organizations";
import { recintoResult } from "@repo/contracts/identity/recintos";
import {
  invitationResult,
  inviteWithCode,
  memberResult,
} from "@repo/contracts/identity/members";
import { roleResult } from "@repo/contracts/identity/organization-routes";
import { Button } from "@repo/ui/components/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@repo/ui/components/card";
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
import { DocumentGrants } from "@/components/forms/document-grants";

export default function OrganizationPage() {
  const profile = useWorkspace();
  const scope = [
    profile.active?.organizationId ?? null,
    profile.active?.recintoId ?? null,
  ];
  const canManage = profile.permissions.includes("identity.org.manage");
  const canManageFacilities = profile.permissions.includes(
    "identity.recinto.manage",
  );
  const canReadMembers = profile.permissions.includes("identity.member.read");
  const canManageMembers = profile.permissions.includes(
    "identity.member.manage",
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [invite, setInvite] = useState("");
  const org = useQuery({
    queryKey: [...scope, "org"],
    enabled: !!profile.active,
    queryFn: ({ signal }) =>
      api("/v1/organizations/current", { schema: organizationResult, signal }),
  });
  const sites = useQuery({
    queryKey: [...scope, "recintos"],
    enabled: !!profile.active,
    queryFn: ({ signal }) =>
      api("/v1/recintos", { schema: z.array(recintoResult), signal }),
  });
  const members = useQuery({
    queryKey: [...scope, "members"],
    enabled: canReadMembers,
    queryFn: ({ signal }) =>
      api("/v1/organizations/current/members", {
        schema: z.array(memberResult),
        signal,
      }),
  });
  const roles = useQuery({
    queryKey: [...scope, "roles"],
    enabled: canManageMembers,
    queryFn: ({ signal }) =>
      api("/v1/roles", { schema: z.array(roleResult), signal }),
  });
  const invitations = useQuery({
    queryKey: [...scope, "invitations"],
    enabled: canManageMembers,
    queryFn: ({ signal }) =>
      api("/v1/organizations/current/invitations", {
        schema: z.array(invitationResult),
        signal,
      }),
  });
  async function action(work: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (error) {
      setError(statusText(error));
    } finally {
      setBusy(false);
    }
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (!org.data) return;
    const version = org.data.rowVersion;
    void action(async () => {
      await api("/v1/organizations/current", {
        method: "PATCH",
        schema: organizationResult,
        ifMatch: version,
        body: {
          legalName: value(data, "legal"),
          tradeName: value(data, "name"),
          taxId: value(data, "rif"),
        },
      });
      await org.refetch();
    });
  }
  function facility(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget,
      data = new FormData(form);
    void action(async () => {
      await api("/v1/recintos", {
        method: "POST",
        schema: recintoResult,
        body: {
          code: value(data, "code"),
          name: value(data, "name"),
          address: value(data, "address"),
          kind: value(data, "kind"),
        },
      });
      form.reset();
      await sites.refetch();
    });
  }
  function updateFacility(
    event: FormEvent<HTMLFormElement>,
    site: z.output<typeof recintoResult>,
  ) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void action(async () => {
      await api(`/v1/recintos/${site.id}`, {
        method: "PATCH",
        schema: recintoResult,
        ifMatch: site.rowVersion,
        body: {
          name: value(data, "name"),
          address: value(data, "address"),
          active: data.has("active"),
        },
      });
      await sites.refetch();
    });
  }
  function inviteMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget,
      data = new FormData(form);
    const role = roles.data?.find((row) => row.code === value(data, "role"));
    void action(async () => {
      const response = await api("/v1/organizations/current/invitations", {
        method: "POST",
        schema: inviteWithCode,
        body: {
          login: value(data, "login").trim().toLowerCase(),
          roleCode: value(data, "role"),
          ...(role?.scope === "recinto" && value(data, "site")
            ? { recintoId: value(data, "site") }
            : {}),
        },
      });
      setInvite(response.code);
      form.reset();
      await invitations.refetch();
    });
  }
  function revoke(
    event: FormEvent<HTMLFormElement>,
    member: z.output<typeof memberResult>,
  ) {
    event.preventDefault();
    const reason = value(new FormData(event.currentTarget), "reason");
    void action(async () => {
      await api(
        ("/v1/memberships/" + member.id + "/revoke") as `/v1/${string}`,
        {
          method: "POST",
          schema: z.void(),
          ifMatch: member.rowVersion,
          body: { reason },
        },
      );
      await members.refetch();
    });
  }
  if (!profile.active) return <p>Selecciona una organización primero.</p>;
  return (
    <section className="space-y-5">
      <ModuleTitle>Organización</ModuleTitle>
      <FormError error={error || (org.error ? statusText(org.error) : "")} />
      {profile.permissions.includes("lms.competency.validate") && (
        <Competencies />
      )}
      {canManageFacilities && <Authorizations sites={sites.data} />}
      {org.isPending && <p role="status">Cargando organización…</p>}
      {org.data && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Datos de empresa</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm">
                Estado: {org.data.status.replaceAll("_", " ")}
              </p>
              {canManage ? (
                <form
                  key={org.data.rowVersion}
                  onSubmit={save}
                  className="grid gap-3"
                >
                  <Field
                    label="Razón social"
                    name="legal"
                    required
                    defaultValue={org.data.legalName}
                  />
                  <Field
                    label="Nombre comercial"
                    name="name"
                    required
                    defaultValue={org.data.tradeName}
                  />
                  <Field
                    label="RIF"
                    name="rif"
                    required
                    defaultValue={org.data.taxId}
                  />
                  <Button type="submit" disabled={busy}>
                    Guardar datos
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void org.refetch()}
                  >
                    Actualizar datos
                  </Button>
                </form>
              ) : (
                <dl className="space-y-3 text-sm">
                  <div>
                    <dt>Razón social</dt>
                    <dd>{org.data.legalName}</dd>
                  </div>
                  <div>
                    <dt>Nombre comercial</dt>
                    <dd>{org.data.tradeName}</dd>
                  </div>
                  <div>
                    <dt>RIF</dt>
                    <dd>{org.data.taxId}</dd>
                  </div>
                </dl>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Recintos</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {sites.isPending ? (
                <p role="status">Cargando recintos…</p>
              ) : sites.error ? (
                <FormError error={statusText(sites.error)} />
              ) : sites.data?.length ? (
                <ul className="divide-y">
                  {sites.data.map((item) => (
                    <li key={item.id} className="py-2 text-sm">
                      <strong>{item.name}</strong> · {item.code} ·{" "}
                      {item.active ? "Activo" : "Inactivo"}
                      {canManageFacilities && (
                        <details className="mt-2">
                          <summary className="w-fit cursor-pointer underline">
                            Editar recinto
                          </summary>
                          <form
                            key={item.rowVersion}
                            className="mt-2 grid gap-3"
                            onSubmit={(event) => updateFacility(event, item)}
                          >
                            <Field
                              name="name"
                              label="Nombre del recinto"
                              defaultValue={item.name}
                              required
                              maxLength={120}
                            />
                            <Field
                              name="address"
                              label="Dirección"
                              defaultValue={item.address}
                              required
                              maxLength={300}
                            />
                            <label className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                name="active"
                                defaultChecked={item.active}
                              />{" "}
                              Activo
                            </label>
                            <Button
                              type="submit"
                              variant="outline"
                              disabled={busy}
                            >
                              Guardar recinto
                            </Button>
                          </form>
                        </details>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Todavía no hay recintos.
                </p>
              )}
              {canManageFacilities && !profile.active.recintoId && (
                <form onSubmit={facility} className="grid gap-3">
                  <Field
                    label="Código de recinto"
                    name="code"
                    required
                    maxLength={40}
                  />
                  <Field
                    label="Nombre del recinto"
                    name="name"
                    required
                    maxLength={120}
                  />
                  <Field
                    label="Dirección"
                    name="address"
                    required
                    maxLength={300}
                  />
                  <label className="grid gap-1 text-sm">
                    Tipo de recinto
                    <select name="kind" className={inputStyle}>
                      <option value="almacen">Almacén</option>
                      <option value="terminal">Terminal</option>
                      <option value="oficina">Oficina</option>
                      <option value="aula">Aula</option>
                    </select>
                  </label>
                  <Button type="submit" disabled={busy}>
                    Agregar recinto
                  </Button>
                </form>
              )}
            </CardContent>
          </Card>
          {canReadMembers && (
            <Card>
              <CardHeader>
                <CardTitle>Personal</CardTitle>
              </CardHeader>
              <CardContent>
                {members.isPending ? (
                  <p role="status">Cargando miembros…</p>
                ) : members.error ? (
                  <FormError error={statusText(members.error)} />
                ) : (
                  <ul className="divide-y">
                    {members.data?.map((member) => (
                      <li key={member.id} className="space-y-2 py-3 text-sm">
                        <p>
                          <strong>{member.name}</strong> · {member.roleCode} ·{" "}
                          {member.status}
                        </p>
                        {canManageMembers && member.status === "activa" && (
                          <form
                            onSubmit={(event) => revoke(event, member)}
                            className="flex flex-wrap items-end gap-2"
                          >
                            <Field
                              label="Motivo de revocación"
                              name="reason"
                              required
                              minLength={3}
                            />
                            <Button
                              type="submit"
                              variant="outline"
                              disabled={busy}
                            >
                              Revocar
                            </Button>
                          </form>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          )}
          {canManageMembers && (
            <Card>
              <CardHeader>
                <CardTitle>Invitar a una persona</CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={inviteMember} className="grid gap-3">
                  <Field label="Usuario" name="login" required />
                  <label className="grid gap-1 text-sm">
                    Rol
                    <select className={inputStyle} name="role" required>
                      <option value="">Elige un rol</option>
                      {roles.data
                        ?.filter((role) => role.scope !== "plataforma")
                        .map((role) => (
                          <option key={role.id} value={role.code}>
                            {role.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label className="grid gap-1 text-sm">
                    Recinto (para roles de recinto)
                    <select className={inputStyle} name="site">
                      <option value="">Ninguno</option>
                      {sites.data?.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Button type="submit" disabled={busy}>
                    Generar invitación
                  </Button>
                </form>
                {invite && (
                  <p
                    role="status"
                    className="mt-4 break-all rounded-lg border p-3 text-sm"
                  >
                    Código de un solo uso:{" "}
                    <span className="font-mono">{invite}</span>
                  </p>
                )}
                {invitations.isPending && (
                  <p role="status">Cargando invitaciones…</p>
                )}
                <FormError
                  error={invitations.error ? statusText(invitations.error) : ""}
                />
                <ul className="divide-y">
                  {invitations.data?.map((item) => (
                    <li key={item.id} className="space-y-1 py-3 text-sm">
                      <p>
                        {item.login} · {item.roleCode}
                      </p>
                      <Button
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          void action(async () => {
                            await api(
                              `/v1/organizations/current/invitations/${item.id}`,
                              { method: "DELETE", schema: z.void() },
                            );
                            setInvite("");
                            await invitations.refetch();
                          })
                        }
                      >
                        Anular invitación
                      </Button>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </div>
      )}
      {profile.permissions.includes("identity.grant.manage") && (
        <DocumentGrants />
      )}
    </section>
  );
}
