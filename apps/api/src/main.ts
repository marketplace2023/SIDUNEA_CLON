import cluster from "node:cluster";
import { createApp } from "./create-app.js";
import { readApiConfig, shareLimits } from "./platform/config.js";

async function serve(config: ReturnType<typeof readApiConfig>) {
  const app = await createApp(shareLimits(config));
  app.enableShutdownHooks();
  try {
    await app.listen(config.PORT, "127.0.0.1");
  } catch (error) {
    await app.close();
    throw error;
  }
}

function supervise(processes: number) {
  let stopping = false;
  const started = new Map<number, number>();
  const fork = () => started.set(cluster.fork().id, Date.now());
  // Windows does not balance connections between processes by default.
  cluster.schedulingPolicy = cluster.SCHED_RR;
  for (let i = 0; i < processes; i++) fork();
  const stop = () => {
    stopping = true;
    for (const worker of Object.values(cluster.workers ?? {})) worker?.kill();
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  cluster.on("exit", (worker) => {
    if (stopping) return;
    // A process that fails right after starting has a configuration problem.
    if (Date.now() - (started.get(worker.id) ?? 0) < 10_000) {
      process.exitCode = 1;
      stop();
      return;
    }
    started.delete(worker.id);
    fork();
  });
}

try {
  const config = readApiConfig();
  const processes = config.API_PROCESSES ?? 1;
  if (processes > 1 && cluster.isPrimary) supervise(processes);
  else await serve(config);
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "Inicialización fallida",
  );
  process.exitCode = 1;
  if (cluster.isWorker) process.exit(1);
}
