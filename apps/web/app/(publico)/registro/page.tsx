"use client";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Button } from "@repo/ui/components/button";
import { IconArrowRight, IconCheck } from "@repo/ui/components/portal-icons";
import { received } from "@repo/contracts/identity/auth";
import { api } from "@/lib/api/client";
import { Field, FormError, statusText, value } from "@/components/forms/fields";
import { AccessFrame } from "@/components/portal/access-frame";
import { AccessPassword } from "@/components/portal/access-password";

export default function RegisterPage() {
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const code = value(data, "invitation").trim();
    setPending(true);
    setError("");
    try {
      await api("/v1/auth/register", {
        schema: received,
        method: "POST",
        body: {
          login: value(data, "login").trim().toLowerCase(),
          fullName: value(data, "name"),
          password: value(data, "password"),
          ...(code ? { invitationCode: code } : {}),
        },
      });
      setSent(true);
    } catch (error) {
      setError(statusText(error));
    } finally {
      setPending(false);
    }
  }
  return (
    <AccessFrame
      mode="signup"
      title={sent ? "Solicitud recibida" : "Crear cuenta"}
      description={
        sent
          ? "Revisa el siguiente paso para entrar a tu organización."
          : "Completa tus datos para solicitar acceso al ecosistema AGD."
      }
    >
      {sent ? (
        <div className="space-y-4">
          <div
            role="status"
            className="flex items-start gap-3 rounded-xl border border-[#c7e1d7] bg-[#ebf7f1] p-4 text-sm leading-relaxed text-[#164c3a]"
          >
            <IconCheck className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
            <p>
              Solicitud recibida. Si usaste una invitación válida, puedes
              entrar. Si te registraste sin invitación, espera la activación de
              plataforma.
            </p>
          </div>
          <Button
            asChild
            className="h-11 bg-agd-blue px-4 text-white hover:bg-agd-ink"
          >
            <Link href="/conectarse">
              Ir al inicio de sesión <IconArrowRight aria-hidden="true" />
            </Link>
          </Button>
        </div>
      ) : (
        <form
          onSubmit={submit}
          className="grid gap-4 [&_input]:h-11 [&_input]:border-[#c7d6e7] [&_input]:focus-visible:ring-agd-blue"
        >
          <Field
            label="Nombre completo"
            name="name"
            required
            maxLength={120}
            autoComplete="name"
          />
          <Field
            label="Usuario"
            name="login"
            required
            minLength={3}
            maxLength={60}
            pattern="[a-zA-Z0-9._-]+"
            autoComplete="username"
          />
          <div className="space-y-1.5">
            <AccessPassword
              label="Contraseña"
              name="password"
              minLength={12}
              maxLength={128}
              required
              autoComplete="new-password"
              aria-describedby="requisito-contrasena"
            />
            <p id="requisito-contrasena" className="text-xs text-[#435a73]">
              Usa al menos 12 caracteres y evita incluir tu usuario.
            </p>
          </div>
          <div className="space-y-1.5 rounded-xl border border-agd-line bg-agd-mist p-3">
            <Field
              label="Código de invitación (opcional)"
              name="invitation"
              maxLength={128}
              aria-describedby="ayuda-invitacion"
            />
            <p id="ayuda-invitacion" className="text-xs text-[#435a73]">
              Si te invitaron a una organización, pega aquí el código.
            </p>
          </div>
          <FormError error={error} />
          <Button
            size="lg"
            disabled={pending}
            type="submit"
            className="h-11 justify-between bg-agd-blue px-4 font-semibold text-white hover:bg-agd-ink"
          >
            {pending ? "Enviando…" : "Crear cuenta"}
            <IconArrowRight aria-hidden="true" />
          </Button>
          <p className="border-t border-agd-line pt-4 text-sm text-[#435a73]">
            ¿Ya tienes una cuenta?{" "}
            <Link
              href="/conectarse"
              className="font-semibold text-agd-blue underline-offset-4 hover:underline"
            >
              Iniciar sesión
            </Link>
          </p>
        </form>
      )}
    </AccessFrame>
  );
}
