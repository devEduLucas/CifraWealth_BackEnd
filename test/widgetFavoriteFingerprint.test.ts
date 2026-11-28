import { test } from "node:test";
import assert from "node:assert/strict";
import { widgetFavoriteFingerprint } from "../src/utils/widgetFavoriteFingerprint.js";

const favorite = {
  id_widget_favorite: 3,
  id_categoria: 7,
  titulo: "Café",
  descricao: "Café da manhã",
  valor: 12.5,
  tipo: "despesa" as const,
};

test("widget favorite fingerprint is stable for the same saved action", () => {
  assert.equal(widgetFavoriteFingerprint(favorite), widgetFavoriteFingerprint({ ...favorite }));
});

test("widget favorite fingerprint changes when amount, category, type or text changes", () => {
  const original = widgetFavoriteFingerprint(favorite);
  assert.notEqual(widgetFavoriteFingerprint({ ...favorite, valor: 12.75 }), original);
  assert.notEqual(widgetFavoriteFingerprint({ ...favorite, id_categoria: 8 }), original);
  assert.notEqual(widgetFavoriteFingerprint({ ...favorite, tipo: "receita" }), original);
  assert.notEqual(widgetFavoriteFingerprint({ ...favorite, descricao: "Outro café" }), original);
  assert.notEqual(widgetFavoriteFingerprint({ ...favorite, titulo: "Lanche" }), original);
});

test("widget favorite fingerprint is a SHA-256 hexadecimal value", () => {
  assert.match(widgetFavoriteFingerprint(favorite), /^[a-f0-9]{64}$/);
});
