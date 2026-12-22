"use client";

import { useQuery } from "@tanstack/react-query";
import { healthSchema } from "@repo/contracts/system/health";
import { Button } from "@repo/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@repo/ui/components/card";
import { api } from "@/lib/api/client";

export function SystemStatus({ compact = false }: { compact?: boolean }) {
  const query = useQuery({
    queryKey: ["system-status"],
    queryFn: ({ signal }) =>
      api("/v1/health", { schema: healthSchema, signal }),
  });
  const status = query.isPending
    ? "Consultando estado…"
    : query.isError
      ? "Servicios no disponibles."
      : query.data.status === "ok"
        ? "Conectado"
        : "Conectado · Antivirus no disponible";
  if (compact)
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm text-[#d4e3f0]">
        <span>Estado de la plataforma</span>
        <p
          role="status"
          className="rounded border border-white/25 px-2 py-1 text-white"
        >
          {status}
        </p>
      </div>
    );
  return (
    <Card>
      <CardHeader>
        <CardTitle>Estado de los servicios</CardTitle>
        <CardDescription>API, PostgreSQL y antivirus.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p role="status" className="text-sm text-muted-foreground">
          {status}
        </p>
        <Button
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          {query.isFetching ? "Consultando…" : "Actualizar estado"}
        </Button>
      </CardContent>
    </Card>
  );
}
