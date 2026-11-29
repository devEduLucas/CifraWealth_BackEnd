import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { Request } from "express";
import type { Prisma } from "../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import { env } from "../config/env.js";
import { categoryRepository } from "../repositories/category.repository.js";
import { categoryService } from "./category.service.js";
import { dashboardService } from "./dashboard.service.js";
import { transactionService } from "./transaction.service.js";
import { createCategorySchema } from "../types/category.types.js";
import { dashboardQuerySchema } from "../types/dashboard.types.js";
import { listTransactionsQuerySchema } from "../types/transaction.types.js";
import { todayDateOnly } from "../utils/formatDate.js";
import { AppError } from "../utils/AppError.js";
import { moneySchema, dateOnlySchema } from "../utils/validationSchemas.js";

const MCP_SCOPE = "mcp";
const ACCESS_TOKEN_TTL_MS = 15 * 60 * 1000;
const REFRESH_TOKEN_TTL_MS = 180 * 24 * 60 * 60 * 1000;
const AUTHORIZATION_CODE_TTL_MS = 5 * 60 * 1000;
const AUTHORIZATION_FLOW_TTL_MS = 10 * 60 * 1000;
export type OAuthErrorCode =
  | "invalid_request"
  | "invalid_client"
  | "invalid_grant"
  | "unsupported_grant_type"
  | "invalid_scope"
  | "server_error";

export class OAuthProtocolError extends Error {
  constructor(
    public readonly oauthCode: OAuthErrorCode,
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = "OAuthProtocolError";
  }
}

const GOOGLE_REDIRECT_HOSTS = new Set([
  "oauth-redirect.googleusercontent.com",
  "oauth-redirect-sandbox.googleusercontent.com",
  "oauth-redirect-test.googleusercontent.com",
]);

type OAuthClient = {
  client_id: string;
  client_secret_hash: string;
  client_name: string;
  redirect_uris: Prisma.JsonValue;
};

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

function secureEquals(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function baseUrl(): string {
  return env.MCP_SERVER_URL.replace(/\/+$/, "");
}

function frontendUrl(path: string): string {
  const fallbackOrigin = env.NODE_ENV === "production" ? "https://cifrawealth.vercel.app" : "http://localhost:5173";
  const origin = (env.FRONTEND_URL ?? fallbackOrigin).replace(/\/+$/, "");
  return origin + path;
}

function googleRedirectUriAllowed(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !GOOGLE_REDIRECT_HOSTS.has(url.hostname)) return false;
    if (url.search || url.hash || url.username || url.password) return false;
    return /^\/(r|a)\/[A-Za-z0-9_-]+\/?$/.test(url.pathname);
  } catch {
    return false;
  }
}

function clientRedirectUris(client: OAuthClient): string[] {
  return Array.isArray(client.redirect_uris)
    ? client.redirect_uris.filter((value): value is string => typeof value === "string")
    : [];
}

function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

