import { z } from "zod";

const postgresUrl = z.url({ protocol: /^postgres(?:ql)?$/ });
const port = z.coerce.number().int().min(1).max(65535);
const services = z.object({
  CLAMAV_HOST: z.string().min(1),
  CLAMAV_PORT: port,
  CLAMAV_MAX_SCANS: z.coerce.number().int().min(1).max(64).optional(),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(200).optional(),
  FILES_DIR: z.string().min(1),
  FILES_BACKUP_DIR: z.string().min(1).optional(),
  LOG_LEVEL: z.enum([
    "fatal",
    "error",
    "warn",
    "info",
    "debug",
    "trace",
    "silent",
  ]),
});
const apiSchema = services.extend({
  DATABASE_URL: postgresUrl,
  WEB_ORIGIN: z
    .url({ protocol: /^https?$/ })
    .refine((v) => new URL(v).origin === v),
  PORT: port,
  API_PROCESSES: z.coerce.number().int().min(1).max(64).optional(),
  COOKIE_SECURE: z.stringbool(),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0),
  MFA_ENCRYPTION_KEY: z
    .base64()
    .refine((v) => Buffer.from(v, "base64").length === 32),
});
const workerSchema = services.extend({
  DATABASE_WORKER_URL: postgresUrl,
  WEB_ORIGIN: apiSchema.shape.WEB_ORIGIN.optional(),
});
const adminSchema = z.object({ DATABASE_OWNER_URL: postgresUrl });

export type ApiConfig = z.infer<typeof apiSchema>;
export type WorkerConfig = z.infer<typeof workerSchema>;
export type ServiceConfig = z.infer<typeof services>;

function readConfig<T extends z.ZodType>(
  schema: T,
  env: NodeJS.ProcessEnv,
): z.output<T> {
  const result = schema.safeParse(env);
  if (!result.success) {
    const fields = result.error.issues.map((issue) => issue.path.join("."));
    throw new Error("Configuración inválida: " + fields.join(", "));
  }
  return result.data;
}

export const readApiConfig = (env = process.env) => readConfig(apiSchema, env);
// The limits apply to the whole service, so its processes divide them.
export function shareLimits(config: ApiConfig): ApiConfig {
  const processes = config.API_PROCESSES ?? 1;
  const share = (total: number) => Math.max(1, Math.floor(total / processes));
  return {
    ...config,
    CLAMAV_MAX_SCANS: share(config.CLAMAV_MAX_SCANS ?? 4),
    DATABASE_POOL_MAX: share(config.DATABASE_POOL_MAX ?? 20),
  };
}
export const readWorkerConfig = (env = process.env) =>
  readConfig(workerSchema, env);
export const readAdminConfig = (env = process.env) =>
  readConfig(adminSchema, env);
