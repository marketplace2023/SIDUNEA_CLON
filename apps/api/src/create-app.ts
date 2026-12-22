import "reflect-metadata";
import { randomUUID } from "node:crypto";
import type { ModuleMetadata } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import cookie from "@fastify/cookie";
import multipart from "@fastify/multipart";
import { AppModule } from "./app.module.js";
import { readApiConfig, type ApiConfig } from "./platform/config.js";
import { ProblemFilter } from "./platform/http/problem.filter.js";
import { CrossAccessDetector } from "./platform/http/not-found.js";

export async function createApp(
  config: ApiConfig = readApiConfig(),
  extra?: ModuleMetadata["imports"],
) {
  const adapter = new FastifyAdapter({
    bodyLimit: 1024 * 1024,
    requestIdHeader: false,
    genReqId: () => randomUUID(),
    trustProxy: (address, hop) =>
      hop < config.TRUST_PROXY_HOPS &&
      ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(address),
  });
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule.configure(config, extra),
    adapter,
    {
      abortOnError: false,
      logger: config.LOG_LEVEL === "silent" ? false : undefined,
    },
  );
  try {
    await app.register(cookie);
    await app.register(multipart, {
      limits: { files: 1, fileSize: 25 * 1024 * 1024 },
    });
    app.setGlobalPrefix("v1");
    app.useGlobalFilters(new ProblemFilter(app.get(CrossAccessDetector)));
    await app.init();
    return app;
  } catch (error) {
    await app.close();
    throw error;
  }
}
