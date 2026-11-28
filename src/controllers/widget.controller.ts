import type { NextFunction, Request, Response } from "express";
import { widgetService } from "../services/widget.service.js";
import { parseIdParam } from "../utils/parseIdParam.js";
import { AppError } from "../utils/AppError.js";
import type { WidgetQuickTransactionInput, WidgetVoiceCategoryInput, WidgetVoiceTransactionInput } from "../types/widget.types.js";

function getUserId(req: Request): number {
  if (!req.userId) throw new AppError("Não autenticado.", 401);
  return req.userId;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const widgetController = {
  async createSession(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const session = await widgetService.createSession(getUserId(req), req.body);
      res.status(201).json(session);
    } catch (error) {
      next(error);
    }
  },

  async revokeSession(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const deviceId = req.params.deviceId;
      if (typeof deviceId !== "string" || !UUID_PATTERN.test(deviceId)) {
        throw new AppError("Identificador do dispositivo inválido.", 400);
      }
      await widgetService.revokeSession(getUserId(req), deviceId);
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  },

  async listFavorites(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      res.status(200).json(await widgetService.listFavorites(getUserId(req)));
    } catch (error) {
      next(error);
    }
  },

  async createFavorite(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const favorite = await widgetService.createFavorite(getUserId(req), req.body);
      res.status(201).json(favorite);
    } catch (error) {
      next(error);
    }
  },

  async updateFavorite(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const favorite = await widgetService.updateFavorite(getUserId(req), parseIdParam(req), req.body);
      res.status(200).json(favorite);
    } catch (error) {
      next(error);
    }
  },

  async deleteFavorite(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await widgetService.deleteFavorite(getUserId(req), parseIdParam(req));
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  },

  async listVoiceCategories(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const requestedType = req.query.tipo;
      let type: "receita" | "despesa" | undefined;
      if (requestedType !== undefined) {
        if (requestedType !== "receita" && requestedType !== "despesa") {
          throw new AppError("Tipo de categoria inválido.", 400);
        }
        type = requestedType;
      }
      res.setHeader("Cache-Control", "no-store");
      res.status(200).json(await widgetService.listVoiceCategories(getUserId(req), type));
    } catch (error) {
      next(error);
    }
  },

  async createVoiceCategory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const input = req.body as WidgetVoiceCategoryInput;
      const category = await widgetService.createVoiceCategory(getUserId(req), input);
      res.setHeader("Cache-Control", "no-store");
      res.status(201).json(category);
    } catch (error) {
      next(error);
    }
  },

  async createVoiceTransaction(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const idempotencyKey = req.header("Idempotency-Key");
      if (!idempotencyKey || !UUID_PATTERN.test(idempotencyKey)) {
        throw new AppError("Chave de idempotência inválida ou ausente.", 400);
      }
      const input = req.body as WidgetVoiceTransactionInput;
      const transaction = await widgetService.createVoiceTransaction(getUserId(req), input, idempotencyKey);
      res.status(201).json({
        id_transacao: transaction.id_transacao,
        descricao: transaction.descricao,
        valor: transaction.valor,
        tipo: transaction.tipo,
        data_transacao: transaction.data_transacao,
        status: transaction.status,
      });
    } catch (error) {
      next(error);
    }
  },

  async createQuickTransaction(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = getUserId(req);
      const idempotencyKey = req.header("Idempotency-Key");
      if (!idempotencyKey || !UUID_PATTERN.test(idempotencyKey)) {
        throw new AppError("Chave de idempotência inválida ou ausente.", 400);
      }
      const input = req.body as WidgetQuickTransactionInput;
      const transaction = await widgetService.createQuickTransaction(userId, input, idempotencyKey);
      res.status(201).json(transaction);
    } catch (error) {
      next(error);
    }
  },
};
