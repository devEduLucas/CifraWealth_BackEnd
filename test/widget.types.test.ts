import { test } from "node:test";
import assert from "node:assert/strict";
import {
  widgetDeviceSchema,
  widgetFavoriteSchema,
  widgetQuickTransactionSchema,
  widgetVoiceTransactionSchema,
  widgetVoiceCategorySchema,
} from "../src/types/widget.types.js";

test("widget session requires a UUID device identifier", () => {
  assert.equal(widgetDeviceSchema.safeParse({
    deviceId: "2a9b0ab2-0c22-4f18-9061-1a3ed6e9d8fc",
  }).success, true);
  assert.equal(widgetDeviceSchema.safeParse({ deviceId: "device-123" }).success, false);
});

test("widget favorite accepts a valid user category, type and fixed value", () => {
  const result = widgetFavoriteSchema.safeParse({
    titulo: "Café",
    descricao: "Café da manhã",
    valor: 12.5,
    tipo: "despesa",
    id_categoria: 4,
  });
  assert.equal(result.success, true);
});

test("widget favorite rejects invalid values and empty descriptions", () => {
  assert.equal(widgetFavoriteSchema.safeParse({
    titulo: "Café",
    descricao: "Café",
    valor: 0,
    tipo: "despesa",
    id_categoria: 4,
  }).success, false);

  assert.equal(widgetFavoriteSchema.safeParse({
    titulo: "Café",
    descricao: " ",
    valor: 12.5,
    tipo: "despesa",
    id_categoria: 4,
  }).success, false);
});

test("widget position is server-managed and ignored from client payload", () => {
  const result = widgetFavoriteSchema.parse({
    titulo: "Café",
    descricao: "Café da manhã",
    valor: 12.5,
    tipo: "despesa",
    id_categoria: 4,
    posicao: 99,
  });
  assert.equal("posicao" in result, false);
});

test("background action accepts only saved favorite id, fingerprint and date", () => {
  const result = widgetQuickTransactionSchema.safeParse({
    id_widget_favorite: 2,
    fingerprint: "a".repeat(64),
    data_transacao: "2026-11-28",
  });
  assert.equal(result.success, true);

  assert.equal(widgetQuickTransactionSchema.safeParse({
    id_widget_favorite: 2,
    fingerprint: "not-a-hash",
    data_transacao: "2026-11-28",
  }).success, false);

  const parsed = widgetQuickTransactionSchema.parse({
    id_widget_favorite: 2,
    fingerprint: "a".repeat(64),
    data_transacao: "2026-11-28",
    id_categoria: 999,
    valor: 999999,
    tipo: "receita",
    descricao: "arbitrary transaction",
  });
  assert.equal("id_categoria" in parsed, false);
  assert.equal("valor" in parsed, false);
  assert.equal("descricao" in parsed, false);
});

test("voice widget transaction accepts a complete validated movement", () => {
  const result = widgetVoiceTransactionSchema.safeParse({
    id_categoria: 4,
    valor: 45.9,
    tipo: "despesa",
    descricao: "Supermercado",
    data_transacao: "2026-11-28",
  });
  assert.equal(result.success, true);
});

test("voice widget transaction rejects invalid or incomplete movement data", () => {
  const base = {
    id_categoria: 4,
    valor: 45.9,
    tipo: "despesa",
    descricao: "Supermercado",
    data_transacao: "2026-11-28",
  };

  assert.equal(widgetVoiceTransactionSchema.safeParse({ ...base, id_categoria: 0 }).success, false);
  assert.equal(widgetVoiceTransactionSchema.safeParse({ ...base, valor: 0 }).success, false);
  assert.equal(widgetVoiceTransactionSchema.safeParse({ ...base, tipo: "transferencia" }).success, false);
  assert.equal(widgetVoiceTransactionSchema.safeParse({ ...base, descricao: " " }).success, false);
  assert.equal(widgetVoiceTransactionSchema.safeParse({ ...base, data_transacao: "2026-02-31" }).success, false);
  assert.equal(widgetVoiceTransactionSchema.safeParse({ ...base, status: "confirmada" }).success, false);
});


test("voice widget category accepts a valid name and movement type", () => {
  assert.equal(widgetVoiceCategorySchema.safeParse({
    nome: "Pets",
    tipo: "despesa",
  }).success, true);
});

test("voice widget category rejects blank names, long names, missing type and extra fields", () => {
  const base = { nome: "Pets", tipo: "despesa" };
  assert.equal(widgetVoiceCategorySchema.safeParse({ ...base, nome: " " }).success, false);
  assert.equal(widgetVoiceCategorySchema.safeParse({ ...base, nome: "x".repeat(51) }).success, false);
  assert.equal(widgetVoiceCategorySchema.safeParse({ nome: "Pets" }).success, false);
  assert.equal(widgetVoiceCategorySchema.safeParse({ ...base, tipo: "transferencia" }).success, false);
  assert.equal(widgetVoiceCategorySchema.safeParse({ ...base, icone: "paw" }).success, false);
  assert.equal(widgetVoiceCategorySchema.safeParse({
    nome: "Importação bancária",
    tipo: "despesa",
  }).success, false);
});
