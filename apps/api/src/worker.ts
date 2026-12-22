import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { WorkerModule } from "./worker.module.js";
import { readWorkerConfig } from "./platform/config.js";

try {
  const config = readWorkerConfig();
  const worker = await NestFactory.createApplicationContext(
    WorkerModule.configure(config),
    {
      abortOnError: false,
      logger: config.LOG_LEVEL === "silent" ? false : undefined,
    },
  );
  worker.enableShutdownHooks();
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "Inicialización fallida",
  );
  process.exitCode = 1;
}
