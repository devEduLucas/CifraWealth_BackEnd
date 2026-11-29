import { OAuth2Client } from "google-auth-library";
import { performance } from "node:perf_hooks";
import { userRepository } from "../repositories/user.repository.js";
import { toUserResponse } from "./user.service.js";
import { AppError } from "../utils/AppError.js";
import { comparePassword, hashPassword } from "../utils/hashPassword.js";
import { sessionVersion, signToken } from "../utils/jwt.js";
import { createMobileAuthSession, refreshMobileAuthSession, revokeMobileAuthSession } from "./authSession.service.js";
import { env } from "../config/env.js";
import { googleAudiences } from "../utils/googleAudiences.js";
import { createPasswordResetToken, matchesPasswordResetToken, readPasswordResetToken } from "../utils/PasswordResetToken.js";
import { isEmailDeliveryConfigured, sendPasswordResetEmail } from "./email.service.js";
import type { AuthResponse, ForgotPasswordInput, GoogleLoginInput, LoginUserInput, ResetPasswordInput } from "../types/user.types.js";

const googleClient = new OAuth2Client({
  transporterOptions: { timeout: env.GOOGLE_VERIFY_TIMEOUT_MS },
});

function splitFullName(fullName: string): { nome: string; sobrenome: string | null } {
  const [nome, ...rest] = fullName.trim().split(/\s+/);
  const sobrenome = rest.length > 0 ? rest.join(" ") : null;
  return { nome: nome ?? fullName.trim(), sobrenome };
}

function logSlowLogin(startedAt: number, lookupMs: number, passwordCheckMs: number): void {
  const totalMs = performance.now() - startedAt;
  if (totalMs < env.SLOW_REQUEST_MS) return;

  console.warn("[AUTH_PERF] Login acima do limite esperado.", {
    lookupMs: Math.round(lookupMs),
    passwordCheckMs: Math.round(passwordCheckMs),
    totalMs: Math.round(totalMs),
  });
}

