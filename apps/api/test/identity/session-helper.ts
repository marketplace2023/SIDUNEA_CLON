import type { NestFastifyApplication } from "@nestjs/platform-fastify";

export const origin = "http://localhost:3000";
export const strongPassword = "Vega-70-azul!Rio";
export function sessionFrom(reply: {
  headers: { "set-cookie"?: string | string[] };
}) {
  const raw = reply.headers["set-cookie"];
  const issued = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const cookie = issued.map((line) => line.split(";")[0]).join("; ");
  const csrf = cookie.match(/(?:^|; )agd_csrf=([^;]+)/)?.[1];
  if (!csrf || !cookie.includes("agd_session="))
    throw new Error("Expected session cookies");
  return { cookie, "x-csrf-token": csrf };
}

export function post(
  app: NestFastifyApplication,
  path: string,
  payload?: object,
  headers: Record<string, string> = {},
) {
  return app.inject({
    method: "POST",
    url: "/v1/auth/" + path,
    headers: { origin, ...headers },
    payload,
  });
}