function deterministicUuid(seed: string): string {
  const bytes = Buffer.from(createHash("sha256").update(seed).digest().subarray(0, 16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export const mcpOAuthService = {
  authorizationServerMetadata() {
    const issuer = baseUrl();
    return {
      issuer,
      authorization_endpoint: `${issuer}/api/mcp/oauth/authorize`,
      token_endpoint: `${issuer}/api/mcp/oauth/token`,
      revocation_endpoint: `${issuer}/api/mcp/oauth/revoke`,
      registration_endpoint: `${issuer}/api/mcp/oauth/register`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      token_endpoint_auth_methods_supported: ["client_secret_post", "client_secret_basic"],
      code_challenge_methods_supported: ["S256"],
      scopes_supported: [MCP_SCOPE],
    };
  },

  protectedResourceMetadata() {
    const issuer = baseUrl();
    return {
      resource: `${issuer}/api/mcp`,
      authorization_servers: [issuer],
      bearer_methods_supported: ["header"],
      scopes_supported: [MCP_SCOPE],
    };
  },

  async registerClient(input: unknown) {
    if (!isRecord(input)) throw new AppError("Dados de registro OAuth inválidos.", 400);
    const clientName = typeof input.client_name === "string" ? input.client_name.trim() : "";
    const redirectUris = input.redirect_uris;

    if (!clientName || clientName.length > 120) {
      throw new AppError("client_name deve ter entre 1 e 120 caracteres.", 400);
    }
    if (!Array.isArray(redirectUris) || redirectUris.length < 1 || redirectUris.length > 10) {
      throw new AppError("Informe ao menos uma redirect_uri válida.", 400);
    }
    if (!redirectUris.every((uri) => typeof uri === "string" && googleRedirectUriAllowed(uri))) {
      throw new AppError("As redirect_uris devem pertencer aos domínios oficiais de redirecionamento do Google.", 400);
    }

    const clientId = `cifrawealth_${randomBytes(16).toString("hex")}`;
    const clientSecret = randomToken(40);
    await prisma.mcp_oauth_clients.create({
      data: {
        client_id: clientId,
        client_secret_hash: sha256(clientSecret),
        client_name: clientName,
        redirect_uris: redirectUris as Prisma.InputJsonValue,
      },
    });

    return {
      client_id: clientId,
      client_secret: clientSecret,
      client_name: clientName,
      redirect_uris: redirectUris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "client_secret_post",
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_secret_expires_at: 0,
    };
  },

  async beginAuthorization(query: Record<string, unknown>) {
    const clientId = typeof query.client_id === "string" ? query.client_id : "";
    const redirectUri = typeof query.redirect_uri === "string" ? query.redirect_uri : "";
    const responseType = typeof query.response_type === "string" ? query.response_type : "";
    const state = typeof query.state === "string" ? query.state : "";
    const challenge = typeof query.code_challenge === "string" ? query.code_challenge : "";
    const challengeMethod = typeof query.code_challenge_method === "string" ? query.code_challenge_method : "";
    const scopeInput = typeof query.scope === "string" ? query.scope.trim() : MCP_SCOPE;
    const scopes = scopeInput.split(/\\s+/).filter(Boolean);

    if (!clientId || !redirectUri || responseType !== "code" || !state || state.length > 512) {
      throw new AppError("Solicitação OAuth incompleta ou inválida.", 400);
    }
    if (!challenge || challenge.length < 43 || challenge.length > 128 || challengeMethod !== "S256") {
      throw new AppError("PKCE é obrigatório e deve usar o método S256.", 400);
    }
    if (scopes.length !== 1 || scopes[0] !== MCP_SCOPE) {
      throw new AppError("Escopo solicitado não suportado.", 400);
    }

    const client = await prisma.mcp_oauth_clients.findUnique({ where: { client_id: clientId } });
    if (!client || !clientRedirectUris(client as OAuthClient).includes(redirectUri)) {
      throw new AppError("Cliente OAuth ou redirect_uri não autorizado.", 400);
    }

    const requestId = randomBytes(16).toString("hex");
    await prisma.mcp_oauth_authorization_flows.create({
      data: {
        id: deterministicUuid(requestId),
        client_id: clientId,
        redirect_uri: redirectUri,
        code_challenge: challenge,
        state,
        scope: MCP_SCOPE,
        stage: "pending",
        expires_at: new Date(Date.now() + AUTHORIZATION_FLOW_TTL_MS),
      },
    });

    return frontendUrl(`/oauth/authorize?request_id=${deterministicUuid(requestId)}`);
  },

  async getAuthorizationRequest(requestId: string) {
    const flow = await prisma.mcp_oauth_authorization_flows.findUnique({
      where: { id: requestId },
      include: { client: { select: { client_name: true } } },
    });
    if (!flow || flow.stage !== "pending" || flow.expires_at <= new Date()) {
      throw new AppError("Esta solicitação de conexão expirou. Inicie a vinculação novamente pelo Gemini.", 404);
    }
    return {
      id: flow.id,
      client_name: flow.client.client_name,
      permissions: [
        "Consultar suas categorias",
        "Criar categorias após sua confirmação",
        "Registrar receitas e despesas após sua confirmação",
        "Consultar transações quando você solicitar",
        "Consultar resumo financeiro do período solicitado",
      ],
      expires_at: flow.expires_at.toISOString(),
    };
  },

  async approveAuthorization(requestId: string, userId: number) {
    const code = randomToken(32);
    const codeHash = sha256(code);
    const now = new Date();

    const flow = await prisma.mcp_oauth_authorization_flows.findUnique({
      where: { id: requestId },
    });
    if (!flow || flow.stage !== "pending" || flow.expires_at <= now) {
      throw new AppError("Esta solicitação de conexão expirou. Inicie novamente pelo Gemini.", 404);
    }

    const updated = await prisma.mcp_oauth_authorization_flows.updateMany({
      where: { id: requestId, stage: "pending", expires_at: { gt: now } },
      data: {
        stage: "issued",
        id_usuario: userId,
        code_hash: codeHash,
        expires_at: new Date(Date.now() + AUTHORIZATION_CODE_TTL_MS),
      },
    });
    if (updated.count !== 1) throw new AppError("Esta solicitação já foi processada.", 409);

    const redirect = new URL(flow.redirect_uri);
    redirect.searchParams.set("code", code);
    redirect.searchParams.set("state", flow.state);
    redirect.searchParams.set("iss", baseUrl());
    return redirect.toString();
  },

  async denyAuthorization(requestId: string) {
    const flow = await prisma.mcp_oauth_authorization_flows.findUnique({
      where: { id: requestId },
    });
    if (!flow || flow.stage !== "pending" || flow.expires_at <= new Date()) {
      throw new AppError("Esta solicitação de conexão expirou.", 404);
    }
    await prisma.mcp_oauth_authorization_flows.delete({ where: { id: requestId } });
    const redirect = new URL(flow.redirect_uri);
    redirect.searchParams.set("error", "access_denied");
    redirect.searchParams.set("error_description", "O usuário não autorizou o CifraWealth.");
    redirect.searchParams.set("state", flow.state);
    return redirect.toString();
  },

  async exchangeToken(body: Record<string, unknown>, authorizationHeader?: string) {
    let clientId = typeof body.client_id === "string" ? body.client_id : "";
    let clientSecret = typeof body.client_secret === "string" ? body.client_secret : "";

    if (authorizationHeader?.startsWith("Basic ")) {
      const decoded = Buffer.from(authorizationHeader.slice(6), "base64").toString("utf8");
      const separator = decoded.indexOf(":");
      if (separator > 0) {
        clientId = decodeURIComponent(decoded.slice(0, separator));
        clientSecret = decodeURIComponent(decoded.slice(separator + 1));
      }
    }
    if (!clientId || !clientSecret) throw new OAuthProtocolError("invalid_client", 401, "Autenticação do cliente OAuth obrigatória.");

    const client = await prisma.mcp_oauth_clients.findUnique({ where: { client_id: clientId } });
    if (!client || !secureEquals(client.client_secret_hash, sha256(clientSecret))) {
      throw new OAuthProtocolError("invalid_client", 401, "Credenciais do cliente OAuth inválidas.");
    }

    const grantType = typeof body.grant_type === "string" ? body.grant_type : "";
    if (grantType === "authorization_code") {
      const code = typeof body.code === "string" ? body.code : "";
      const verifier = typeof body.code_verifier === "string" ? body.code_verifier : "";
      const redirectUri = typeof body.redirect_uri === "string" ? body.redirect_uri : "";
      if (!code || verifier.length < 43 || verifier.length > 128) {
        throw new OAuthProtocolError("invalid_request", 400, "Código de autorização ou PKCE inválido.");
      }

      const result = await prisma.$transaction(async (tx) => {
        const flow = await tx.mcp_oauth_authorization_flows.findFirst({
          where: {
            client_id: clientId,
            code_hash: sha256(code),
            redirect_uri: redirectUri,
            stage: "issued",
            used_at: null,
            expires_at: { gt: new Date() },
          },
        });
        if (!flow || !flow.id_usuario || !secureEquals(flow.code_challenge, pkceChallenge(verifier))) {
          throw new OAuthProtocolError("invalid_grant", 400, "Código de autorização inválido, expirado ou PKCE não confere.");
        }

        const consumed = await tx.mcp_oauth_authorization_flows.updateMany({
          where: { id: flow.id, stage: "issued", used_at: null, expires_at: { gt: new Date() } },
          data: { used_at: new Date() },
        });
        if (consumed.count !== 1) throw new OAuthProtocolError("invalid_grant", 400, "Código de autorização já utilizado.");

        const accessToken = randomToken();
        const refreshToken = randomToken(48);
        const accessExpiresAt = new Date(Date.now() + ACCESS_TOKEN_TTL_MS);
        const refreshExpiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);
        await tx.mcp_oauth_sessions.create({
          data: {
            id: randomUUID(),
            id_usuario: flow.id_usuario,
            client_id: clientId,
            access_token_hash: sha256(accessToken),
            refresh_token_hash: sha256(refreshToken),
            scope: flow.scope,
            access_expires_at: accessExpiresAt,
            refresh_expires_at: refreshExpiresAt,
          },
        });
        return { accessToken, refreshToken, expiresIn: Math.floor(ACCESS_TOKEN_TTL_MS / 1000), scope: flow.scope };
      });
      return {
        access_token: result.accessToken,
        token_type: "Bearer",
        expires_in: result.expiresIn,
        refresh_token: result.refreshToken,
        scope: result.scope,
      };
    }

    if (grantType === "refresh_token") {
      const refreshToken = typeof body.refresh_token === "string" ? body.refresh_token : "";
      if (!refreshToken) throw new OAuthProtocolError("invalid_request", 400, "Refresh token obrigatório.");
      const session = await prisma.mcp_oauth_sessions.findFirst({
        where: {
          client_id: clientId,
          refresh_token_hash: sha256(refreshToken),
          revoked_at: null,
          refresh_expires_at: { gt: new Date() },
        },
      });
      if (!session) throw new OAuthProtocolError("invalid_grant", 400, "Refresh token inválido ou expirado.");

      const accessToken = randomToken();
      const accessExpiresAt = new Date(Date.now() + ACCESS_TOKEN_TTL_MS);
      const refreshExpiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);
      await prisma.mcp_oauth_sessions.update({
        where: { id: session.id },
        data: {
          access_token_hash: sha256(accessToken),
          refresh_expires_at: refreshExpiresAt,
          last_used_at: new Date(),
        },
      });
      // Persistent linking: the refresh token is deliberately reused, not rotated.
      return {
        access_token: accessToken,
        token_type: "Bearer",
        expires_in: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
        refresh_token: refreshToken,
        scope: session.scope,
      };
    }

    throw new OAuthProtocolError("unsupported_grant_type", 400, "grant_type não suportado.");
  },

  async revokeToken(body: Record<string, unknown>, authorizationHeader?: string) {
    let clientId = typeof body.client_id === "string" ? body.client_id : "";
    let clientSecret = typeof body.client_secret === "string" ? body.client_secret : "";
    if (authorizationHeader?.startsWith("Basic ")) {
      const decoded = Buffer.from(authorizationHeader.slice(6), "base64").toString("utf8");
      const separator = decoded.indexOf(":");
      if (separator > 0) {
        clientId = decodeURIComponent(decoded.slice(0, separator));
        clientSecret = decodeURIComponent(decoded.slice(separator + 1));
      }
    }
    const token = typeof body.token === "string" ? body.token : "";
    if (!clientId || !clientSecret || !token) throw new OAuthProtocolError("invalid_request", 400, "Credenciais e token obrigatórios.");

    const client = await prisma.mcp_oauth_clients.findUnique({ where: { client_id: clientId } });
    if (!client || !secureEquals(client.client_secret_hash, sha256(clientSecret))) {
      throw new OAuthProtocolError("invalid_client", 401, "Credenciais OAuth inválidas.");
    }
    const tokenHash = sha256(token);
    await prisma.mcp_oauth_sessions.updateMany({
      where: { client_id: clientId, revoked_at: null, OR: [{ access_token_hash: tokenHash }, { refresh_token_hash: tokenHash }] },
      data: { revoked_at: new Date() },
    });
  },

  async authenticateAccessToken(req: Request) {
    const header = req.header("Authorization");
    if (!header?.startsWith("Bearer ")) throw new AppError("Token OAuth não informado.", 401);
    const token = header.slice("Bearer ".length).trim();
    if (token.length < 32 || token.length > 256) throw new AppError("Token OAuth inválido.", 401);

    const session = await prisma.mcp_oauth_sessions.findFirst({
      where: {
        access_token_hash: sha256(token),
        revoked_at: null,
        access_expires_at: { gt: new Date() },
        refresh_expires_at: { gt: new Date() },
      },
      select: { id: true, id_usuario: true, scope: true },
    });
    if (!session) throw new AppError("Token OAuth inválido ou expirado.", 401);
    if (session.scope !== MCP_SCOPE) throw new AppError("Escopo OAuth insuficiente.", 403);
    await prisma.mcp_oauth_sessions.update({ where: { id: session.id }, data: { last_used_at: new Date() } });
    return session;
  },
};

type McpCategory = {
  id_categoria: number;
  nome: string;
  tipo: "receita" | "despesa";
};

function formatBrl(value: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
}

function toolResult(id: unknown, text: string, structuredContent: unknown) {
  return {
    status: 200,
    body: jsonRpcResult(id, {
      content: [{ type: "text", text }],
      structuredContent,
      isError: false,
    }),
  };
}

function toolErrorResult(id: unknown, error: unknown) {
  const message = error instanceof AppError
    ? error.message
    : "Não foi possível concluir a solicitação.";
  return {
    status: 200,
    body: jsonRpcResult(id, {
      content: [{ type: "text", text: message }],
      isError: true,
    }),
  };
}

const MCP_TOOLS = [
  {
    name: "list_transaction_categories",
    title: "Consultar categorias do CifraWealth",
    description: "Consulta os nomes, identificadores e tipos das categorias da conta CifraWealth conectada. Use antes de criar ou classificar uma movimentação. Não retorna transações, saldo ou dados de outras contas.",
    inputSchema: {
      type: "object",
      properties: {
        tipo: { type: "string", enum: ["receita", "despesa"], description: "Opcional: filtra as categorias por receita ou despesa." },
      },
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        categories: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id_categoria: { type: "integer" },
              nome: { type: "string" },
              tipo: { type: "string", enum: ["receita", "despesa"] },
            },
            required: ["id_categoria", "nome", "tipo"],
            additionalProperties: false,
          },
        },
      },
      required: ["categories"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "create_category",
    title: "Criar categoria no CifraWealth",
    description: "Cria uma categoria pessoal de receita ou despesa na conta conectada. Use somente quando o usuário pedir explicitamente para criar uma categoria. Nunca invente o nome ou o tipo; se algum deles estiver ausente ou ambíguo, pergunte antes. A conexão com o CifraWealth não é autorização automática para criar categorias: solicite confirmação explícita antes de chamar esta ferramenta. Se a categoria com o mesmo nome e tipo já existir, ela será retornada sem criar uma duplicata.",
    inputSchema: {
      type: "object",
      properties: {
        nome: { type: "string", minLength: 1, maxLength: 50, description: "Nome escolhido pelo usuário para a categoria, com até 50 caracteres." },
        tipo: { type: "string", enum: ["receita", "despesa"], description: "Indica se a categoria classifica receitas ou despesas." },
      },
      required: ["nome", "tipo"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        category: {
          type: "object",
          properties: {
            id_categoria: { type: "integer" },
            nome: { type: "string" },
            tipo: { type: "string", enum: ["receita", "despesa"] },
          },
          required: ["id_categoria", "nome", "tipo"],
          additionalProperties: false,
        },
        already_exists: { type: "boolean" },
      },
      required: ["category", "already_exists"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "create_transaction",
    title: "Registrar receita ou despesa no CifraWealth",
    description: "Registra uma receita ou despesa na conta CifraWealth conectada. Chame somente quando o usuário pedir explicitamente para registrar a movimentação. Nunca invente valor, descrição, tipo, categoria ou data. Consulte as categorias do usuário e use uma categoria compatível. Se qualquer dado estiver faltando ou ambíguo, pergunte antes de chamar. Solicite confirmação explícita do usuário para cada lançamento; conectar o CifraWealth não autoriza lançamentos futuros automaticamente. A ferramenta não edita nem exclui transações.",
    inputSchema: {
      type: "object",
      properties: {
        tipo: { type: "string", enum: ["receita", "despesa"], description: "Tipo da movimentação." },
        valor: { type: "number", exclusiveMinimum: 0, maximum: 99999999.99, description: "Valor em reais, positivo, com no máximo duas casas decimais." },
        descricao: { type: "string", minLength: 1, maxLength: 200, description: "Descrição informada pelo usuário." },
        id_categoria: { type: "integer", minimum: 1, description: "Identificador de uma categoria do próprio usuário retornada por list_transaction_categories." },
        data_transacao: { type: "string", format: "date", description: "Data no formato AAAA-MM-DD. Se omitida, o servidor usa a data atual de São Paulo." },
      },
      required: ["tipo", "valor", "descricao", "id_categoria"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        success: { type: "boolean" },
        message: { type: "string" },
      },
      required: ["success", "message"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "list_transactions",
    title: "Consultar transações do CifraWealth",
    description: "Consulta as transações da conta conectada, com filtros opcionais por tipo, categoria, situação e período. Retorna apenas identificador, tipo, valor, descrição, data, situação e nome da categoria. Cada chamada retorna no máximo 50 itens; use a paginação para continuar. Só consulte dados quando o usuário pedir, não amplie o período por conta própria e nunca tente acessar outra conta.",
    inputSchema: {
      type: "object",
      properties: {
        tipo: { type: "string", enum: ["receita", "despesa"], description: "Opcional: filtra receita ou despesa." },
        id_categoria: { type: "integer", minimum: 1, description: "Opcional: ID de categoria pertencente ao usuário." },
        data_inicio: { type: "string", format: "date", description: "Opcional: início do período inclusivo, no formato AAAA-MM-DD." },
        data_fim: { type: "string", format: "date", description: "Opcional: fim do período inclusivo, no formato AAAA-MM-DD." },
        status: { type: "string", enum: ["confirmada", "pendente"], description: "Opcional: filtra movimentações confirmadas ou pendentes." },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 20, description: "Quantidade de registros por página; padrão 20 e máximo 50." },
        page: { type: "integer", minimum: 1, maximum: 10000, default: 1, description: "Página dos resultados; começa em 1." },
      },
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        transactions: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id_transacao: { type: "integer" },
              id_categoria: { type: "integer" },
              categoria: { type: "string" },
              tipo: { type: "string", enum: ["receita", "despesa"] },
              valor: { type: "number" },
              descricao: { type: "string" },
              data_transacao: { type: "string", format: "date" },
              status: { type: "string", enum: ["confirmada", "pendente"] },
            },
            required: ["id_transacao", "id_categoria", "categoria", "tipo", "valor", "descricao", "data_transacao", "status"],
            additionalProperties: false,
          },
        },
        page: { type: "integer" },
        limit: { type: "integer" },
        returned: { type: "integer" },
      },
      required: ["transactions", "page", "limit", "returned"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "get_financial_summary",
    title: "Consultar resumo financeiro do CifraWealth",
    description: "Consulta o total de receitas, despesas, saldo e totais por categoria das movimentações confirmadas da conta conectada. Se nenhum período for informado, usa o mês atual até hoje (fuso de São Paulo). Para outro período, informe as datas. Não inclui transações pendentes nem datas futuras e só deve ser chamada quando o usuário solicitar uma consulta financeira.",
    inputSchema: {
      type: "object",
      properties: {
        data_inicio: { type: "string", format: "date", description: "Opcional: início inclusivo no formato AAAA-MM-DD. O padrão é o primeiro dia do mês atual." },
        data_fim: { type: "string", format: "date", description: "Opcional: fim inclusivo no formato AAAA-MM-DD. O padrão é hoje em São Paulo." },
      },
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        data_inicio: { type: "string", format: "date" },
        data_fim: { type: "string", format: "date" },
        saldo: { type: "number" },
        total_receitas: { type: "number" },
        total_despesas: { type: "number" },
        por_categoria: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id_categoria: { type: "integer" },
              nome: { type: "string" },
              tipo: { type: "string", enum: ["receita", "despesa"] },
              total: { type: "number" },
            },
            required: ["id_categoria", "nome", "tipo", "total"],
            additionalProperties: false,
          },
        },
      },
      required: ["data_inicio", "data_fim", "saldo", "total_receitas", "total_despesas", "por_categoria"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
] as const;

