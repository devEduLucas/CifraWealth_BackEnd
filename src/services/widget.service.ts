import { widgetFavoriteFingerprint } from "../utils/widgetFavoriteFingerprint.js";
import { categoryRepository } from "../repositories/category.repository.js";
import { transactionService } from "./transaction.service.js";
import { widgetRepository } from "../repositories/widget.repository.js";
import { AppError } from "../utils/AppError.js";
import { categoryService } from "./category.service.js";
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
    fingerprint: widgetFavoriteFingerprint(favorite),
  };
}

async function ensureCategory(userId: number, categoryId: number, type: "receita" | "despesa") {
  const category = await categoryRepository.findByIdAndUser(categoryId, userId);
  if (!category) throw new AppError("Categoria não encontrada.", 404);
  const normalizedCategoryName = category.nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
  if (normalizedCategoryName === "importacao bancaria") {
    throw new AppError("A categoria Importação bancária é exclusiva da importação de extratos.", 400);
  }
  if (category.tipo !== type) throw new AppError("A categoria deve corresponder ao tipo da movimentação.", 400);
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

  async listVoiceCategories(userId: number, type?: "receita" | "despesa") {
    const categories = await categoryRepository.findAllByUser(userId);
    return categories
      .filter((category) => !type || category.tipo === type)
      .filter((category) => {
        const normalizedName = category.nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
        return normalizedName !== "importacao bancaria";
      })
      .map((category) => ({
        id_categoria: category.id_categoria,
        nome: category.nome,
        tipo: category.tipo as "receita" | "despesa",
      }));
  },

  async createVoiceCategory(
    userId: number,
    input: import("../types/widget.types.js").WidgetVoiceCategoryInput
  ) {
    const normalizedName = input.nome.normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").trim().toLowerCase();
    if (normalizedName === "importacao bancaria") {
      throw new AppError("Esse nome é reservado para a importação de extratos.", 400);
    }
    const category = await categoryService.create(userId, input);
    return {
      id_categoria: category.id_categoria,
      nome: category.nome,
      tipo: category.tipo,
    };
  },

  async createVoiceTransaction(
    userId: number,
    input: import("../types/widget.types.js").WidgetVoiceTransactionInput,
    idempotencyKey: string
  ) {
    await ensureCategory(userId, input.id_categoria, input.tipo);
    return transactionService.create(userId, input, idempotencyKey);
  },

  async createQuickTransaction(
    userId: number,
    input: { id_widget_favorite: number; fingerprint: string; data_transacao: string },
    idempotencyKey: string
  ) {
    const favorite = await widgetRepository.findFavoriteById(userId, input.id_widget_favorite);
    if (!favorite) throw new AppError("Este favorito não existe mais. Atualize o widget no aplicativo.", 404);

    const currentFingerprint = widgetFavoriteFingerprint(favorite);

    if (currentFingerprint !== input.fingerprint) {
      throw new AppError("Este favorito foi alterado desde o último sincronismo. Abra o aplicativo e atualize o widget.", 409);
    }

    return transactionService.create(userId, {
      id_categoria: favorite.id_categoria,
      valor: Number(favorite.valor),
      tipo: favorite.tipo,
      descricao: favorite.descricao,
      data_transacao: input.data_transacao,
      status: "confirmada",
    }, idempotencyKey);
  },

  async deleteFavorite(userId: number, id: number): Promise<void> {
    const current = await widgetRepository.findFavoriteById(userId, id);
    if (!current) throw new AppError("Favorito não encontrado.", 404);
    await widgetRepository.deleteFavorite(userId, id);
  },
};
