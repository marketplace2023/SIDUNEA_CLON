import { parseArgs } from "node:util";
import { createPlatformAdmin } from "./platform/bootstrap-admin.js";
import { readAdminConfig } from "./platform/config.js";

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { login: { type: "string" }, name: { type: "string" } },
  });
  const command = positionals[0];
  if (
    positionals.length !== 1 ||
    (command !== "create-platform-admin" &&
      command !== "create-market-moderator" &&
      command !== "create-support-agent") ||
    !values.login ||
    !values.name
  ) {
    throw new Error(
      "Uso: cli create-platform-admin|create-market-moderator|create-support-agent --login <usuario> --name <nombre>",
    );
  }
  const result = await createPlatformAdmin(
    readAdminConfig().DATABASE_OWNER_URL,
    {
      login: values.login,
      name: values.name,
    },
    command === "create-market-moderator"
      ? "moderador"
      : command === "create-support-agent"
        ? "soporte"
        : "superadmin",
  );
  console.log("Cuenta inicial creada. Guarda su contraseña temporal:");
  console.log(result.password);
} catch (error) {
  console.error(
    error instanceof Error
      ? error.message
      : "No se pudo crear el administrador.",
  );
  process.exitCode = 1;
}
