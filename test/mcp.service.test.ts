import assert from "node:assert/strict";
import test from "node:test";
import { mcpServerService } from "../src/services/mcp.service.js";

test("MCP exposes only the two approved CifraWealth tools", () => {
  const tools = mcpServerService.tools();
  assert.deepEqual(
    tools.map((tool) => tool.name),
    ["list_transaction_categories", "create_transaction"],
  );
});

test("category listing is explicitly read-only", () => {
  const tool = mcpServerService.tools()[0];
  assert.equal(tool.annotations.readOnlyHint, true);
  assert.equal(tool.annotations.destructiveHint, false);
  assert.equal(tool.annotations.openWorldHint, false);
});

test("transaction creation is explicitly destructive and requires user confirmation", () => {
  const tool = mcpServerService.tools()[1];
  assert.equal(tool.annotations.readOnlyHint, false);
  assert.equal(tool.annotations.destructiveHint, true);
  assert.equal(tool.annotations.openWorldHint, false);
  assert.equal(tool.inputSchema.additionalProperties, false);
  assert.deepEqual(tool.inputSchema.required, ["tipo", "valor", "descricao", "id_categoria"]);
  assert.equal(tool.inputSchema.properties.valor.type, "number");
  assert.equal(tool.inputSchema.properties.valor.exclusiveMinimum, 0);
});

test("transaction creation does not expose read, update or delete operations", () => {
  const names = mcpServerService.tools().map((tool) => tool.name);
  assert.equal(names.some((name) => /balance|history|statement|update|delete/i.test(name)), false);
});
