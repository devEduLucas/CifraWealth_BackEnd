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
});
export type WidgetFavoriteInput = z.infer<typeof widgetFavoriteSchema>;
export const updateWidgetFavoriteSchema = widgetFavoriteSchema.partial();
export type UpdateWidgetFavoriteInput = z.infer<typeof updateWidgetFavoriteSchema>;

export const widgetQuickTransactionSchema = z.object({
  id_widget_favorite: z.number().int().positive(),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/i, "Favorito inválido."),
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
  fingerprint: string;
}

export const widgetVoiceTransactionSchema = z.object({
  id_categoria: z.number().int().positive(),
  valor: moneySchema,
  tipo: z.enum(["receita", "despesa"]),
  descricao: z.string().trim().min(1, "Descrição é obrigatória.").max(200),
  data_transacao: dateOnlySchema,
}).strict();
export type WidgetVoiceTransactionInput = z.infer<typeof widgetVoiceTransactionSchema>;


export const widgetVoiceCategorySchema = z.object({
  nome: z.string().trim().min(1, "Nome é obrigatório.").max(50),
  tipo: z.enum(["receita", "despesa"]),
}).strict().superRefine((value, context) => {
  const normalizedName = value.nome.normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").trim().toLowerCase();
  if (normalizedName === "importacao bancaria") {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Esse nome é reservado para a importação de extratos.",
      path: ["nome"],
    });
  }
});
export type WidgetVoiceCategoryInput = z.infer<typeof widgetVoiceCategorySchema>;
