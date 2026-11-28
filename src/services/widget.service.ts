import { categoryRepository } from "../repositories/category.repository.js";
import { widgetRepository } from "../repositories/widget.repository.js";
import { AppError } from "../utils/AppError.js";
import type {
  UpdateWidgetFavoriteInput,
  WidgetDeviceInput,
  WidgetFavoriteInput,
  WidgetFavoriteResponse,
} from "../types/widget.types.js";

function toFavoriteResponse(favorite: Awaited<ReturnType<typeof widgetRepository.listFavorites>>[number]): WidgetFavoriteResponse {
  return {
    id_widget_favorite: favorite.id_widget_favorite,
    titulo: favorite.titulo,
    descricao: favorite.descricao,
    valor: Number(favorite.valor),
    tipo: favorite.tipo,
    id_categoria: favorite.id_categoria,
    categoria_nome: favorite.categorias.nome,
    posicao: favorite.posicao,
  };
}

async function ensureCategory(userId: number, categoryId: number, type: "receita" | "despesa") {
  const category = await categoryRepository.findByIdAndUser(categoryId, userId);
  if (!category) throw new AppError("Categoria não encontrada.", 404);
  if (category.tipo !== type) throw new AppError("A categoria precisa ser do mesmo tipo do favorito.", 400);
}

export const widgetService = {
  createSession(userId: number, input: WidgetDeviceInput) {
    return widgetRepository.createSession(userId, input.deviceId, 30);
  },

  revokeSession(userId: number, deviceId: string) {
    return widgetRepository.revokeSession(userId, deviceId);
  },

  async listFavorites(userId: number): Promise<WidgetFavoriteResponse[]> {
    return (await widgetRepository.listFavorites(userId)).map(toFavoriteResponse);
  },

  async createFavorite(userId: number, input: WidgetFavoriteInput): Promise<WidgetFavoriteResponse> {
    await ensureCategory(userId, input.id_categoria, input.tipo);
    const count = await widgetRepository.countFavorites(userId);
    if (count >= 4) throw new AppError("O widget permite até quatro favoritos.", 409);
    const position = await widgetRepository.nextFavoritePosition(userId);
    if (position < 0) throw new AppError("Não há espaço disponível no widget.", 409);
    try {
      return toFavoriteResponse(await widgetRepository.createFavorite(userId, input, position));
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
        throw new AppError("Os favoritos foram alterados em outra solicitação. Atualize a lista e tente novamente.", 409);
      }
      throw error;
    }
  },

  async updateFavorite(userId: number, id: number, input: UpdateWidgetFavoriteInput): Promise<WidgetFavoriteResponse> {
    const current = await widgetRepository.findFavoriteById(userId, id);
    if (!current) throw new AppError("Favorito não encontrado.", 404);
    const nextType = input.tipo ?? current.tipo;
    const nextCategory = input.id_categoria ?? current.id_categoria;
    await ensureCategory(userId, nextCategory, nextType);
    try {
      return toFavoriteResponse(await widgetRepository.updateFavorite(userId, id, input));
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
        throw new AppError("Não foi possível atualizar a posição deste favorito.", 409);
      }
      throw error;
    }
  },

  async deleteFavorite(userId: number, id: number): Promise<void> {
    const current = await widgetRepository.findFavoriteById(userId, id);
    if (!current) throw new AppError("Favorito não encontrado.", 404);
    await widgetRepository.deleteFavorite(userId, id);
  },
};
