import { PrismaClient } from "../generated/prisma/client.js";
import { env } from "../config/env.js";

declare global {
  // eslint-disable-next-line no-var
  var __prisma: PrismaClient | undefined;
}

function createPrismaClient(): PrismaClient {
  const client = new PrismaClient({
    log: [
      { emit: "event", level: "query" },
      { emit: "stdout", level: "warn" },
      { emit: "stdout", level: "error" },
    ],
  });

  // Never log SQL text or bound parameters: they may contain personal data.
  client.$on("query", (event) => {
    if (event.duration < env.SLOW_QUERY_MS) return;
    console.warn("[DB_PERF] Consulta acima do limite esperado.", {
      durationMs: event.duration,
      target: event.target,
    });
  });

  return client;
}

export const prisma = global.__prisma ?? createPrismaClient();

if (env.NODE_ENV !== "production") {
  global.__prisma = prisma;
}
