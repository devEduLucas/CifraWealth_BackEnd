import { z } from "zod";
import { dateOnlySchema, moneySchema } from "../utils/validationSchemas.js";

export const widgetDeviceSchema = z.object({
  deviceId: z.string().uuid("Identificador do dispositivo inválido."),
});
export type WidgetDeviceInput = z.infer<typeof widgetDeviceSchema>;

export const widgetFavoriteSchema = z.object({
  titulo: z.string().trim().min(1).max(30),
  descricao: z.string().trim().min(1).max(120),
  valor: moneySchema,
  tipo: z.enum(["receita", "despesa"]),
  id_categoria: z.number().int().positive(),
  posicao: z.number().int().min(0).max(3).optional(),
});
export type WidgetFavoriteInput = z.infer<typeof widgetFavoriteSchema>;
export const updateWidgetFavoriteSchema = widgetFavoriteSchema.partial();
export type UpdateWidgetFavoriteInput = z.infer<typeof updateWidgetFavoriteSchema>;

export const widgetQuickTransactionSchema = z.object({
  id_categoria: z.number().int().positive(),
  valor: moneySchema,
  tipo: z.enum(["receita", "despesa"]),
  descricao: z.string().trim().min(1).max(200),
  data_transacao: dateOnlySchema,
});
export type WidgetQuickTransactionInput = z.infer<typeof widgetQuickTransactionSchema>;

export interface WidgetFavoriteResponse {
  id_widget_favorite: number;
  titulo: string;
  descricao: string;
  valor: number;
  tipo: "receita" | "despesa";
  id_categoria: number;
  categoria_nome: string;
  posicao: number;
}
