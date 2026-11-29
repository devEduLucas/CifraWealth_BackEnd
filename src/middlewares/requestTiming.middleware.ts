import type { RequestHandler } from "express";
import { performance } from "node:perf_hooks";

/**
 * Records slow API requests without logging query strings, bodies, credentials,
 * personal data, or raw SQL. Route templates are preferred over concrete paths.
 */
export function requestTimingMiddleware(slowRequestMs: number): RequestHandler {
  return (req, res, next) => {
    const startedAt = performance.now();

    res.once("finish", () => {
      const durationMs = performance.now() - startedAt;
      if (durationMs < slowRequestMs && res.statusCode < 500) return;

      const route = req.route?.path
        ? `${req.baseUrl}${req.route.path}`
        : req.path;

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
