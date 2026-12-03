import { prisma } from "../lib/prisma.js";
import type { usuarios } from "../generated/prisma/client.js";
import { DEFAULT_CATEGORIES } from "../utils/defaultCategories.js";
import { AppError } from "../utils/AppError.js";

export interface CreateUserData {
  nome: string;
  sobrenome: string | null;
  email: string;
  senha: string;
}

export interface CreateGoogleUserData {
  nome: string;
  sobrenome: string | null;
  email: string;
  google_id: string;
  foto_perfil: string | null;
}

export const userRepository = {
  updateProfile(userId: number, data: { nome: string; sobrenome: string | null; foto_perfil?: string | null; capa_perfil?: string | null }): Promise<usuarios> {
    return prisma.usuarios.update({ where: { id_usuario: userId }, data });
  },

  deleteIfCurrent(current: usuarios) {
    return prisma.$transaction(async (tx) => {
      const locked = await tx.usuarios.updateMany({
        where: { id_usuario: current.id_usuario, senha: current.senha, email: current.email, google_id: current.google_id },
        data: { updated_at: new Date() },
      });
      if (locked.count !== 1) throw new AppError('Sua conta mudou durante a confirmação. Tente novamente.', 409);
      // Remove children in dependency order and commit only when the account can also be removed.
      await tx.transacoes.deleteMany({ where: { id_usuario: current.id_usuario } });
      await tx.metas_financeiras.deleteMany({ where: { id_usuario: current.id_usuario } });
      await tx.categorias.deleteMany({ where: { id_usuario: current.id_usuario } });
      await tx.usuarios.delete({ where: { id_usuario: current.id_usuario } });
    });
  },

  findByEmail(email: string): Promise<usuarios | null> {
    return prisma.usuarios.findUnique({ where: { email } });
  },

  // Login não precisa carregar foto/capa (MEDIUMTEXT) para validar credenciais
  // nem devolver o usuário ao mobile.
  findForLogin(email: string) {
    return prisma.usuarios.findUnique({
      where: { email },
      select: {
        id_usuario: true,
        nome: true,
        sobrenome: true,
        email: true,
        senha: true,
        google_id: true,
        email_verificado: true,
      },
    });
  },

  // O middleware JWT precisa somente dos campos usados na versão da sessão.
  // Evita transferir foto_perfil/capa_perfil em cada requisição autenticada.
  findForSessionValidation(userId: number, sessionId?: string) {
    const now = new Date();
    return prisma.usuarios.findUnique({
      where: {
        id_usuario: userId,
        ...(sessionId ? {
          auth_sessions: {
            some: {
              id_auth_session: sessionId,
              revoked_at: null,
              expires_at: { gt: now },
              absolute_expires_at: { gt: now },
            },
          },
        } : {}),
      },
      select: {
        id_usuario: true,
        email: true,
        senha: true,
        google_id: true,
        email_verificado: true,
      },
    });
  },

  findById(userId: number): Promise<usuarios | null> {
    return prisma.usuarios.findUnique({ where: { id_usuario: userId } });
  },

  findByGoogleId(googleId: string): Promise<usuarios | null> {
    return prisma.usuarios.findUnique({ where: { google_id: googleId } });
  },

  create(data: CreateUserData): Promise<usuarios> {
    return prisma.usuarios.create({
      data: { ...data, email_verificado: false, categorias: { create: DEFAULT_CATEGORIES } },
    });
  },

  createWithGoogle(data: CreateGoogleUserData): Promise<usuarios> {
    return prisma.usuarios.create({
      data: { ...data, email_verificado: true, categorias: { create: DEFAULT_CATEGORIES } },
    });
  },

  linkGoogleId(userId: number, googleId: string, resetPassword = false): Promise<usuarios> {
    return prisma.$transaction(async (tx) => {
      const user = await tx.usuarios.update({
        where: { id_usuario: userId },
        data: {
          google_id: googleId,
          email_verificado: true,
          ...(resetPassword ? { senha: null } : {}),
        },
      });
      await tx.mcp_oauth_sessions.updateMany({
        where: { id_usuario: userId, revoked_at: null },
        data: { revoked_at: new Date() },
      });
      await tx.widget_sessions.updateMany({
        where: { id_usuario: userId, revoked_at: null },
        data: { revoked_at: new Date() },
      });
      return user;
    });
  },

  // Importa a foto do Google apenas quando o perfil ainda não tem uma imagem.
  // Uma foto escolhida manualmente nunca é substituída por logins posteriores.
  async setGoogleAvatarIfMissing(userId: number, picture: string): Promise<usuarios> {
    await prisma.usuarios.updateMany({
      where: { id_usuario: userId, foto_perfil: null },
      data: { foto_perfil: picture },
    });
    return prisma.usuarios.findUniqueOrThrow({ where: { id_usuario: userId } });
  },

  updateLastLogin(userId: number): Promise<usuarios> {
    return prisma.usuarios.update({
      where: { id_usuario: userId },
      data: { ultimo_login: new Date() },
    });
  },

  markEmailVerified(userId: number, passwordHash: string) {
    return prisma.usuarios.updateMany({
      where: { id_usuario: userId, senha: passwordHash, email_verificado: false, google_id: null },
      data: { email_verificado: true },
    });
  },

  replacePendingRegistration(current: usuarios, data: CreateUserData): Promise<usuarios> {
    return prisma.$transaction(async (tx) => {
      const changed = await tx.usuarios.updateMany({
        where: { id_usuario: current.id_usuario, senha: current.senha, updated_at: current.updated_at, email_verificado: false, google_id: null },
        data,
      });
      if (changed.count !== 1) throw new AppError("O cadastro foi atualizado. Tente entrar ou solicite outro link de confirmação.", 409);
      return tx.usuarios.findUniqueOrThrow({ where: { id_usuario: current.id_usuario } });
    });
  },

  deletePendingRegistration(userId: number, passwordHash: string) {
    return prisma.usuarios.deleteMany({ where: { id_usuario: userId, senha: passwordHash, email_verificado: false, google_id: null } });
  },

  touchUpdatedAt(userId: number, passwordHash: string) {
    return prisma.usuarios.updateMany({
      where: { id_usuario: userId, senha: passwordHash, email_verificado: false, google_id: null },
      data: { updated_at: new Date() },
    });
  },

  updatePasswordIfCurrent(current: usuarios, passwordHash: string) {
    return prisma.$transaction(async (tx) => {
      const updated = await tx.usuarios.updateMany({
        where: { id_usuario: current.id_usuario, senha: current.senha, email: current.email, google_id: current.google_id },
        data: { senha: passwordHash, email_verificado: true },
      });
      if (updated.count === 1) {
        await tx.mcp_oauth_sessions.updateMany({
          where: { id_usuario: current.id_usuario, revoked_at: null },
          data: { revoked_at: new Date() },
        });
        await tx.widget_sessions.updateMany({
          where: { id_usuario: current.id_usuario, revoked_at: null },
          data: { revoked_at: new Date() },
        });
      }
      return updated;
    });
  },
};
