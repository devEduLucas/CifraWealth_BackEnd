import assert from "node:assert/strict";
import test from "node:test";
import { mcpOAuthService, mcpServerService } from "../src/services/mcp.service.js";

type TestSchemaProperty = {
  type?: string;
  maxLength?: number;
  maximum?: number;
  minimum?: number;
  exclusiveMinimum?: number;
  enum?: readonly string[];
  required?: readonly string[];
  items?: { required?: readonly string[] };
  [key: string]: unknown;
};

type TestJsonSchema = {
  type: string;
  additionalProperties?: boolean;
  required?: readonly string[];
  properties: Record<string, TestSchemaProperty>;
};

type TestTool = {
  name: string;
  description: string;
  annotations: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
  inputSchema: TestJsonSchema;
  outputSchema: TestJsonSchema;
};

const tools = () => mcpServerService.tools();
const tool = (name: string): TestTool => {
  const match = tools().find((item) => item.name === name);
  assert.ok(match, `MCP tool ${name} must be registered.`);
  return match as unknown as TestTool;
};

test("OAuth discovery advertises Authorization Code, PKCE S256, refresh and dynamic registration", () => {
  const metadata = mcpOAuthService.authorizationServerMetadata();
  assert.match(metadata.issuer, /^https:\/\//);
  assert.match(metadata.authorization_endpoint, /\/api\/mcp\/oauth\/authorize$/);
  assert.match(metadata.token_endpoint, /\/api\/mcp\/oauth\/token$/);
  assert.match(metadata.registration_endpoint, /\/api\/mcp\/oauth\/register$/);
  assert.ok(metadata.response_types_supported.includes("code"));
  assert.ok(metadata.grant_types_supported.includes("authorization_code"));
  assert.ok(metadata.grant_types_supported.includes("refresh_token"));
  assert.deepEqual(metadata.code_challenge_methods_supported, ["S256"]);
  assert.ok(metadata.scopes_supported.includes("mcp"));
});

test("OAuth protected-resource discovery points to the exact MCP resource and trusted issuer", () => {
  const metadata = mcpOAuthService.protectedResourceMetadata();
  assert.match(metadata.resource, /\/api\/mcp$/);
  assert.deepEqual(metadata.authorization_servers, [mcpOAuthService.authorizationServerMetadata().issuer]);
  assert.deepEqual(metadata.bearer_methods_supported, ["header"]);
  assert.ok(metadata.scopes_supported.includes("mcp"));
});

test("MCP exposes only the approved CifraWealth financial tools", () => {
  assert.deepEqual(
    tools().map((item) => item.name),
    [
      "list_transaction_categories",
      "create_category",
      "create_transaction",
      "list_transactions",
      "get_financial_summary",
    ],
  );
});

test("all read-only MCP tools are explicitly annotated and have closed schemas", () => {
  for (const name of ["list_transaction_categories", "list_transactions", "get_financial_summary"]) {
    const item = tool(name);
    assert.equal(item.annotations.readOnlyHint, true);
    assert.equal(item.annotations.destructiveHint, false);
    assert.equal(item.annotations.openWorldHint, false);
    assert.equal(item.inputSchema.additionalProperties, false);
    assert.ok(item.outputSchema);
  }
});

test("category creation is additive, idempotent, and requires user confirmation", () => {
  const item = tool("create_category");
  assert.equal(item.annotations.readOnlyHint, false);
  assert.equal(item.annotations.destructiveHint, true);
  assert.equal(item.annotations.idempotentHint, true);
  assert.equal(item.annotations.openWorldHint, false);
  assert.equal(item.inputSchema.additionalProperties, false);
  assert.deepEqual(item.inputSchema.required, ["nome", "tipo"]);
  assert.equal(item.inputSchema.properties.nome!.type, "string");
  assert.equal(item.inputSchema.properties.nome!.maxLength, 50);
  assert.deepEqual(item.inputSchema.properties.tipo!.enum, ["receita", "despesa"]);
  assert.match(item.description, /confirmação explícita/i);
});

test("transaction creation is financial, validated and requires explicit confirmation", () => {
  const item = tool("create_transaction");
  assert.equal(item.annotations.readOnlyHint, false);
  assert.equal(item.annotations.destructiveHint, true);
  assert.equal(item.annotations.idempotentHint, false);
  assert.equal(item.annotations.openWorldHint, false);
  assert.equal(item.inputSchema.additionalProperties, false);
  assert.deepEqual(item.inputSchema.required, ["tipo", "valor", "descricao", "id_categoria"]);
  assert.equal(item.inputSchema.properties.valor!.type, "number");
  assert.equal(item.inputSchema.properties.valor!.exclusiveMinimum, 0);
  assert.equal(item.inputSchema.properties.valor!.maximum, 99999999.99);
  assert.match(item.description, /confirmação explícita/i);
});

test("transaction queries enforce pagination, date filters and bounded response fields", () => {
  const item = tool("list_transactions");
  assert.equal(item.inputSchema.additionalProperties, false);
  assert.equal(item.inputSchema.properties.limit!.maximum, 50);
  assert.equal(item.inputSchema.properties.page!.minimum, 1);
  assert.deepEqual(item.inputSchema.properties.status!.enum, ["confirmada", "pendente"]);
  assert.equal(item.outputSchema.properties.transactions!.type, "array");
  assert.deepEqual(
    item.outputSchema.properties.transactions!.items!.required,
    ["id_transacao", "id_categoria", "categoria", "tipo", "valor", "descricao", "data_transacao", "status"],
  );
});

test("financial summary is limited to a date range and does not expose transaction history", () => {
  const item = tool("get_financial_summary");
  assert.equal(item.inputSchema.additionalProperties, false);
  assert.deepEqual(Object.keys(item.inputSchema.properties).sort(), ["data_fim", "data_inicio"]);
  assert.ok(item.outputSchema.properties.total_receitas!);
  assert.ok(item.outputSchema.properties.total_despesas!);
  assert.ok(item.outputSchema.properties.saldo!);
  assert.ok(item.outputSchema.properties.por_categoria!);
  assert.equal("transactions" in item.outputSchema.properties, false);
});

test("MCP does not expose bank transfers, account balances, arbitrary dispatch, edits or deletes", () => {
  const names = tools().map((item) => item.name);
  assert.equal(names.some((name) => /transfer|bank|balance|statement|execute|dispatch|update|delete/i.test(name)), false);
});