export const authService = {
  async login(input: LoginUserInput): Promise<AuthResponse> {
    const startedAt = performance.now();
    const lookupStartedAt = performance.now();
    const user = await userRepository.findForLogin(input.email);
    const lookupMs = performance.now() - lookupStartedAt;

    if (!user || !user.senha) {
      logSlowLogin(startedAt, lookupMs, 0);
      throw new AppError("E-mail ou senha inválidos.", 401);
    }

    const passwordStartedAt = performance.now();
    const passwordMatches = await comparePassword(input.password, user.senha);
    const passwordCheckMs = performance.now() - passwordStartedAt;

    if (!passwordMatches) {
      logSlowLogin(startedAt, lookupMs, passwordCheckMs);
      throw new AppError("E-mail ou senha inválidos.", 401);
    }

    if (user.email_verificado !== true) {
      logSlowLogin(startedAt, lookupMs, passwordCheckMs);
      throw new AppError("Confirme seu e-mail pelo link enviado à sua caixa de entrada antes de entrar.", 403);
    }

    const authTokens = input.client === "mobile"
      ? await createMobileAuthSession(user)
      : { token: signToken({ userId: user.id_usuario, credentialVersion: sessionVersion(user) }) };
    logSlowLogin(startedAt, lookupMs, passwordCheckMs);

    // ultimo_login é informativo; não deve manter o usuário esperando por uma
    // escrita adicional depois que a autenticação já foi validada.
    void userRepository.updateLastLogin(user.id_usuario).catch((error: unknown) => {
      console.error("[AUTH] Não foi possível atualizar ultimo_login.", {
        reason: error instanceof Error ? error.name : "UNKNOWN",
      });
    });

    return { user: toUserResponse(user), ...authTokens };
  },

  async google(input: GoogleLoginInput): Promise<AuthResponse> {
    const startedAt = performance.now();
    const stages: Record<string, number> = {};
    let outcome = "error";
    const measure = async <T>(stage: string, operation: () => Promise<T>): Promise<T> => {
      const stageStartedAt = performance.now();
      try {
        return await operation();
      } finally {
        stages[stage] = performance.now() - stageStartedAt;
      }
    };

    try {
      if (googleAudiences.length === 0) {
        throw new AppError("Login com Google não está configurado.", 503);
      }

      let ticket;
      try {
        ticket = await measure("googleVerification", () => googleClient.verifyIdToken({
          idToken: input.idToken,
          audience: googleAudiences,
        }));
      } catch {
        throw new AppError("Token do Google inválido ou expirado.", 401);
      }

      const payload = ticket.getPayload();

      if (!payload?.email || payload.email_verified !== true) {
        throw new AppError("O Google precisa confirmar que este e-mail é seu para continuar.", 401);
      }

      const googleId = payload.sub;
      let user = await measure("googleIdLookup", () => userRepository.findByGoogleId(googleId));

      if (!user) {
        const existingByEmail = await measure("emailLookup", () => userRepository.findByEmail(payload.email!));

        if (existingByEmail) {
          // If the account was not yet verified, wipe any pre-existing unverified password to prevent account takeover
          const isUnverified = existingByEmail.email_verificado !== true;
          user = await measure("linkAccount", () => userRepository.linkGoogleId(existingByEmail.id_usuario, googleId, isUnverified));
        } else {
          const { nome, sobrenome } = splitFullName(payload.name ?? payload.email);
          user = await measure("createAccount", () => userRepository.createWithGoogle({
            nome,
            sobrenome,
            email: payload.email!,
            google_id: googleId,
            foto_perfil: payload.picture ?? null,
          }));
        }
      }

      if (!user) {
        throw new AppError("Não foi possível concluir a autenticação Google.", 401);
      }

      // Completa contas Google antigas vinculadas por e-mail que ainda não têm foto.
      // O método do repositório só grava a imagem se o usuário ainda não escolheu outra.
      const authenticatedUserId = user.id_usuario;
      if (user.foto_perfil == null && payload.picture) {
        user = await measure("googleAvatar", () =>
          userRepository.setGoogleAvatarIfMissing(authenticatedUserId, payload.picture!)
        );
      }

      // ultimo_login é informativo e não deve atrasar a resposta de autenticação.
      void userRepository.updateLastLogin(user.id_usuario).catch((error: unknown) => {
        console.error("[AUTH] Falha ao atualizar ultimo_login após login Google.", {
          reason: error instanceof Error ? error.name : "UNKNOWN",
        });
      });

      const tokenStartedAt = performance.now();
      const authTokens = input.client === "mobile"
        ? await createMobileAuthSession(user)
        : { token: signToken({ userId: user.id_usuario, credentialVersion: sessionVersion(user) }) };
      stages.tokenSigning = performance.now() - tokenStartedAt;

      outcome = "success";
      return { user: toUserResponse(user), ...authTokens };
    } finally {
      const totalMs = performance.now() - startedAt;
      if (totalMs >= env.SLOW_REQUEST_MS) {
        console.warn("[AUTH_PERF] Login Google lento.", {
          outcome,
          stagesMs: Object.fromEntries(Object.entries(stages).map(([stage, duration]) => [stage, Math.round(duration)])),
          totalMs: Math.round(totalMs),
        });
      }
    }
  },

  async refresh(refreshToken: string): Promise<AuthResponse> {
    return refreshMobileAuthSession(refreshToken);
  },

  async logout(refreshToken: string): Promise<{ message: string }> {
    await revokeMobileAuthSession(refreshToken);
    return { message: "Sessão encerrada com sucesso." };
  },

  async forgotPassword(input: ForgotPasswordInput): Promise<{ message: string }> {
    if (!isEmailDeliveryConfigured()) {
      throw new AppError("A recuperação de senha está temporariamente indisponível: falta configurar o envio de e-mails no servidor.", 503);
    }
    const genericResponse = {
      message: "Se o e-mail informado estiver cadastrado em nossa plataforma, você receberá as instruções de recuperação em instantes.",
    };

    const user = await userRepository.findByEmail(input.email);

    // Se o usuário não existe ou usa apenas login Google sem senha, retorna mensagem genérica (anti-enumeração)
    if (!user || (!user.senha && user.google_id)) {
      return genericResponse;
    }

    const token = createPasswordResetToken(user);
    await sendPasswordResetEmail(user.email, token);

    return genericResponse;
  },

  async resetPassword(input: ResetPasswordInput): Promise<{ message: string }> {
    const { userId, version } = readPasswordResetToken(input.token);

    const user = await userRepository.findById(userId);
    if (!user) {
      throw new AppError("Usuário não encontrado.", 404);
    }

    const isValidToken = matchesPasswordResetToken(version, user);
    if (!isValidToken) {
      throw new AppError("O link de redefinição é inválido ou já foi utilizado. Solicite um novo link se necessário.", 400);
    }

    const newPasswordHash = await hashPassword(input.password);
    const result = await userRepository.updatePasswordIfCurrent(user, newPasswordHash);
    if (result.count !== 1) {
      throw new AppError("O link de redefinição é inválido ou já foi utilizado. Solicite um novo link se necessário.", 400);
    }

    return { message: "Senha redefinida com sucesso! Você já pode entrar com sua nova senha." };
  },
};
