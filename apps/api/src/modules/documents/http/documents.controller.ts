import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { sessionParams } from "@repo/contracts/identity/auth";
import { reasonBody } from "@repo/contracts/identity/members";
import {
  docQuery,
  docTypePatch,
  linkBody,
  reviewBody,
  uploadMetadata,
} from "@repo/contracts/documents/documents";
import {
  PlatformMode,
  Requires,
  SessionOnly,
} from "../../../platform/http/access.js";
import { AppError } from "../../../platform/http/app-error.js";
import { toProblem } from "../../../platform/http/problem.filter.js";
import { ifMatch } from "../../../platform/http/if-match.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import {
  FileStore,
  type StagedFile,
} from "../../../platform/files/file-store.js";
import { DocumentsService } from "../application/documents.service.js";

const typesQuery = z.object({ engine: z.string().trim().max(40).optional() });
const typeCode = z.object({ code: z.string().min(1).max(180) });
const downloadQuery = z.object({ inline: z.literal("1").optional() });
const allowsInline = new Set(["application/pdf", "image/png", "image/jpeg"]);
function safeFilename(name: string) {
  const last = name.split(/[\\/]/).pop() ?? "archivo";
  return (
    Array.from(last)
      .filter((char) => char >= " " && char !== "\u007f")
      .join("")
      .trim()
      .slice(0, 180) || "archivo"
  );
}
function disposition(name: string, inline: boolean) {
  const encoded = encodeURIComponent(safeFilename(name).toWellFormed()).replace(
    /['()*]/g,
    (char) => "%" + char.charCodeAt(0).toString(16),
  );
  return (
    (inline ? "inline" : "attachment") +
    "; filename=\"archivo\"; filename*=UTF-8''" +
    encoded
  );
}

@Controller()
export class DocumentsController {
  constructor(
    private readonly service: DocumentsService,
    private readonly files: FileStore,
  ) {}

  @Post("documents")
  @Requires("docs.document.create")
  create(
    @CurrentSession() ctx: SessionContext,
    @Req() request: FastifyRequest,
    @Headers("idempotency-key") key: string | undefined,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.upload(ctx, request, reply, key);
  }

  @Post("documents/:id/versions")
  @Requires("docs.document.create")
  version(
    @CurrentSession() ctx: SessionContext,
    @Req() request: FastifyRequest,
    @Headers("idempotency-key") key: string | undefined,
    @Param(new ZodPipe(sessionParams)) params: z.output<typeof sessionParams>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.upload(ctx, request, reply, key, params.id);
  }

  @Get("documents")
  @Requires("docs.document.read")
  list(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(docQuery)) query: z.output<typeof docQuery>,
  ) {
    return this.service.list(ctx, query);
  }

  @Get("documents/:id")
  @Requires("docs.document.read")
  async detail(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) params: z.output<typeof sessionParams>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const data = await this.service.detail(ctx, params.id);
    reply.header("ETag", '"' + data.document.rowVersion + '"');
    return data;
  }

  @Post("documents/:id/links")
  @HttpCode(204)
  @Requires("docs.document.create")
  link(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) params: z.output<typeof sessionParams>,
    @Body(new ZodPipe(linkBody)) body: z.output<typeof linkBody>,
  ) {
    return this.service.link(ctx, params.id, body);
  }

  @Get("document-versions/:id/content")
  @Requires("docs.document.read")
  async download(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) params: z.output<typeof sessionParams>,
    @Query(new ZodPipe(downloadQuery)) query: z.output<typeof downloadQuery>,
    @Res() reply: FastifyReply,
  ) {
    const content = await this.service.content(ctx, params.id);
    reply
      .type(content.mime)
      .header(
        "Content-Disposition",
        disposition(
          content.filename,
          query.inline === "1" && allowsInline.has(content.mime),
        ),
      )
      .header("X-Content-Type-Options", "nosniff")
      .header("Content-Security-Policy", "sandbox; default-src 'none'")
      .header("Cache-Control", "private, no-store");
    return reply.send(content.stream);
  }

  @Post("document-versions/:id/review")
  @HttpCode(200)
  @Requires("docs.evidence.review")
  async review(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) params: z.output<typeof sessionParams>,
    @Headers("if-match") version: string | undefined,
    @Body(new ZodPipe(reviewBody)) body: z.output<typeof reviewBody>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.service.review(
      ctx,
      params.id,
      ifMatch(version),
      body.result,
      body.reason,
    );
    reply.header("ETag", '"' + result.rowVersion + '"');
    return result;
  }

  @Post("document-versions/:id/revoke")
  @HttpCode(200)
  @Requires("docs.evidence.review")
  async revoke(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) params: z.output<typeof sessionParams>,
    @Headers("if-match") version: string | undefined,
    @Body(new ZodPipe(reasonBody)) body: z.output<typeof reasonBody>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.service.review(
      ctx,
      params.id,
      ifMatch(version),
      "revocado",
      body.reason,
    );
    reply.header("ETag", '"' + result.rowVersion + '"');
    return result;
  }

  @Get("document-types")
  @SessionOnly()
  types(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(typesQuery)) query: z.output<typeof typesQuery>,
  ) {
    return this.service.types(ctx, query.engine);
  }

  @Patch("document-types/:code")
  @PlatformMode("docs.type.manage")
  async editType(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(typeCode)) params: z.output<typeof typeCode>,
    @Headers("if-match") version: string | undefined,
    @Body(new ZodPipe(docTypePatch)) body: z.output<typeof docTypePatch>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const type = await this.service.patchType(
      ctx,
      params.code,
      ifMatch(version),
      body,
    );
    reply.header("ETag", '"' + type.rowVersion + '"');
    return type;
  }

  private async upload(
    ctx: SessionContext,
    request: FastifyRequest,
    reply: FastifyReply,
    key: string | undefined,
    id?: string,
  ) {
    if (!key || !/^[a-zA-Z0-9._-]{1,128}$/.test(key))
      throw new AppError(400, "VALIDATION", "Idempotency-Key es obligatorio.");
    if (!request.isMultipart())
      throw new AppError(400, "VALIDATION", "Se esperaba multipart/form-data.");
    let metadata: z.output<typeof uploadMetadata> | undefined;
    let staged: StagedFile | undefined;
    let filename = "";
    try {
      for await (const part of request.parts({
        limits: { files: 1, fields: 1, parts: 2, fieldSize: 32 * 1024 },
      })) {
        if (
          part.type === "field" &&
          part.fieldname === "metadata" &&
          metadata === undefined &&
          typeof part.value === "string"
        ) {
          let raw: unknown;
          try {
            raw = JSON.parse(part.value);
          } catch {
            throw new AppError(400, "VALIDATION", "metadata debe ser JSON.");
          }
          metadata = new ZodPipe(uploadMetadata).transform(raw);
        } else if (
          part.type === "file" &&
          part.fieldname === "file" &&
          metadata &&
          !staged
        ) {
          filename = safeFilename(part.filename);
          staged = await this.files.stage(part.file);
          if (part.file.truncated) throw new AppError(413, "FILE_TOO_LARGE");
        } else {
          if (part.type === "file") part.file.resume();
          throw new AppError(
            400,
            "VALIDATION",
            "Envía metadata primero y file después.",
          );
        }
      }
      if (!staged || !metadata)
        throw new AppError(400, "VALIDATION", "Falta metadata o file.");
      const result = await this.service.upload(
        ctx,
        id,
        key,
        metadata,
        staged,
        filename,
      );
      if (result.status === 503) {
        reply.code(503).type("application/problem+json");
        return {
          ...toProblem(new AppError(503, "ANTIVIRUS_UNAVAILABLE"), request.id),
          documentId: result.body.documentId,
        };
      }
      reply.code(201);
      return result.body;
    } catch (error) {
      if (error instanceof Error && "code" in error) {
        if (error.code === "FST_REQ_FILE_TOO_LARGE")
          throw new AppError(413, "FILE_TOO_LARGE");
        if (
          typeof error.code === "string" &&
          /^FST_(FILES|FIELDS|PARTS)_LIMIT$/.test(error.code)
        )
          throw new AppError(400, "VALIDATION");
      }
      throw error;
    } finally {
      if (staged) await this.files.remove(staged.reference).catch(() => {});
    }
  }
}
