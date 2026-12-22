"use client";
import { useSearchParams } from "next/navigation";
import { roleHomes, isRole } from "@repo/contracts/identity/role-homes";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { z } from "zod";
import {
  confirmResult,
  loginResult,
  meResult,
  received,
  setupResult,
  type NextStep,
} from "@repo/contracts/identity/auth";
import { Button } from "@repo/ui/components/button";
import { ShimmerButton } from "@repo/ui/components/shimmer-button";
import { IconArrowRight } from "@repo/ui/components/portal-icons";
import { panels } from "@repo/contracts/ops/dashboards";
import { api } from "@/lib/api/client";
import { Field, FormError, statusText, value } from "@/components/forms/fields";
import { AccessFrame } from "@/components/portal/access-frame";
import { AccessPassword } from "@/components/portal/access-password";

type Step =
  "login" | "mfa_ack" | "recover" | "complete" | Exclude<NextStep, "app">;

export default function SignInPage() {
  return (
    <Suspense fallback={<p role="status">Abriendo acceso…</p>}>
      <SignIn />
    </Suspense>
  );
}
function SignIn() {
  const [step, setStep] = useState<Step>("login");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [setup, setSetup] = useState<z.output<typeof setupResult>>();
  const [codes, setCodes] = useState<string[]>([]);
  const [backup, setBackup] = useState(false);
  const returnPath = useSearchParams().get("volver");
  const targetRole = returnPath?.match(/^\/app\/perfiles\/([a-z_]+)$/)?.[1];
  const destination =
    targetRole && isRole(targetRole)
      ? roleHomes[targetRole].name
      : returnPath?.startsWith("/app/paneles?")
        ? panels.find(
            ([code]) =>
              code ===
              new URLSearchParams(returnPath.split("?")[1]).get("panel"),
          )?.[1]
        : Object.values(roleHomes).find(
            (home) => home.path === returnPath?.split("?")[0],
          )?.name;

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const configure = query.get("configurar") === "1";
    if (!configure && query.get("continuar") !== "1") return;
    const abort = new AbortController();
    void api("/v1/auth/me", { schema: meResult, signal: abort.signal })
      .then((session) => {
        if (session.next !== "app") setStep(session.next);
        else if (configure && !session.mfaConfigured) setStep("mfa_setup");
      })
      .catch(() => {
        // Without an active session the sign-in form is the entry point.
      });
    return () => abort.abort();
  }, []);

  async function enter() {
    const next = new URLSearchParams(window.location.search).get("volver");
    const local =
      next &&
      !next.includes("\\") &&
      (/^\/app(?:\/|$)/.test(next) ||
        /^\/servicios\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(next))
        ? next
        : (await api("/v1/auth/me", { schema: meResult })).homePath;
    window.location.assign(local);
  }
  async function follow(next: NextStep) {
    if (next === "app") await enter();
    else setStep(next);
  }
  function change(next: Step) {
    setStep(next);
    setError("");
    setNotice("");
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    setNotice("");
    try {
      switch (step) {
        case "login":
          await follow(
            (
              await api("/v1/auth/login", {
                method: "POST",
                schema: loginResult,
                body: {
                  login: value(data, "login").trim().toLowerCase(),
                  password: value(data, "password"),
                },
              })
            ).next,
          );
          break;
        case "change_password":
          await api("/v1/auth/password", {
            method: "POST",
            schema: z.void(),
            body: {
              currentPassword: value(data, "password"),
              newPassword: value(data, "new-password"),
            },
          });
          await follow((await api("/v1/auth/me", { schema: meResult })).next);
          break;
        case "mfa_setup":
          if (!setup) {
            setSetup(
              await api("/v1/auth/mfa/setup", {
                method: "POST",
                schema: setupResult,
                body: { password: value(data, "password") },
              }),
            );
            break;
          }
          setCodes(
            (
              await api("/v1/auth/mfa/confirm", {
                method: "POST",
                schema: confirmResult,
                body: { code: value(data, "code") },
              })
            ).recoveryCodes,
          );
          setSetup(undefined);
          setStep("mfa_ack");
          break;
        case "mfa_verify":
          await api("/v1/auth/mfa/verify", {
            method: "POST",
            schema: z.void(),
            body: backup
              ? { recoveryCode: value(data, "code").trim().toUpperCase() }
              : { code: value(data, "code") },
          });
          await enter();
          break;
        case "recover":
          await api("/v1/auth/recovery-requests", {
            method: "POST",
            schema: received,
            body: {
              login: value(data, "login").trim().toLowerCase(),
              reason: value(data, "reason"),
            },
          });
          setNotice(
            "Solicitud recibida. Contacta a plataforma por el canal interno para obtener tu código.",
          );
          break;
        case "complete":
          await api("/v1/auth/recovery/complete", {
            method: "POST",
            schema: z.void(),
            body: {
              login: value(data, "login").trim().toLowerCase(),
              code: value(data, "code"),
              newPassword: value(data, "new-password"),
            },
          });
          change("login");
          setNotice(
            "Contraseña actualizada. Inicia sesión con la nueva contraseña.",
          );
          break;
        case "mfa_ack":
          await enter();
          break;
      }
    } catch (error) {
      setError(statusText(error));
    } finally {
      setPending(false);
    }
  }

  const headings: Record<Step, string> = {
    login: "Iniciar sesión",
    change_password: "Cambiar contraseña temporal",
    mfa_setup: "Configurar segundo factor",
    mfa_verify: "Verificar segundo factor",
    mfa_ack: "Guarda tus códigos de respaldo",
    recover: "Solicitar recuperación",
    complete: "Usar código de recuperación",
  };
  const descriptions: Record<Step, string> = {
    login: "Usa tus credenciales para abrir el espacio de tu organización.",
    change_password: "Reemplaza tu contraseña temporal para continuar.",
    mfa_setup: "Vincula una aplicación de autenticación con tu cuenta.",
    mfa_verify:
      "Confirma tu identidad con el autenticador o un código de respaldo.",
    mfa_ack:
      "Conserva estos códigos para recuperar el acceso si pierdes tu autenticador.",
    recover:
      "Indica tu usuario y el motivo de la solicitud para que plataforma la revise.",
    complete: "Introduce el código que recibiste y elige una nueva contraseña.",
  };
  return (
    <AccessFrame
      mode="signin"
      title={headings[step]}
      description={descriptions[step]}
      destination={step === "login" ? destination : undefined}
    >
      <form
        key={step + (setup ? "-ready" : "") + (backup ? "-backup" : "")}
        onSubmit={submit}
        className="grid gap-4 [&_input]:h-11 [&_input]:border-[#c7d6e7] [&_input]:focus-visible:ring-agd-blue"
      >
        {["login", "recover", "complete"].includes(step) && (
          <Field
            label="Usuario"
            name="login"
            required
            autoComplete="username"
          />
        )}
        {(step === "login" ||
          step === "change_password" ||
          (step === "mfa_setup" && !setup)) && (
          <AccessPassword
            label={
              step === "change_password" ? "Contraseña actual" : "Contraseña"
            }
            name="password"
            required
            autoComplete="current-password"
          />
        )}
        {(step === "change_password" || step === "complete") && (
          <AccessPassword
            label="Nueva contraseña"
            name="new-password"
            minLength={12}
            maxLength={128}
            required
            autoComplete="new-password"
          />
        )}
        {step === "recover" && (
          <Field
            label="Motivo"
            name="reason"
            minLength={3}
            maxLength={1000}
            required
          />
        )}
        {step === "complete" && (
          <Field label="Código de recuperación" name="code" required />
        )}
        {step === "mfa_setup" && setup && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Escanea el código en tu aplicación de autenticación o introduce la
              clave manualmente.
            </p>
            <div className="w-fit rounded-xl bg-white p-4">
              <QRCodeSVG
                value={setup.otpauthUri}
                size={164}
                title="Código para enlazar el autenticador"
              />
            </div>
            <p className="break-all font-mono text-sm">{setup.secret}</p>
            <Field
              label="Código de seis dígitos"
              name="code"
              required
              pattern="[0-9]{6}"
              inputMode="numeric"
              autoComplete="one-time-code"
            />
          </div>
        )}
        {step === "mfa_verify" && (
          <Field
            label={backup ? "Código de respaldo" : "Código de seis dígitos"}
            name="code"
            required
            pattern={backup ? undefined : "[0-9]{6}"}
            inputMode={backup ? "text" : "numeric"}
            autoComplete="one-time-code"
          />
        )}
        {step === "mfa_ack" && (
          <div className="space-y-3">
            <p>Guárdalos en un lugar seguro. Cada código sirve una vez.</p>
            <ul className="grid grid-cols-2 gap-2 rounded-xl border p-4 font-mono text-sm">
              {codes.map((code) => (
                <li key={code}>{code}</li>
              ))}
            </ul>
          </div>
        )}
        <FormError error={error} />
        {notice && (
          <p role="status" className="rounded-lg border p-3 text-sm">
            {notice}
          </p>
        )}
        <ShimmerButton
          disabled={pending}
          type="submit"
          background="linear-gradient(110deg,#083d91,#0f766e)"
          shimmerColor="#a9ead9"
          borderRadius="12px"
          className="mt-1 h-12 w-full justify-between px-5 text-sm font-semibold disabled:opacity-70"
        >
          {pending
            ? "Procesando…"
            : step === "login"
              ? "Entrar"
              : step === "mfa_ack"
                ? "Ya guardé mis códigos"
                : step === "recover"
                  ? "Enviar solicitud"
                  : "Continuar"}
          <IconArrowRight aria-hidden="true" className="size-4" />
        </ShimmerButton>
      </form>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-agd-line pt-4 text-sm">
        {step === "mfa_verify" && (
          <Button
            variant="ghost"
            onClick={() => {
              setBackup(!backup);
              setError("");
            }}
          >
            {backup ? "Usar el autenticador" : "Usar código de respaldo"}
          </Button>
        )}
        {step === "login" && (
          <>
            <Button
              variant="ghost"
              className="px-0 text-agd-blue hover:bg-transparent hover:text-agd-ink"
              onClick={() => change("recover")}
            >
              Recuperar cuenta
            </Button>
            <Link
              className="self-center font-semibold text-agd-blue underline-offset-4 hover:underline"
              href="/registro"
            >
              Crear cuenta
            </Link>
          </>
        )}
        {step === "recover" && (
          <Button variant="outline" onClick={() => change("complete")}>
            Ya tengo un código
          </Button>
        )}
        {(step === "recover" || step === "complete") && (
          <Button variant="ghost" onClick={() => change("login")}>
            Volver
          </Button>
        )}
      </div>
    </AccessFrame>
  );
}
