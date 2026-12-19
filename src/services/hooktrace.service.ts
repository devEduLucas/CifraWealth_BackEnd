export interface HookTraceRequestSummary {
  method: string;
  route: string;
  statusCode: number;
  durationMs: number;
}

type HookTraceFetch = (
  url: string,
  init: RequestInit
) => Promise<Pick<Response, "ok" | "status">>;

type HookTraceWarning = (message: string) => void;

/**
 * Sends sanitized HTTP request metadata to a HookTrace capture URL.
 * Original request bodies, headers, credentials and business data are excluded.
 */
export function createHookTraceNotifier(
  captureUrl: string | undefined,
  fetcher: HookTraceFetch = fetch,
  warn: HookTraceWarning = (message) => console.warn(message)
) {
  return {
    async requestCompleted(request: HookTraceRequestSummary): Promise<void> {
      if (!captureUrl) return;

      const event = {
        event: "http.request.completed",
        source: "CifraWealth API",
        occurredAt: new Date().toISOString(),
        request,
      };

      try {
        const response = await fetcher(captureUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(event),
          signal: AbortSignal.timeout(2500),
        });

        if (!response.ok) {
          warn(`[HookTrace] Captura rejeitada (HTTP ${response.status}).`);
        }
      } catch {
        // Do not log the error object: it may contain the secret capture URL.
        warn("[HookTrace] Não foi possível encaminhar metadados ao endpoint de captura.");
      }
    },
  };
}
