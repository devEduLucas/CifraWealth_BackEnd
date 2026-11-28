import { Router } from "express";
import { widgetController } from "../controllers/widget.controller.js";
import { authMiddleware } from "../middlewares/auth.middleware.js";
import { widgetAuthMiddleware } from "../middlewares/widgetAuth.middleware.js";
import { validate } from "../middlewares/validation.middleware.js";
import {
  widgetDeviceSchema,
  widgetFavoriteSchema,
  updateWidgetFavoriteSchema,
  widgetQuickTransactionSchema,
  widgetAssistantTransactionSchema,
} from "../types/widget.types.js";

export const widgetRoutes = Router();

widgetRoutes.post("/quick-transactions", widgetAuthMiddleware, validate(widgetQuickTransactionSchema), widgetController.createQuickTransaction);
widgetRoutes.get("/assistant/categories", widgetAuthMiddleware, widgetController.listAssistantCategories);
widgetRoutes.post("/assistant/transactions", widgetAuthMiddleware, validate(widgetAssistantTransactionSchema), widgetController.createAssistantTransaction);

widgetRoutes.use(authMiddleware);
widgetRoutes.post("/sessions", validate(widgetDeviceSchema), widgetController.createSession);
widgetRoutes.delete("/sessions/:deviceId", widgetController.revokeSession);

widgetRoutes.get("/favorites", widgetController.listFavorites);
widgetRoutes.post("/favorites", validate(widgetFavoriteSchema), widgetController.createFavorite);
widgetRoutes.put("/favorites/:id", validate(updateWidgetFavoriteSchema), widgetController.updateFavorite);
widgetRoutes.delete("/favorites/:id", widgetController.deleteFavorite);