function jsonRpcError(id: unknown, code: number, message: string) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

function jsonRpcResult(id: unknown, result: unknown) {
  return { jsonrpc: "2.0", id, result };
}

export const mcpServerService = {
  tools(): typeof MCP_TOOLS {
    return MCP_TOOLS;
  },

  async handleRequest(req: Request, payload: unknown) {
    if (!isRecord(payload) || payload.jsonrpc !== "2.0" || typeof payload.method !== "string") {
      return { status: 400, body: jsonRpcError(isRecord(payload) ? payload.id : null, -32600, "Invalid JSON-RPC request.") };
    }

    const method = payload.method;
    const id = payload.id;
    if (method.startsWith("notifications/")) return { status: 202, body: null };

    let session: Awaited<ReturnType<typeof mcpOAuthService.authenticateAccessToken>>;
    try {
      session = await mcpOAuthService.authenticateAccessToken(req);
    } catch (error) {
      const status = error instanceof AppError ? error.statusCode : 401;
      return {
        status,
        body: status === 401
          ? { error: "invalid_token", error_description: "OAuth bearer token missing, invalid, or expired." }
          : jsonRpcError(id, -32003, "Insufficient OAuth scope."),
      };
    }

    if (method === "initialize") {
      const requested = isRecord(payload.params) && typeof payload.params.protocolVersion === "string"
        ? payload.params.protocolVersion
        : "2025-11-25";
      const supported = new Set(["2025-11-25", "2025-06-18", "2025-03-26"]);
      return {
        status: 200,
        protocolVersion: supported.has(requested) ? requested : "2025-11-25",
        body: jsonRpcResult(id, {
          protocolVersion: supported.has(requested) ? requested : "2025-11-25",
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "cifrawealth", title: "CifraWealth", version: "1.1.0" },
          instructions: "O CifraWealth permite consultar categorias, criar categorias, registrar receitas e despesas, consultar transações filtradas e obter resumos financeiros da conta autorizada. Todos os dados pertencem somente ao usuário autenticado. Nunca use IDs de outra conta. Para criar uma categoria ou movimentação, exija pedido explícito, confirme os dados com o usuário e aguarde a confirmação antes de chamar a ferramenta. Não trate a conexão OAuth como consentimento para lançamentos individuais. Resumos incluem somente movimentações confirmadas até hoje em São Paulo; transações pendentes não entram nos totais. Não existem ferramentas para transferir dinheiro, editar ou excluir registros, nem para acessar contas bancárias externas.",
        }),
      };
    }

    if (method === "ping") return { status: 200, body: jsonRpcResult(id, {}) };

    if (method === "tools/list") {
      return { status: 200, body: jsonRpcResult(id, { tools: MCP_TOOLS }) };
    }

    if (method === "tools/call") {
      const params = isRecord(payload.params) ? payload.params : {};
      const toolName = typeof params.name === "string" ? params.name : "";
      const args = isRecord(params.arguments) ? params.arguments : {};

      try {
        if (toolName === "list_transaction_categories") {
          if (Object.keys(args).some((key) => key !== "tipo")) {
            throw new AppError("Parâmetro não reconhecido para consulta de categorias.", 400);
          }
          const typeValue = args.tipo;
          if (typeValue !== undefined && typeValue !== "receita" && typeValue !== "despesa") {
            throw new AppError("O tipo deve ser receita ou despesa.", 400);
          }
          const categories = (await categoryRepository.findAllByUser(session.id_usuario))
            .filter((category) => typeValue === undefined || category.tipo === typeValue)
            .filter((category) => {
              const normalized = category.nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
              return normalized !== "importacao bancaria";
            })
            .map((category) => ({
              id_categoria: category.id_categoria,
              nome: category.nome,
              tipo: category.tipo,
            }));
          const text = categories.length
            ? categories.map((category) => [category.id_categoria, ": ", category.nome, " (", category.tipo, ")"].join("")).join("\n")
            : "Nenhuma categoria disponível.";
          return toolResult(id, text, { categories });
        }

        if (toolName === "create_category") {
          if (Object.keys(args).some((key) => key !== "nome" && key !== "tipo")) {
            throw new AppError("Informe somente o nome e o tipo da categoria.", 400);
          }
          const parsed = createCategorySchema.safeParse({ nome: args.nome, tipo: args.tipo });
          if (!parsed.success) {
            throw new AppError(parsed.error.issues.map((issue) => issue.message).join(" "), 400);
          }

          let category: McpCategory | null = await categoryRepository.findByNameAndType(
            session.id_usuario,
            parsed.data.nome,
            parsed.data.tipo,
          );
          let alreadyExists = category !== null;

          if (!category) {
            try {
              category = await categoryService.create(session.id_usuario, parsed.data);
            } catch (error) {
              const isDuplicate = (error instanceof AppError && error.statusCode === 409)
                || (isRecord(error) && error.code === "P2002");
              if (!isDuplicate) throw error;
              category = await categoryRepository.findByNameAndType(
                session.id_usuario,
                parsed.data.nome,
                parsed.data.tipo,
              );
              if (!category) throw error;
              alreadyExists = true;
            }
          }

          if (!category) {
            throw new AppError("Não foi possível confirmar a categoria criada.", 500);
          }

          const categoryResult = {
            id_categoria: category.id_categoria,
            nome: category.nome,
            tipo: category.tipo,
          };
          const message = alreadyExists
            ? "A categoria " + category.nome + " (" + category.tipo + ") já existia. Nenhuma duplicata foi criada."
            : "Categoria " + category.nome + " criada para " + (category.tipo === "receita" ? "receitas" : "despesas") + ".";
          return toolResult(id, message, { category: categoryResult, already_exists: alreadyExists });
        }

        if (toolName === "create_transaction") {
          const allowed = new Set(["tipo", "valor", "descricao", "id_categoria", "data_transacao"]);
          if (Object.keys(args).some((key) => !allowed.has(key))) {
            throw new AppError("A movimentação contém um campo não reconhecido.", 400);
          }
          const type = args.tipo;
          if (type !== "receita" && type !== "despesa") throw new AppError("Informe se a movimentação é receita ou despesa.", 400);
          const value = moneySchema.safeParse(args.valor);
          if (!value.success) throw new AppError("Informe um valor positivo válido, com no máximo duas casas decimais.", 400);
          if (typeof args.descricao !== "string" || !args.descricao.trim() || args.descricao.trim().length > 200) {
            throw new AppError("Informe uma descrição de até 200 caracteres.", 400);
          }
          if (!Number.isInteger(args.id_categoria) || Number(args.id_categoria) <= 0) {
            throw new AppError("Selecione uma categoria válida do CifraWealth.", 400);
          }
          const date = args.data_transacao === undefined ? todayDateOnly() : args.data_transacao;
          const validDate = dateOnlySchema.safeParse(date);
          if (!validDate.success) throw new AppError("A data deve ser válida e estar no formato AAAA-MM-DD.", 400);

          const category = await categoryRepository.findByIdAndUser(Number(args.id_categoria), session.id_usuario);
          if (!category) throw new AppError("A categoria selecionada não pertence à sua conta.", 400);
          if (category.tipo !== type) throw new AppError("A categoria não corresponde ao tipo de movimentação.", 400);
          const normalizedCategory = category.nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
          if (normalizedCategory === "importacao bancaria") throw new AppError("A categoria de importação bancária não pode ser usada em lançamentos manuais.", 400);

          const requestId = id === undefined || id === null ? randomToken(16) : String(id);
          const idempotencyKey = deterministicUuid(session.id + ":" + requestId);
          await transactionService.create(session.id_usuario, {
            id_categoria: category.id_categoria,
            valor: value.data,
            tipo: type,
            descricao: args.descricao.trim(),
            data_transacao: validDate.data,
          }, idempotencyKey);

          return toolResult(id, "Movimentação registrada no CifraWealth.", {
            success: true,
            message: "Movimentação registrada no CifraWealth.",
          });
        }

        if (toolName === "list_transactions") {
          const allowed = new Set(["tipo", "id_categoria", "data_inicio", "data_fim", "status", "limit", "page"]);
          if (Object.keys(args).some((key) => !allowed.has(key))) {
            throw new AppError("A consulta contém um filtro não reconhecido.", 400);
          }
          const parsed = listTransactionsQuerySchema.safeParse({
            ...args,
            limit: args.limit === undefined ? 20 : args.limit,
            page: args.page === undefined ? 1 : args.page,
          });
          if (!parsed.success) {
            throw new AppError(parsed.error.issues.map((issue) => issue.message).join(" "), 400);
          }
          const query = parsed.data;
          if ((query.limit ?? 20) > 50 || (query.page ?? 1) > 10000) {
            throw new AppError("A consulta permite até 50 transações por página e no máximo 10.000 páginas.", 400);
          }

          const [transactions, categories] = await Promise.all([
            transactionService.list(session.id_usuario, query),
            categoryRepository.findAllByUser(session.id_usuario),
          ]);
          const categoryNames = new Map(categories.map((category) => [category.id_categoria, category.nome]));
          const items = transactions.map((transaction) => ({
            ...transaction,
            categoria: categoryNames.get(transaction.id_categoria) ?? "Categoria não encontrada",
          }));
          const text = items.length
            ? items.map((transaction) => [
              transaction.data_transacao,
              transaction.tipo,
              formatBrl(transaction.valor),
              transaction.descricao,
              transaction.categoria,
              transaction.status,
            ].join(" | ")).join("\n")
            : "Nenhuma transação encontrada com os filtros informados.";
          return toolResult(id, text, {
            transactions: items,
            page: query.page ?? 1,
            limit: query.limit ?? 20,
            returned: items.length,
          });
        }

        if (toolName === "get_financial_summary") {
          if (Object.keys(args).some((key) => key !== "data_inicio" && key !== "data_fim")) {
            throw new AppError("Informe somente as datas inicial e final do resumo.", 400);
          }
          const today = todayDateOnly();
          const defaultStart = today.slice(0, 7) + "-01";
          const parsed = dashboardQuerySchema.safeParse({
            data_inicio: args.data_inicio === undefined ? defaultStart : args.data_inicio,
            data_fim: args.data_fim === undefined ? today : args.data_fim,
          });
          if (!parsed.success) {
            throw new AppError(parsed.error.issues.map((issue) => issue.message).join(" "), 400);
          }
          if (parsed.data.data_fim && parsed.data.data_fim > today) {
            throw new AppError("O resumo financeiro considera somente datas até hoje em São Paulo.", 400);
          }

          const summary = await dashboardService.getSummary(session.id_usuario, parsed.data);
          const dataInicio = parsed.data.data_inicio ?? defaultStart;
          const dataFim = parsed.data.data_fim ?? today;
          const categoryLines = summary.por_categoria.length
            ? summary.por_categoria.map((category) => [
              category.nome,
              " (",
              category.tipo,
              "): ",
              formatBrl(category.total),
            ].join("")).join("\n")
            : "Nenhuma movimentação confirmada no período.";
          const text = [
            "Período: " + dataInicio + " a " + dataFim,
            "Receitas confirmadas: " + formatBrl(summary.total_receitas),
            "Despesas confirmadas: " + formatBrl(summary.total_despesas),
            "Saldo do período: " + formatBrl(summary.saldo),
            "Totais por categoria:",
            categoryLines,
          ].join("\n");
          return toolResult(id, text, {
            data_inicio: dataInicio,
            data_fim: dataFim,
            saldo: summary.saldo,
            total_receitas: summary.total_receitas,
            total_despesas: summary.total_despesas,
            por_categoria: summary.por_categoria,
          });
        }

        return {
          status: 200,
          body: jsonRpcError(id, -32602, "Unknown tool."),
        };
      } catch (error) {
        return toolErrorResult(id, error);
      }
    }

    return { status: 200, body: jsonRpcError(id, -32601, "Method not found.") };
  },
};
