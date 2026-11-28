import type { NextFunction, Request, Response } from "express";
import { widgetRepository } from "../repositories/widget.repository.js";
import { AppError } from "../utils/AppError.js";

export async function widgetAuthMiddleware(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const header = req.header("Authorization");
  if (!header?.startsWith("Bearer ")) {
    next(new AppError("Credencial do widget não informada.", 401));
    return;
  }

  const token = header.slice("Bearer ".length).trim();
  if (token.length < 32 || token.length > 256) {
    next(new AppError("Credencial do widget inválida ou expirada.", 401));
    return;
  }

  try {
    const session = await widgetRepository.findActiveSessionByToken(token);
    if (!session) {
      next(new AppError("Acesso do widget expirado. Abra o CifraWealth para reconectar.", 401));
      return;
    }
    await widgetRepository.markSessionUsed(session.id_widget_session);
    req.userId = session.id_usuario;
    next();
  } catch (error) {
    next(error);
  }
}
