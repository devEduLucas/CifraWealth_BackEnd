import type { RequestHandler } from "express";
import { performance } from "node:perf_hooks";
import { env } from "../config/env.js";
import { createHookTraceNotifier } from "../services/hooktrace.service.js";

const hookTraceNotifier = createHookTraceNotifier(env.HOOKTRACE_CAPTURE_URL);

/**
 * Records slow requests locally and, when configured, forwards only sanitized
 * request metadata to HookTrace. Request bodies and headers are never forwarded.
 */
export function requestTimingMiddleware(slowRequestMs: number): RequestHandler {
  return (req, res, next) => {
    const startedAt = performance.now();

    res.once("finish", () => {
      const durationMs = performance.now() - startedAt;
      const route = req.route?.path
        ? `${req.baseUrl}${req.route.path}`
        : req.path;

      // Avoid noisy preflight and platform health-check events.
      if (req.method !== "OPTIONS" && !route.endsWith("/health")) {
        void hookTraceNotifier.requestCompleted({
          method: req.method,
          route,
          statusCode: res.statusCode,
          durationMs: Math.round(durationMs),
        });
      }

      if (durationMs < slowRequestMs && res.statusCode < 500) return;

      const event = {
        method: req.method,
        route,
        statusCode: res.statusCode,
        durationMs: Math.round(durationMs),
      };

      if (res.statusCode >= 500) {
        console.error("[HTTP_PERF] Requisição terminou com erro.", event);
      } else {
        console.warn("[HTTP_PERF] Requisição lenta.", event);
      }
    });

    next();
  };
}
