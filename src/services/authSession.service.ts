import { createHash, randomBytes, randomUUID } from "node:crypto";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../utils/AppError.js";
import { matchesSessionVersion, sessionVersion, signToken } from "../utils/jwt.js";
import { toUserResponse } from "./user.service.js";
import type { usuarios } from "../generated/prisma/client.js";
import type { AuthResponse } from "../types/user.types.js";

export const MOBILE_ACCESS_TOKEN_TTL = "15m";

const REFRESH_IDLE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const REFRESH_ABSOLUTE_TTL_MS = 180 * 24 * 60 * 60 * 1000;
const REVOKED_SESSION_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

type SessionUser = Pick<usuarios,
  "id_usuario" | "email" | "senha" | "google_id" | "email_verificado"
>;

function hashRefreshToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function createRefreshToken(): string {
  // 384 bits of entropy; only the SHA-256 digest is persisted in the database.
  return randomBytes(48).toString("base64url");
}

function sessionAccessToken(user: SessionUser, sessionId: string): string {
  return signToken({
    userId: user.id_usuario,
    credentialVersion: sessionVersion(user),
    sessionId,
  }, MOBILE_ACCESS_TOKEN_TTL);
}

function invalidSession(): AppError {
  return new AppError("Sua sessão do aplicativo expirou. Entre novamente.", 401);
}

export async function createMobileAuthSession(user: SessionUser): Promise<Pick<AuthResponse, "token" | "refreshToken" | "sessionId">> {
  const now = new Date();
  const sessionId = randomUUID();
  const refreshToken = createRefreshToken();
  const credentialVersion = sessionVersion(user);

  // Remove apenas sessões já expiradas ou revogadas há mais de 30 dias.
  // Mantém histórico recente para auditoria operacional e evita crescimento indefinido.
  await prisma.auth_sessions.deleteMany({
    where: {
      OR: [
        { expires_at: { lte: now } },
        { absolute_expires_at: { lte: now } },
        { revoked_at: { lt: new Date(now.getTime() - REVOKED_SESSION_RETENTION_MS) } },
      ],
    },
  });

  await prisma.auth_sessions.create({
    data: {
      id_auth_session: sessionId,
      id_usuario: user.id_usuario,
      refresh_token_hash: hashRefreshToken(refreshToken),
      credential_version: credentialVersion,
      expires_at: new Date(now.getTime() + REFRESH_IDLE_TTL_MS),
      absolute_expires_at: new Date(now.getTime() + REFRESH_ABSOLUTE_TTL_MS),
      last_used_at: now,
    },
  });

  return {
    token: sessionAccessToken(user, sessionId),
    refreshToken,
    sessionId,
  };
}

export async function refreshMobileAuthSession(refreshToken: string): Promise<AuthResponse> {
  const tokenHash = hashRefreshToken(refreshToken);
  const now = new Date();
  const session = await prisma.auth_sessions.findUnique({
    where: { refresh_token_hash: tokenHash },
    include: { usuarios: true },
  });

  if (!session) throw invalidSession();

  const user = session.usuarios;
  const isExpired = session.expires_at <= now || session.absolute_expires_at <= now;
  const isRevoked = session.revoked_at !== null;
  const isUserInactive = user.email_verificado !== true;
  const credentialsChanged = !matchesSessionVersion(session.credential_version, user);

  if (isExpired || isRevoked || isUserInactive || credentialsChanged) {
    if (!isRevoked) {
      await prisma.auth_sessions.updateMany({
        where: { id_auth_session: session.id_auth_session, revoked_at: null },
        data: { revoked_at: now },
      });
    }
    throw invalidSession();
  }

  const nextRefreshToken = createRefreshToken();
  const nextExpiry = new Date(Math.min(
    now.getTime() + REFRESH_IDLE_TTL_MS,
    session.absolute_expires_at.getTime(),
  ));

  // Atomic compare-and-swap: only one concurrent refresh can rotate a token.
  const rotated = await prisma.auth_sessions.updateMany({
    where: {
      id_auth_session: session.id_auth_session,
      refresh_token_hash: tokenHash,
      revoked_at: null,
      expires_at: { gt: now },
      absolute_expires_at: { gt: now },
    },
    data: {
      refresh_token_hash: hashRefreshToken(nextRefreshToken),
      expires_at: nextExpiry,
      last_used_at: now,
    },
  });

  if (rotated.count !== 1) throw invalidSession();

  return {
    user: toUserResponse(user),
    token: sessionAccessToken(user, session.id_auth_session),
    refreshToken: nextRefreshToken,
    sessionId: session.id_auth_session,
  };
}

export async function revokeMobileAuthSession(refreshToken: string): Promise<void> {
  const tokenHash = hashRefreshToken(refreshToken);
  await prisma.auth_sessions.updateMany({
    where: {
      refresh_token_hash: tokenHash,
      revoked_at: null,
    },
    data: { revoked_at: new Date() },
  });
}
