"use client";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  publicCertificate,
  verification,
} from "@repo/contracts/lms/certificates";
import { api, ApiError } from "@/lib/api/client";
import { Button } from "@repo/ui/components/button";
import { Field, statusText } from "@/components/forms/fields";
export function Verify({ code = "" }: { code?: string }) {
  const router = useRouter();
  const valid = verification.safeParse({ code }).success;
  const q = useQuery({
    queryKey: ["verify-certificate", code],
    enabled: valid,
    staleTime: 0,
    retry: false,
    queryFn: ({ signal }) =>
      api(`/v1/lms/verify/${code}`, { schema: publicCertificate, signal }),
  });
  const c = q.data;
  const unknown =
    !!code &&
    (!valid || (q.error instanceof ApiError && q.error.status === 404));
  return (
    <main className="mx-auto grid max-w-2xl gap-6 px-5 py-10">
      <h1 className="text-3xl font-semibold tracking-tight">
        Verificar constancia
      </h1>
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const token = String(new FormData(e.currentTarget).get("code"))
            .trim()
            .toLowerCase();
          if (token === code) void q.refetch();
          else router.push("/constancias/" + token);
        }}
      >
        <Field
          name="code"
          label="Código de verificación"
          defaultValue={code}
          required
          pattern="[a-fA-F0-9]{32}"
          title="32 caracteres hexadecimales"
          autoComplete="off"
        />
        <Button>Verificar</Button>
      </form>
      {unknown ? (
        <p role="alert">No encontramos una constancia con ese código.</p>
      ) : q.error ? (
        <p role="alert">{statusText(q.error)}</p>
      ) : q.isFetching ? (
        <p>Consultando el registro…</p>
      ) : (
        c && (
          <article className="grid gap-2 rounded-xl border bg-card p-6 wrap-anywhere">
            <strong
              className={
                c.status === "vigente"
                  ? "text-emerald-700 dark:text-emerald-300"
                  : "text-destructive"
              }
            >
              Constancia {c.status}
            </strong>
            <h2 className="text-xl font-medium">{c.course}</h2>
            <p>Titular · {c.holder}</p>
            <p>Emisión · {c.issuedOn}</p>
            <p>Vigencia · {c.validUntil ?? "Sin vencimiento"}</p>
          </article>
        )
      )}
      <p className="text-sm text-muted-foreground">
        Esta constancia acredita formación interna. No otorga una licencia ni
        una autorización legal.
      </p>
    </main>
  );
}
