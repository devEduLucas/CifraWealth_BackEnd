import assert from "node:assert/strict";
import test from "node:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Request } from "express";
import { prisma } from "../src/lib/prisma.js";
import { env } from "../src/config/env.js";
import { mcpServerService } from "../src/services/mcp.service.js";
import { todayDateOnly } from "../src/utils/formatDate.js";
import { userRepository } from "../src/repositories/user.repository.js";
import { mcpOAuthService } from "../src/services/mcp.service.js";

type CategoryResult = {
  id_categoria: number;
  nome: string;
  tipo: "receita" | "despesa";
};

type TransactionResult = {
  id_transacao: number;
  id_categoria: number;
  categoria: string;
  tipo: "receita" | "despesa";
  valor: number;
  descricao: string;
  data_transacao: string;
  status: "confirmada" | "pendente";
};

type StructuredResult = {
  categories?: CategoryResult[];
  category?: CategoryResult;
  already_exists?: boolean;
  success?: boolean;
  message?: string;
  transactions?: TransactionResult[];
  page?: number;
  limit?: number;
  returned?: number;
  data_inicio?: string;
  data_fim?: string;
  saldo?: number;
  total_receitas?: number;
  total_despesas?: number;
  por_categoria?: Array<{ id_categoria: number; nome: string; tipo: "receita" | "despesa"; total: number }>;
};

type ToolResult = {
  structuredContent?: StructuredResult;
  isError?: boolean;
  content?: Array<{ type: string; text: string }>;
};

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

