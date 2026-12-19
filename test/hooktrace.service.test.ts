import { test } from "node:test";
import assert from "node:assert/strict";
import { createHookTraceNotifier } from "../src/services/hooktrace.service.js";

const captureUrl = "https://hooktrace.example/api/v1/ingest/demo-token";

test("does not send an event when the capture URL is not configured", async () => {
  let called = false;
  const notifier = createHookTraceNotifier(undefined, async () => {
    called = true;
    return { ok: true, status: 202 };
  });

  await notifier.transactionCreated({ tipo: "despesa", status: "confirmada" });

  assert.equal(called, false);
});

test("sends a sanitized POST event that HookTrace can inspect", async () => {
  let receivedUrl: string | undefined;
  let receivedInit: RequestInit | undefined;
  const warnings: string[] = [];

  const notifier = createHookTraceNotifier(
    captureUrl,
    async (url, init) => {
      receivedUrl = url;
      receivedInit = init;
      return { ok: true, status: 202 };
    },
    (message) => warnings.push(message)
  );

  await notifier.transactionCreated({ tipo: "despesa", status: "confirmada" });

  assert.equal(receivedUrl, captureUrl);
  assert.ok(receivedInit);
  assert.equal(receivedInit.method, "POST");
  assert.deepEqual(receivedInit.headers, { "Content-Type": "application/json" });
  assert.ok(receivedInit.signal instanceof AbortSignal);

  assert.equal(typeof receivedInit.body, "string");
  const event = JSON.parse(receivedInit.body) as {
    event: string;
    source: string;
    occurredAt: string;
    request: { method: string; route: string; statusCode: number };
    data: { type: string; status: string };
  };

  assert.equal(event.event, "transaction.created");
  assert.equal(event.source, "CifraWealth API");
  assert.equal(Number.isNaN(Date.parse(event.occurredAt)), false);
  assert.deepEqual(event.request, {
    method: "POST",
    route: "/api/transactions",
    statusCode: 201,
  });
  assert.deepEqual(event.data, { type: "despesa", status: "confirmada" });

  const serialized = JSON.stringify(event);
  for (const sensitiveField of ["valor", "descricao", "userId", "authorization", "token", "categoria"]) {
    assert.equal(serialized.toLowerCase().includes(sensitiveField.toLowerCase()), false);
  }
  assert.deepEqual(warnings, []);
});

test("does not throw or roll back when HookTrace rejects the event", async () => {
  const warnings: string[] = [];
  const notifier = createHookTraceNotifier(
    captureUrl,
    async () => ({ ok: false, status: 503 }),
    (message) => warnings.push(message)
  );

  await assert.doesNotReject(
    notifier.transactionCreated({ tipo: "receita", status: "confirmada" })
  );
  assert.deepEqual(warnings, ["[HookTrace] Captura rejeitada (HTTP 503)."]);
});

test("does not throw when the HookTrace request fails at network level", async () => {
  const warnings: string[] = [];
  const notifier = createHookTraceNotifier(
    captureUrl,
    async () => {
      throw new Error("This error may contain the URL and token");
    },
    (message) => warnings.push(message)
  );

  await assert.doesNotReject(
    notifier.transactionCreated({ tipo: "receita", status: "pendente" })
  );
  assert.deepEqual(warnings, [
    "[HookTrace] Não foi possível encaminhar o evento de demonstração.",
  ]);
});
