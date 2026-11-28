import { Router } from "express";
import type { Request, Response } from "express";
import rateLimit from "express-rate-limit";
import { createHash } from "node:crypto";
import { authMiddleware } from "../middlewares/auth.middleware.js";
import { AppError } from "../utils/AppError.js";
import { mcpOAuthService, mcpServerService, OAuthProtocolError } from "../services/mcp.service.js";
import { env } from "../config/env.js";

export const mcpRoutes = Router();

const registrationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "temporarily_unavailable", error_description: "Muitas solicitações de registro OAuth. Tente novamente mais tarde." },
});

const authorizationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "temporarily_unavailable", error_description: "Muitas solicitações de autorização. Tente novamente mais tarde." },
});

const tokenLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 1000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "temporarily_unavailable", error_description: "Muitas solicitações de token. Tente novamente mais tarde." },
});

const mcpLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const authorization = req.header("Authorization");
    const identity = authorization ?? req.ip ?? "anonymous";
    return createHash("sha256").update(identity).digest("hex");
  },
});

function errorResponse(res: Response, error: unknown, oauth = false) {
  const status = error instanceof OAuthProtocolError
    ? error.statusCode
    : error instanceof AppError ? error.statusCode : 500;
  const message = error instanceof Error ? error.message : "Não foi possível concluir a solicitação.";
  if (oauth) {
    const code = error instanceof OAuthProtocolError
      ? error.oauthCode
      : status === 401 ? "invalid_client"
        : status === 400 || status === 404 ? "invalid_request"
          : status === 409 ? "invalid_grant"
            : "server_error";
    return res.status(status).json({ error: code, error_description: message });
  }
  return res.status(status).json({ message });
}

function routeParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

mcpRoutes.post("/oauth/register", registrationLimiter, async (req, res) => {
  try {
    const client = await mcpOAuthService.registerClient(req.body);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Pragma", "no-cache");
    res.status(201).json(client);
  } catch (error) {
    errorResponse(res, error, true);
  }
});

mcpRoutes.get("/oauth/authorize", authorizationLimiter, async (req, res) => {
  try {
    const redirectUrl = await mcpOAuthService.beginAuthorization(req.query as Record<string, unknown>);
    res.redirect(302, redirectUrl);
  } catch (error) {
    errorResponse(res, error, true);
  }
});

mcpRoutes.get("/oauth/requests/:id", async (req, res) => {
  try {
    const summary = await mcpOAuthService.getAuthorizationRequest(routeParam(req.params.id));
    res.status(200).json(summary);
  } catch (error) {
    errorResponse(res, error);
  }
});

mcpRoutes.post("/oauth/requests/:id/approve", authMiddleware, async (req, res) => {
  try {
    if (!req.userId) throw new AppError("Não autenticado.", 401);
    const redirectUrl = await mcpOAuthService.approveAuthorization(routeParam(req.params.id), req.userId);
    res.status(200).json({ redirect_url: redirectUrl });
  } catch (error) {
    errorResponse(res, error);
  }
});

mcpRoutes.post("/oauth/requests/:id/deny", async (req, res) => {
  try {
    const redirectUrl = await mcpOAuthService.denyAuthorization(routeParam(req.params.id));
    res.status(200).json({ redirect_url: redirectUrl });
  } catch (error) {
    errorResponse(res, error);
  }
});

mcpRoutes.post("/oauth/token", tokenLimiter, async (req, res) => {
  try {
    const tokens = await mcpOAuthService.exchangeToken(asRecord(req.body), req.header("Authorization"));
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Pragma", "no-cache");
    res.status(200).json(tokens);
  } catch (error) {
    errorResponse(res, error, true);
  }
});

mcpRoutes.post("/oauth/revoke", tokenLimiter, async (req, res) => {
  try {
    await mcpOAuthService.revokeToken(asRecord(req.body), req.header("Authorization"));
    res.status(200).send();
  } catch (error) {
    errorResponse(res, error, true);
  }
});

mcpRoutes.post("/", mcpLimiter, async (req: Request, res: Response) => {
  try {
    const result = await mcpServerService.handleRequest(req, req.body);
    if (result.status === 202) {
      res.status(202).send();
      return;
    }
    if (result.status === 401) {
      const metadataUrl = env.MCP_SERVER_URL.replace(/\/+$/, "") + "/.well-known/oauth-protected-resource/api/mcp";
      res.setHeader("WWW-Authenticate", `Bearer resource_metadata="${metadataUrl}"`);
    }
    const protocolVersion = (result as { protocolVersion?: string }).protocolVersion ?? req.header("MCP-Protocol-Version") ?? undefined;
    if (protocolVersion) {
      res.setHeader("MCP-Protocol-Version", protocolVersion);
    }
    res.status(result.status).json(result.body);
  } catch {
    res.status(500).json({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32603, message: "Internal MCP server error." },
    });
  }
});

mcpRoutes.get("/", (_req, res) => {
  res.setHeader("Allow", "POST");
  res.status(405).json({ message: "MCP Streamable HTTP accepts POST requests." });
});
