import { problemSchema, type Problem } from "@repo/contracts/common/problem";
import type { z } from "zod";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly problem?: Problem,
  ) {
    super(
      problem?.detail ?? problem?.title ?? "No se pudo completar la solicitud.",
    );
  }
}

function getCsrfToken() {
  if (typeof document === "undefined") return;
  const cookie = document.cookie
    .split("; ")
    .find((value) => value.startsWith("agd_csrf="));
  return cookie?.slice("agd_csrf=".length);
}

function sendMultipart(
  path: `/v1/${string}`,
  headers: Headers,
  body: FormData,
  progress: (percent: number) => void,
) {
  return new Promise<Response>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", path);
    for (const [name, value] of headers) request.setRequestHeader(name, value);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total)
        progress(Math.floor((event.loaded * 100) / event.total));
    };
    request.upload.onload = () => progress(100);
    request.onload = () =>
      resolve(new Response(request.responseText, { status: request.status }));
    request.onerror = () => reject(new Error("UPLOAD_NETWORK_ERROR"));
    request.onabort = () => reject(new Error("UPLOAD_CANCELLED"));
    request.send(body);
  });
}

export async function api<T extends z.ZodType>(
  path: `/v1/${string}`,
  options: {
    schema: T;
    method?: string;
    body?: unknown;
    idempotencyKey?: string;
    ifMatch?: number;
    signal?: AbortSignal;
    uploadProgress?: (percent: number) => void;
  },
): Promise<z.output<T>> {
  const {
    schema,
    method = "GET",
    body,
    idempotencyKey,
    ifMatch,
    signal,
    uploadProgress,
  } = options;
  const headers = new Headers({
    Accept: "application/json, application/problem+json",
  });
  const safe = method === "GET" || method === "HEAD";
  const token = safe ? undefined : getCsrfToken();
  if (token) headers.set("X-CSRF-Token", token);
  if (idempotencyKey) headers.set("Idempotency-Key", idempotencyKey);
  if (ifMatch !== undefined) headers.set("If-Match", '"' + ifMatch + '"');
  const isForm = body instanceof FormData;
  if (body !== undefined && !isForm)
    headers.set("Content-Type", "application/json");

  const response =
    isForm && uploadProgress
      ? await sendMultipart(path, headers, body, uploadProgress)
      : await fetch(path, {
          method,
          headers,
          signal,
          credentials: "same-origin",
          cache: "no-store",
          body:
            body === undefined
              ? undefined
              : isForm
                ? body
                : JSON.stringify(body),
        });
  if (!response.ok) {
    const result = problemSchema.safeParse(
      await response.json().catch(() => null),
    );
    if (
      response.status === 401 &&
      result.success &&
      result.data.code === "UNAUTHENTICATED" &&
      typeof window !== "undefined" &&
      window.location.pathname.startsWith("/app/")
    ) {
      window.location.replace(
        "/conectarse?volver=" + encodeURIComponent(window.location.pathname),
      );
    }
    throw new ApiError(
      response.status,
      result.success ? result.data : undefined,
    );
  }
  return schema.parse(
    response.status === 204 ? undefined : await response.json(),
  );
}
