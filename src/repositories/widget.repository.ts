import { createHash, randomBytes } from "node:crypto";
import { prisma } from "../lib/prisma.js";
import type { Prisma } from "../generated/prisma/client.js";
import type { WidgetFavoriteInput, UpdateWidgetFavoriteInput } from "../types/widget.types.js";

export const widgetRepository = {
  async createSession(userId: number, deviceId: string, ttlDays = 30): Promise<{ token: string; expiresAt: Date }> {
    const token = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);

    await prisma.widget_sessions.upsert({
      where: { id_usuario_device_id: { id_usuario: userId, device_id: deviceId } },
      create: {
        id_usuario: userId,
        device_id: deviceId,
        token_hash: tokenHash,
        expires_at: expiresAt,
        revoked_at: null,
      },
      update: {
        token_hash: tokenHash,
        expires_at: expiresAt,
        revoked_at: null,
        last_used_at: null,
      },
    });

    return { token, expiresAt };
  },

  revokeSession(userId: number, deviceId: string) {
    return prisma.widget_sessions.updateMany({
      where: { id_usuario: userId, device_id: deviceId, revoked_at: null },
      data: { revoked_at: new Date() },
    });
  },

  findActiveSessionByToken(token: string) {
    const tokenHash = createHash("sha256").update(token).digest("hex");
    return prisma.widget_sessions.findFirst({
      where: {
        token_hash: tokenHash,
        revoked_at: null,
        expires_at: { gt: new Date() },
      },
      select: { id_widget_session: true, id_usuario: true },
    });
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
        posicao: input.posicao ?? position,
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
      ...(data.posicao !== undefined && { posicao: data.posicao }),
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
