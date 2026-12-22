"use client";
import { ModuleTitle } from "@/components/shell/module-title";
import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { sessionList } from "@repo/contracts/identity/auth";
import { Button } from "@repo/ui/components/button";
import { api } from "@/lib/api/client";
import { Field, FormError, statusText, value } from "@/components/forms/fields";
import { useWorkspace } from "@/components/shell/workspace";

export default function Settings() {
  const me = useWorkspace();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const sessions = useQuery({
    queryKey: [
      me.active?.organizationId ?? null,
      me.active?.recintoId ?? null,
      "sessions",
    ],
    queryFn: ({ signal }) =>
      api("/v1/auth/sessions", { schema: sessionList, signal }),
  });
  async function action(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await work();
    } catch (error) {
      setError(statusText(error));
    } finally {
      setBusy(false);
    }
  }
  function password(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget,
      data = new FormData(form);
    void action(async () => {
      await api("/v1/auth/password", {
        method: "POST",
        schema: z.void(),
        body: {
          currentPassword: value(data, "current"),
          newPassword: value(data, "new"),
        },
      });
      form.reset();
      setNotice("Contraseña actualizada. Se cerraron tus otras sesiones.");
      await sessions.refetch();
    });
  }
  return (
    <section className="max-w-4xl space-y-5">
      <ModuleTitle>Configuración</ModuleTitle>
      <FormError error={error} />
      {notice && <p role="status">{notice}</p>}
      <section className="space-y-3 rounded-xl border p-5">
        <h2 className="font-semibold">Segundo factor</h2>
        {me.mfaConfigured ? (
          <p className="text-sm">
            Autenticador activo. Conserva los códigos de respaldo que recibiste
            al configurarlo.
          </p>
        ) : (
          <Button asChild variant="outline">
            <Link href="/conectarse?configurar=1&volver=%2Fapp%2Fconfiguracion">
              Configurar autenticador
            </Link>
          </Button>
        )}
      </section>
      <div className="grid gap-5 md:grid-cols-2">
        <form
          className="grid content-start gap-4 rounded-xl border p-5"
          onSubmit={password}
        >
          <h2 className="font-semibold">Cambiar contraseña</h2>
          <Field
            label="Contraseña actual"
            name="current"
            type="password"
            required
            autoComplete="current-password"
          />
          <Field
            label="Nueva contraseña"
            name="new"
            type="password"
            required
            minLength={12}
            autoComplete="new-password"
          />
          <Button type="submit" disabled={busy}>
            Actualizar contraseña
          </Button>
        </form>
        <section className="space-y-3 rounded-xl border p-5">
          <h2 className="font-semibold">Sesiones activas</h2>
          {sessions.isPending ? (
            <p role="status">Cargando sesiones…</p>
          ) : sessions.error ? (
            <FormError error={statusText(sessions.error)} />
          ) : (
            <ul className="divide-y">
              {sessions.data?.map((session) => (
                <li key={session.id} className="space-y-2 py-3 text-sm">
                  <p>
                    {session.current ? "Sesión actual" : "Otra sesión"} ·{" "}
                    {new Date(session.lastSeenAt).toLocaleString("es-VE")}
                  </p>
                  {!session.current && (
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        void action(async () => {
                          await api(`/v1/auth/sessions/${session.id}`, {
                            method: "DELETE",
                            schema: z.void(),
                          });
                          await sessions.refetch();
                        })
                      }
                    >
                      Cerrar esta sesión
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </section>
  );
}
