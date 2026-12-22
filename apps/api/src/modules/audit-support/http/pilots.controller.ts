import { exportQuery } from "@repo/contracts/ops/pilots";
import { render, types } from "../application/report-files.js";
import {
  Body,
  Query,
  Controller,
  Get,
  Param,
  Post,
  Res,
  Header,
} from "@nestjs/common";
import type { FastifyReply } from "fastify";
import type { z } from "zod";
import { scopePlan, pilotAction } from "@repo/contracts/ops/pilots";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires } from "../../../platform/http/access.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { Pilots } from "../application/pilots.js";
@Controller("pilots")
export class PilotsController {
  constructor(private readonly pilots: Pilots) {}
  @Get()
  @Requires("agd.custody.read")
  @Header("Cache-Control", "private, no-store")
  list(@CurrentSession() ctx: SessionContext) {
    return this.pilots.list(ctx);
  }
  @Post()
  @Requires("agd.custody.read")
  create(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(scopePlan)) body: z.output<typeof scopePlan>,
  ) {
    return this.pilots.create(ctx, body);
  }
  @Get(":id")
  @Requires("agd.custody.read")
  @Header("Cache-Control", "private, no-store")
  detail(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
  ) {
    return this.pilots.detail(ctx, id);
  }
  @Post(":id")
  @Requires("agd.custody.read")
  change(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(pilotAction)) body: z.output<typeof pilotAction>,
  ) {
    return this.pilots.change(ctx, id, body);
  }
  @Get(":id/report")
  @Requires("agd.custody.read")
  async download(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Query(new ZodPipe(exportQuery)) { format }: z.output<typeof exportQuery>,
    @Res() reply: FastifyReply,
  ) {
    const file = await this.pilots.download(ctx, id);
    let data: Buffer = file.data;
    if (format !== "json") {
      const r = file.pilot.report!;
      const rows = [
        [
          "Alcance",
          "Recintos",
          r.plan.locations.map((l) => l.name).join(", "),
          r.plan.method,
        ],
        [
          "Versiones",
          "Requisitos y hechos",
          r.plan.requirementsVersion,
          r.plan.eventsVersion,
        ],
        ["Acuerdo", r.agreedAt, r.operations, r.legal],
        ["Revisión", r.capturedAt, r.reason, ""],
        ...r.metrics.flatMap((m) => [
          [
            "Indicador",
            m.name,
            m.value === null
              ? "Sin muestra"
              : m.value + (m.goal === "0" ? "" : " %"),
            m.criterion +
              " · " +
              m.numerator +
              " de " +
              m.denominator +
              " · Meta " +
              m.goal,
          ],
          ...m.exceptions.map((x) => ["Excepción", m.name, x, ""]),
        ]),
        ...r.evidence.documents.map((d) => [
          "Documento",
          d.operation,
          d.code +
            (d.critical ? " crítico" : "") +
            (d.covered ? " cubierto" : " faltante") +
            (d.conforming ? " conforme" : ""),
          d.detail,
        ]),
        ...r.evidence.events.map((e) => [
          "Hecho",
          e.operation,
          e.code + (e.ok ? " verificado" : " incompleto"),
          e.detail,
        ]),
        ...r.evidence.lines.map((l) => [
          "Conteo",
          l.reference,
          l.detail,
          "Alertas " +
            l.alerts.join(", ") +
            " · Reales " +
            r.truth.find((t) => t.id === l.id)?.real.join(", "),
        ]),
        ...r.evidence.exits.map((g) => [
          "Cruce",
          g.operation,
          g.ok ? "Conforme" : "Observado",
          g.detail,
        ]),
        ...file.pilot.decisions.map((d) => [
          "Decisión",
          d.responsibility + " · " + d.author,
          d.at + (d.accepted ? " · Acepta" : " · Rechaza"),
          d.reason,
        ]),
      ];
      const files = await render(
        [
          "Piloto · " + r.plan.name + " · NO OFICIAL",
          "Organización " + r.organization + " · AGD v1",
          "Autor " + r.operations,
          "Desde " + r.plan.from + " hasta " + r.plan.until,
          "SHA-256 del informe JSON " + file.digest,
        ],
        ["Sección", "Referencia", "Resultado", "Detalle"],
        rows,
      );
      data = files[format];
    }
    return reply
      .type(format === "json" ? "application/json" : types[format])
      .header("Cache-Control", "private, no-store")
      .header(
        "Content-Disposition",
        `attachment; filename="piloto-${id}.${format}"`,
      )
      .header("X-Report-SHA256", file.digest)
      .send(data);
  }
}