test("MCP: cria categorias, registra e consulta transações e resume somente os dados da conta autorizada", async () => {
  const databaseHost = new URL(env.DATABASE_URL).hostname;
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(databaseHost), "Os testes MCP de integração usam somente MySQL local.");

  const suffix = randomUUID();
  const emails: string[] = [];
  let clientId: string | undefined;
  let oauthClientId: string | undefined;
  const userIds: number[] = [];

  try {
    const userA = await prisma.usuarios.create({
      data: {
        nome: "MCP Teste A",
        email: "mcp-a-" + suffix + "@example.test",
        senha: null,
        email_verificado: true,
      },
    });
    emails.push(userA.email);
    userIds.push(userA.id_usuario);

    const userB = await prisma.usuarios.create({
      data: {
        nome: "MCP Teste B",
        email: "mcp-b-" + suffix + "@example.test",
        senha: null,
        email_verificado: true,
      },
    });
    emails.push(userB.email);
    userIds.push(userB.id_usuario);

    const categoryIncome = await prisma.categorias.create({
      data: { id_usuario: userA.id_usuario, nome: "Salário MCP", tipo: "receita" },
    });
    const categoryExpense = await prisma.categorias.create({
      data: { id_usuario: userA.id_usuario, nome: "Mercado MCP", tipo: "despesa" },
    });
    const foreignCategory = await prisma.categorias.create({
      data: { id_usuario: userB.id_usuario, nome: "Categoria privada B", tipo: "despesa" },
    });

    clientId = "cifrawealth_test_" + randomBytes(12).toString("hex");
    await prisma.mcp_oauth_clients.create({
      data: {
        client_id: clientId,
        client_secret_hash: hash(randomBytes(32).toString("hex")),
        client_name: "CifraWealth MCP integration test",
        redirect_uris: [],
      },
    });

    const accessA = randomBytes(40).toString("base64url");
    const accessB = randomBytes(40).toString("base64url");
    const createSession = (userId: number, accessToken: string) =>
      prisma.mcp_oauth_sessions.create({
        data: {
          id: randomUUID(),
          id_usuario: userId,
          client_id: clientId!,
          access_token_hash: hash(accessToken),
          refresh_token_hash: hash(randomBytes(40).toString("base64url")),
          scope: "mcp",
          access_expires_at: new Date(Date.now() + 15 * 60 * 1000),
          refresh_expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
      });
    await Promise.all([
      createSession(userA.id_usuario, accessA),
      createSession(userB.id_usuario, accessB),
    ]);

    const requestFor = (token: string) => ({
      header(name: string) {
        return name.toLowerCase() === "authorization" ? "Bearer " + token : undefined;
      },
    }) as unknown as Request;

    const invoke = async (
      token: string,
      id: string,
      name: string,
      args: Record<string, unknown> = {},
    ): Promise<ToolResult> => {
      const response = await mcpServerService.handleRequest(requestFor(token), {
        jsonrpc: "2.0",
        id,
        method: "tools/call",
        params: { name, arguments: args },
      });
      assert.equal(response.status, 200);
      const body = response.body as { result?: ToolResult };
      assert.ok(body.result);
      return body.result;
    };

    const categoriesA = await invoke(accessA, "categories-a", "list_transaction_categories");
    assert.equal(categoriesA.isError, false);
    assert.deepEqual(
      categoriesA.structuredContent?.categories?.map((item) => item.id_categoria).sort((a, b) => a - b),
      [categoryIncome.id_categoria, categoryExpense.id_categoria].sort((a, b) => a - b),
    );
    assert.equal(categoriesA.structuredContent?.categories?.some((item) => item.id_categoria === foreignCategory.id_categoria), false);

    const categoriesB = await invoke(accessB, "categories-b", "list_transaction_categories");
    assert.equal(categoriesB.structuredContent?.categories?.length, 1);
    assert.equal(categoriesB.structuredContent?.categories?.[0]?.id_categoria, foreignCategory.id_categoria);

    const createdCategory = await invoke(accessA, "create-category", "create_category", {
      nome: "Academia MCP",
      tipo: "despesa",
    });
    assert.equal(createdCategory.isError, false);
    assert.equal(createdCategory.structuredContent?.already_exists, false);
    assert.equal(createdCategory.structuredContent?.category?.nome, "Academia MCP");
    const createdCategoryId = createdCategory.structuredContent?.category?.id_categoria;
    assert.ok(createdCategoryId);

    const duplicateCategory = await invoke(accessA, "create-category-again", "create_category", {
      nome: "Academia MCP",
      tipo: "despesa",
    });
    assert.equal(duplicateCategory.isError, false);
    assert.equal(duplicateCategory.structuredContent?.already_exists, true);
    assert.equal(duplicateCategory.structuredContent?.category?.id_categoria, createdCategoryId);
    assert.equal(
      await prisma.categorias.count({ where: { id_usuario: userA.id_usuario, nome: "Academia MCP", tipo: "despesa" } }),
      1,
    );

    const today = todayDateOnly();
    const expenseArgs = {
      tipo: "despesa",
      valor: 25.5,
      descricao: "Compra de teste",
      id_categoria: categoryExpense.id_categoria,
      data_transacao: today,
    };
    const expense = await invoke(accessA, "expense-call-1", "create_transaction", expenseArgs);
    assert.equal(expense.isError, false);
    assert.equal(expense.structuredContent?.success, true);

    const retriedExpense = await invoke(accessA, "expense-call-1", "create_transaction", expenseArgs);
    assert.equal(retriedExpense.isError, false);
    assert.equal(
      await prisma.transacoes.count({
        where: { id_usuario: userA.id_usuario, descricao: "Compra de teste" },
      }),
      1,
      "A repetição do mesmo JSON-RPC request id não deve duplicar a transação.",
    );

    const income = await invoke(accessA, "income-call-1", "create_transaction", {
      tipo: "receita",
      valor: 100,
      descricao: "Pagamento de teste",
      id_categoria: categoryIncome.id_categoria,
      data_transacao: today,
    });
    assert.equal(income.isError, false);

    const foreignCategoryAttempt = await invoke(accessA, "foreign-category", "create_transaction", {
      tipo: "despesa",
      valor: 10,
      descricao: "Não deve ser gravada",
      id_categoria: foreignCategory.id_categoria,
      data_transacao: today,
    });
    assert.equal(foreignCategoryAttempt.isError, true);
    assert.match(foreignCategoryAttempt.content?.[0]?.text ?? "", /não pertence à sua conta/i);

    const transactions = await invoke(accessA, "list-transactions", "list_transactions", {
      tipo: "despesa",
      data_inicio: today,
      data_fim: today,
      limit: 50,
      page: 1,
    });
    assert.equal(transactions.isError, false);
    assert.equal(transactions.structuredContent?.returned, 1);
    assert.equal(transactions.structuredContent?.transactions?.[0]?.categoria, "Mercado MCP");
    assert.equal(transactions.structuredContent?.transactions?.[0]?.valor, 25.5);

    const summary = await invoke(accessA, "summary", "get_financial_summary", {
      data_inicio: today,
      data_fim: today,
    });
    assert.equal(summary.isError, false);
    assert.equal(summary.structuredContent?.total_receitas, 100);
    assert.equal(summary.structuredContent?.total_despesas, 25.5);
    assert.equal(summary.structuredContent?.saldo, 74.5);

    const summaryB = await invoke(accessB, "summary-b", "get_financial_summary", {
      data_inicio: today,
      data_fim: today,
    });
    assert.equal(summaryB.structuredContent?.total_receitas, 0);
    assert.equal(summaryB.structuredContent?.total_despesas, 0);
    assert.equal(summaryB.structuredContent?.saldo, 0);

    const currentUserB = await prisma.usuarios.findUniqueOrThrow({
      where: { id_usuario: userB.id_usuario },
    });
    const credentialUpdate = await userRepository.updatePasswordIfCurrent(
      currentUserB,
      randomBytes(32).toString("hex"),
    );
    assert.equal(credentialUpdate.count, 1);

    const revokedSessionCall = await mcpServerService.handleRequest(requestFor(accessB), {
      jsonrpc: "2.0",
      id: "after-credential-change",
      method: "tools/list",
    });
    assert.equal(revokedSessionCall.status, 401, "A troca de senha deve revogar imediatamente a sessão MCP existente.");

    const oauthRedirectUri = "https://oauth-redirect.googleusercontent.com/r/test-app-cifrawealth-backend";
    const oauthClient = await mcpOAuthService.registerClient({
      client_name: "Gemini Connected App integration test",
      redirect_uris: [oauthRedirectUri],
    });
    oauthClientId = oauthClient.client_id;
    const persistedClient = await prisma.mcp_oauth_clients.findUniqueOrThrow({
      where: { client_id: oauthClient.client_id },
    });
    assert.notEqual(persistedClient.client_secret_hash, oauthClient.client_secret);

    const verifier = randomBytes(48).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const state = randomUUID();
    const authorizationUrl = await mcpOAuthService.beginAuthorization({
      client_id: oauthClient.client_id,
      redirect_uri: oauthRedirectUri,
      response_type: "code",
      scope: "mcp",
      state,
      code_challenge: challenge,
      code_challenge_method: "S256",
    });
    const authorizationRequestId = new URL(authorizationUrl).searchParams.get("request_id");
    assert.ok(authorizationRequestId);

    const consentRequest = await mcpOAuthService.getAuthorizationRequest(authorizationRequestId);
    assert.equal(consentRequest.client_name, "Gemini Connected App integration test");
    const callbackUrl = await mcpOAuthService.approveAuthorization(authorizationRequestId, userA.id_usuario);
    const callback = new URL(callbackUrl);
    assert.equal(callback.searchParams.get("state"), state);
    const authorizationCode = callback.searchParams.get("code");
    assert.ok(authorizationCode);

    const exchanged = await mcpOAuthService.exchangeToken({
      grant_type: "authorization_code",
      client_id: oauthClient.client_id,
      client_secret: oauthClient.client_secret,
      redirect_uri: oauthRedirectUri,
      code: authorizationCode,
      code_verifier: verifier,
    });
    assert.equal(exchanged.token_type, "Bearer");
    assert.equal(exchanged.expires_in, 15 * 60);
    assert.equal(typeof exchanged.access_token, "string");
    assert.equal(typeof exchanged.refresh_token, "string");

    const oauthCall = await mcpServerService.handleRequest(requestFor(exchanged.access_token), {
      jsonrpc: "2.0",
      id: "oauth-authorized-tools-list",
      method: "tools/list",
    });
    assert.equal(oauthCall.status, 200);

    const refreshed = await mcpOAuthService.exchangeToken({
      grant_type: "refresh_token",
      client_id: oauthClient.client_id,
      client_secret: oauthClient.client_secret,
      refresh_token: exchanged.refresh_token,
    });
    assert.equal(refreshed.refresh_token, exchanged.refresh_token, "O refresh token persistente permanece estável durante o vínculo.");
    assert.notEqual(refreshed.access_token, exchanged.access_token);

    await mcpOAuthService.revokeToken({
      client_id: oauthClient.client_id,
      client_secret: oauthClient.client_secret,
      token: refreshed.refresh_token,
    });
    const revokedCall = await mcpServerService.handleRequest(requestFor(refreshed.access_token), {
      jsonrpc: "2.0",
      id: "oauth-revoked-tools-list",
      method: "tools/list",
    });
    assert.equal(revokedCall.status, 401);
  } finally {
    if (clientId || oauthClientId) {
      await prisma.mcp_oauth_clients.deleteMany({
        where: { client_id: { in: [clientId, oauthClientId].filter((value): value is string => Boolean(value)) } },
      });
    }
    if (userIds.length > 0) {
      await prisma.transacoes.deleteMany({ where: { id_usuario: { in: userIds } } });
      await prisma.metas_financeiras.deleteMany({ where: { id_usuario: { in: userIds } } });
      await prisma.categorias.deleteMany({ where: { id_usuario: { in: userIds } } });
      await prisma.usuarios.deleteMany({ where: { id_usuario: { in: userIds } } });
    }
    if (emails.length > 0) {
      await prisma.usuarios.deleteMany({ where: { email: { in: emails } } });
    }
  }
});
