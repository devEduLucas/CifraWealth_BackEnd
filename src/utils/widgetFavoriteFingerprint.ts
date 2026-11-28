import { createHash } from "node:crypto";

export interface WidgetFavoriteFingerprintInput {
  id_widget_favorite: number;
  id_categoria: number;
  titulo: string;
  descricao: string;
  valor: unknown;
  tipo: "receita" | "despesa";
}

export function widgetFavoriteFingerprint(favorite: WidgetFavoriteFingerprintInput): string {
  return createHash("sha256")
    .update(JSON.stringify([
      favorite.id_widget_favorite,
      favorite.id_categoria,
      favorite.titulo,
      favorite.descricao,
      Number(favorite.valor).toFixed(2),
      favorite.tipo,
    ]))
    .digest("hex");
}
