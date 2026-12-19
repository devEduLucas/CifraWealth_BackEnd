import type { TransactionResponse } from "../types/transaction.types.js";

type HookTraceFetch = (
  url: string,
  init: RequestInit
) => Promise<Pick<Response, "ok" | "status">>;

type HookTraceWarning = (message: string) => void;

/**
 * Sends a minimal transaction-created event to a HookTrace capture URL.
 * This is deliberately best-effort and never exposes financial or user data.
 */
export function createHookTraceNotifier(
  captureUrl: string | undefined,
  fetcher: HookTraceFetch = fetch,
  warn: HookTraceWarning = (message) => console.warn(message)
) {
  return {
    async transactionCreated(
      transaction: Pick<TransactionResponse, "tipo" | "status">
    ): Promise<void> {
      if (!captureUrl) return;

      const event = {
        event: "transaction.created",
        source: "CifraWealth API",
        occurredAt: new Date().toISOString(),
        request: {
          method: "POST",
          route: "/api/transactions",
          statusCode: 201,
        },
        data: {
          type: transaction.tipo,
          status: transaction.status,
        },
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
        warn("[HookTrace] Não foi possível encaminhar o evento de demonstração.");
      }
    },
  };
}
