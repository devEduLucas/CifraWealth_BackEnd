import { createHash, randomBytes } from "node:crypto";
import { prisma } from "../lib/prisma.js";
import type { Prisma } from "../generated/prisma/client.js";
import type { WidgetFavoriteInput, UpdateWidgetFavoriteInput } from "../types/widget.types.js";
import { isWidgetSessionExpired } from "../utils/widgetSession.js";

export const widgetRepository = {
  async createSession(userId: number, deviceId: string): Promise<{ token: string; expiresAt: null }> {
    const token = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(token).digest("hex");

    await prisma.widget_sessions.upsert({
      where: { id_usuario_device_id: { id_usuario: userId, device_id: deviceId } },
      create: {
        id_usuario: userId,
        device_id: deviceId,
        token_hash: tokenHash,
        expires_at: null,
        revoked_at: null,
      },
      update: {
        token_hash: tokenHash,
        expires_at: null,
        revoked_at: null,
        last_used_at: null,
      },
    });

    return { token, expiresAt: null };
  },

  revokeSession(userId: number, deviceId: string) {
    return prisma.widget_sessions.updateMany({
      where: { id_usuario: userId, device_id: deviceId, revoked_at: null },
      data: { revoked_at: new Date() },
    });
  },

  revokeAllSessions(userId: number) {
    return prisma.widget_sessions.updateMany({
      where: { id_usuario: userId, revoked_at: null },
      data: { revoked_at: new Date() },
    });
  },

  async findActiveSessionByToken(token: string) {
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const session = await prisma.widget_sessions.findFirst({
      where: {
        token_hash: tokenHash,
        revoked_at: null,
      },
      select: { id_widget_session: true, id_usuario: true, expires_at: true },
    });

    if (!session || isWidgetSessionExpired(session.expires_at)) return null;
    return {
      id_widget_session: session.id_widget_session,
      id_usuario: session.id_usuario,
    };
  },

  markSessionUsed(id: number) {
    return prisma.widget_sessions.update({
      where: { id_widget_session: id },
      data: { last_used_at: new Date() },
    });
  },

  async listFavorites(userId: number) {
    return prisma.widget_favorites.findMany({
      where: { id_usuario: userId },
      include: { categorias: { select: { nome: true, tipo: true } } },
      orderBy: { posicao: "asc" },
    });
  },

  findFavoriteById(userId: number, id: number) {
    return prisma.widget_favorites.findFirst({
      where: { id_widget_favorite: id, id_usuario: userId },
      include: { categorias: { select: { nome: true, tipo: true } } },
    });
  },

  countFavorites(userId: number) {
    return prisma.widget_favorites.count({ where: { id_usuario: userId } });
  },

  async nextFavoritePosition(userId: number): Promise<number> {
    const favorites = await prisma.widget_favorites.findMany({
      where: { id_usuario: userId },
      select: { posicao: true },
    });
    const used = new Set(favorites.map((favorite) => favorite.posicao));
    for (let position = 0; position < 4; position += 1) {
      if (!used.has(position)) return position;
    }
    return -1;
  },

  createFavorite(userId: number, input: WidgetFavoriteInput, position: number) {
    return prisma.widget_favorites.create({
      data: {
        id_usuario: userId,
        id_categoria: input.id_categoria,
        titulo: input.titulo,
        descricao: input.descricao,
        valor: input.valor,
        tipo: input.tipo,
        posicao: position,
      },
      include: { categorias: { select: { nome: true, tipo: true } } },
    });
  },

  updateFavorite(userId: number, id: number, data: UpdateWidgetFavoriteInput) {
    const updateData: Prisma.widget_favoritesUpdateInput = {
      ...(data.id_categoria !== undefined && { categorias: { connect: { id_categoria: data.id_categoria } } }),
      ...(data.titulo !== undefined && { titulo: data.titulo }),
      ...(data.descricao !== undefined && { descricao: data.descricao }),
      ...(data.valor !== undefined && { valor: data.valor }),
      ...(data.tipo !== undefined && { tipo: data.tipo }),

    };
    return prisma.widget_favorites.update({
      where: { id_widget_favorite: id, id_usuario: userId },
      data: updateData,
      include: { categorias: { select: { nome: true, tipo: true } } },
    });
  },

  deleteFavorite(userId: number, id: number) {
    return prisma.widget_favorites.delete({
      where: { id_widget_favorite: id, id_usuario: userId },
    });
  },
};
