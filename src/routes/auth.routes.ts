import { Router } from "express";
import { authController } from "../controllers/auth.controller.js";
import { validate } from "../middlewares/validation.middleware.js";
import { googleLoginSchema, loginUserSchema, forgotPasswordSchema, resetPasswordSchema, refreshSessionSchema } from "../types/user.types.js";

export const authRoutes = Router();

authRoutes.post("/login", validate(loginUserSchema), authController.login);
authRoutes.post("/google", validate(googleLoginSchema), authController.google);
authRoutes.post("/refresh", validate(refreshSessionSchema), authController.refresh);
authRoutes.post("/logout", validate(refreshSessionSchema), authController.logout);
authRoutes.post("/forgot-password", validate(forgotPasswordSchema), authController.forgotPassword);
authRoutes.post("/reset-password", validate(resetPasswordSchema), authController.resetPassword);