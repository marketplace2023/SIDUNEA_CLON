import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import type { z } from "zod";
import {
  countInput,
  countList,
  kardexQuery,
  photoQuery,
  putawayInput,
  quarantineInput,
  quarantineResolutionInput,
  splitInput,
  ssccInput,
  unitsQuery,
} from "@repo/contracts/agd/reception";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires } from "../../../platform/http/access.js";
import { AppError } from "../../../platform/http/app-error.js";
import { ifMatch } from "../../../platform/http/if-match.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { FileStore } from "../../../platform/files/file-store.js";
import { mimeOf } from "../../../platform/files/signature.js";
import { DocumentsService } from "../../documents/index.js";
import { ReceiptService } from "../application/receipt.service.js";
import { StockService } from "../application/stock.service.js";

type Output<T extends z.ZodType> = z.output<T>;
type Params = Output<typeof sessionParams>;
@Controller("wms")
export class ReceiptController {
  constructor(
    private readonly receipts: ReceiptService,
    private readonly stock: StockService,
    private readonly files: FileStore,
    private readonly documents: DocumentsService,
  ) {}

  @Get("receipts")
  @Requires("wms.receipt.count")
  list(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(countList)) query: Output<typeof countList>,
  ) {
    return this.receipts.list(ctx, query);
  }

  @Get("receipts/:id")
  @Requires("wms.receipt.count")
  detail(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
  ) {
    return this.receipts.get(ctx, id);
  }

  @Post("receipts/:id/count")
  @Requires("wms.receipt.count")
  @HttpCode(200)
  count(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Headers("if-match") tag: string | undefined,
    @Body(new ZodPipe(countInput)) input: Output<typeof countInput>,
  ) {
    return this.receipts.count(ctx, id, ifMatch(tag), input);
  }

  @Post("receipts/:id/photos")
  @Requires("wms.receipt.count")
  async photo(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Query(new ZodPipe(photoQuery)) { lineId }: Output<typeof photoQuery>,
    @Headers("idempotency-key") key: string | undefined,
    @Req() request: FastifyRequest,
  ) {
    if (!key || !/^[a-zA-Z0-9._-]{1,128}$/.test(key))
      throw new AppError(400, "VALIDATION", "Idempotency-Key es obligatorio.");
    if (!request.isMultipart())
      throw new AppError(
        400,
        "VALIDATION",
        "Envía una fotografía en multipart/form-data.",
      );
    await this.receipts.photoEligibility(ctx, id, lineId);
    const part = await request.file({
      limits: { files: 1, fields: 0, parts: 1 },
    });
    if (!part || part.fieldname !== "file") {
      part?.file.resume();
      throw new AppError(400, "VALIDATION", "Falta el campo file.");
    }
    const staged = await this.files.stage(part.file);
    try {
      if (part.file.truncated) throw new AppError(413, "FILE_TOO_LARGE");
      const mime = await mimeOf(staged.path);
      if (mime !== "image/jpeg" && mime !== "image/png")
        throw new AppError(
          422,
          "UNSUPPORTED_FILE",
          "Selecciona una fotografía JPG o PNG.",
        );
      const stored = await this.documents.upload(
        ctx,
        undefined,
        key,
        {
          typeCode: "AGD-AGD-DOC-INF-014",
          title: "Fotografía de conteo",
          issuerName: "Recepción WMS",
          fields: { receiptId: id, receiptLineId: lineId },
        },
        staged,
        mime === "image/jpeg" ? "conteo.jpg" : "conteo.png",
      );
      if (stored.status === 503)
        throw new AppError(503, "ANTIVIRUS_UNAVAILABLE");
      return { versionId: stored.body.versionId };
    } finally {
      await this.files.remove(staged.reference).catch(() => {});
    }
  }

  @Get("warehouses/:id/placements")
  @Requires("wms.stock.read")
  placements(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
  ) {
    return this.stock.choices(ctx, id);
  }

  @Get("handling-units")
  @Requires("wms.stock.read")
  handlingUnits(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(unitsQuery)) query: Output<typeof unitsQuery>,
  ) {
    return this.stock.list(ctx, query);
  }

  @Get("kardex")
  @Requires("wms.stock.read")
  kardex(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(kardexQuery)) query: Output<typeof kardexQuery>,
  ) {
    return this.stock.kardex(ctx, query);
  }

  @Post("handling-units/:id/putaway")
  @Requires("wms.stock.move")
  @HttpCode(200)
  putaway(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Headers("if-match") tag: string | undefined,
    @Body(new ZodPipe(putawayInput)) input: Output<typeof putawayInput>,
  ) {
    return this.stock.putaway(ctx, id, ifMatch(tag), input);
  }

  @Post("handling-units/:id/split")
  @Requires("wms.stock.move")
  @HttpCode(200)
  split(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Headers("if-match") tag: string | undefined,
    @Body(new ZodPipe(splitInput)) input: Output<typeof splitInput>,
  ) {
    return this.stock.split(ctx, id, ifMatch(tag), input);
  }

  @Post("handling-units/:id/sscc")
  @Requires("wms.stock.move")
  @HttpCode(200)
  registerSscc(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Headers("if-match") tag: string | undefined,
    @Body(new ZodPipe(ssccInput)) input: Output<typeof ssccInput>,
  ) {
    return this.stock.registerSscc(ctx, id, ifMatch(tag), input.sscc);
  }

  @Get("quarantine-evidence")
  @Requires("wms.quarantine.resolve")
  quarantineEvidence(@CurrentSession() ctx: SessionContext) {
    return this.stock.quarantineEvidence(ctx);
  }

  @Post("handling-units/:id/quarantine")
  @Requires("wms.quarantine.open")
  @HttpCode(200)
  quarantine(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Headers("if-match") tag: string | undefined,
    @Body(new ZodPipe(quarantineInput)) body: Output<typeof quarantineInput>,
  ) {
    return this.stock.quarantine(ctx, id, ifMatch(tag), body);
  }

  @Post("quarantine-cases/:id/resolve")
  @Requires("wms.quarantine.resolve")
  @HttpCode(200)
  resolveQuarantine(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Headers("if-match") tag: string | undefined,
    @Body(new ZodPipe(quarantineResolutionInput))
    body: Output<typeof quarantineResolutionInput>,
  ) {
    return this.stock.resolveQuarantine(ctx, id, ifMatch(tag), body);
  }
}
