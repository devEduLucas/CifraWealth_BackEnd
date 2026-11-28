import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { Request } from "express";
import type { Prisma } from "../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import { env } from "../config/env.js";
import { categoryRepository } from "../repositories/category.repository.js";
import { transactionService } from "./transaction.service.js";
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
      permissions: ["Consultar suas categorias", "Criar receitas e despesas após sua confirmação"],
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

const MCP_TOOLS = [
  {
    name: "list_transaction_categories",
    title: "Listar categorias do CifraWealth",
    description: "Lista apenas as categorias de receita e despesa da conta CifraWealth que o usuário autorizou. Use para identificar a categoria correta antes de criar uma movimentação. Não retorna saldos, histórico ou dados de outras contas.",
    inputSchema: {
      type: "object",
      properties: {
        tipo: { type: "string", enum: ["receita", "despesa"], description: "Opcional: filtra por receita ou despesa." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "create_transaction",
    title: "Registrar movimentação no CifraWealth",
    description: "Registra uma receita ou despesa na conta CifraWealth conectada. Chame somente quando o usuário pedir explicitamente para registrar a movimentação. Nunca invente valor, descrição, tipo, categoria ou data. Liste as categorias do usuário para selecionar uma categoria correspondente. Se qualquer dado estiver faltando ou ambíguo, pergunte antes de chamar. A ferramenta cria um registro e não pode editar ou excluir movimentações. O Gemini deve solicitar confirmação explícita do usuário antes de executar esta ação.",
    inputSchema: {
      type: "object",
      properties: {
        tipo: { type: "string", enum: ["receita", "despesa"], description: "Tipo de movimentação." },
        valor: { type: "number", exclusiveMinimum: 0, maximum: 99999999.99, description: "Valor em reais, com no máximo duas casas decimais." },
        descricao: { type: "string", minLength: 1, maxLength: 200, description: "Descrição da movimentação." },
        id_categoria: { type: "integer", minimum: 1, description: "ID de uma categoria do usuário retornada pela ferramenta list_transaction_categories." },
        data_transacao: { type: "string", format: "date", description: "Data no formato AAAA-MM-DD. Se omitida, será usada a data atual de São Paulo." },
      },
      required: ["tipo", "valor", "descricao", "id_categoria"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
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
          serverInfo: { name: "cifrawealth", title: "CifraWealth", version: "1.0.0" },
          instructions: "O CifraWealth permite consultar as categorias do usuário e registrar uma receita ou despesa mediante pedido e confirmação explícitos. Não oferece acesso a saldos, histórico, edição ou exclusão de transações.",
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
            ? categories.map((category) => `${category.id_categoria}: ${category.nome} (${category.tipo})`).join("\n")
            : "Nenhuma categoria disponível.";
          return {
            status: 200,
            body: jsonRpcResult(id, {
              content: [{ type: "text", text }],
              structuredContent: { categories },
              isError: false,
            }),
          };
        }

        if (toolName === "create_transaction") {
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
          const idempotencyKey = deterministicUuid(`${session.id}:${requestId}`);
          await transactionService.create(session.id_usuario, {
            id_categoria: category.id_categoria,
            valor: value.data,
            tipo: type,
            descricao: args.descricao.trim(),
            data_transacao: validDate.data,
          }, idempotencyKey);

          return {
            status: 200,
            body: jsonRpcResult(id, {
              content: [{ type: "text", text: "Movimentação registrada no CifraWealth." }],
              structuredContent: { message: "Movimentação registrada no CifraWealth.", success: true },
              isError: false,
            }),
          };
        }

        if (toolName === "notifications/initialized") {
          return { status: 202, body: null };
        }
        return { status: 200, body: jsonRpcError(id, -32602, "Unknown tool.") };
      } catch (error) {
        const message = error instanceof Error ? error.message : "Não foi possível concluir a solicitação.";
        return {
          status: 200,
          body: jsonRpcResult(id, {
            content: [{ type: "text", text: message }],
            isError: true,
          }),
        };
      }
    }

    return { status: 200, body: jsonRpcError(id, -32601, "Method not found.") };
  },
};
