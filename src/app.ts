import cors from "cors";
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { corsOptions } from "./config/cors.js";
import { errorMiddleware } from "./middlewares/error.middleware.js";
import { notFoundMiddleware } from "./middlewares/notFound.middleware.js";
import { router } from "./routes/index.js";
import { env } from "./config/env.js";
import { mcpOAuthService } from "./services/mcp.service.js";
import { requestTimingMiddleware } from "./middlewares/requestTiming.middleware.js";

export const app = express();
app.set("trust proxy", env.TRUST_PROXY);

app.use(
  helmet({
    crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
  })
);
app.use(cors(corsOptions));
app.use("/api", requestTimingMiddleware(env.SLOW_REQUEST_MS));
app.use(express.json({ limit: "3mb" }));
app.use(express.urlencoded({ extended: true, limit: "3mb" }));

// Rate limiters for authentication, email sending and background widget actions
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 30, // 30 requests per 15 min per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Muitas tentativas. Por favor, aguarde alguns minutos antes de tentar novamente." },
});

const resendLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 10, // 10 requests per hour per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Limite de solicitações de e-mail atingido. Tente novamente mais tarde." },
});

app.use("/api/widgets/quick-transactions", rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Muitos lançamentos pelo widget. Aguarde um instante e tente novamente." },
}));

const voiceWidgetLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Muitas tentativas de lançamento por voz. Aguarde um instante e tente novamente." },
});

app.use("/api/widgets/voice-categories", voiceWidgetLimiter);
app.use("/api/widgets/voice-transactions", voiceWidgetLimiter);

app.post("/api/widgets/voice-categories", rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Muitas categorias criadas pelo widget. Aguarde antes de tentar novamente." },
}));

app.use("/api/auth/login", authLimiter);
app.use("/api/auth/google", authLimiter);
app.use("/api/users/register", authLimiter);
app.use("/api/users/verify-email", authLimiter);
app.use("/api/users/resend-verification", resendLimiter);
app.use("/api/auth/forgot-password", rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Limite de solicitações de recuperação atingido. Tente novamente mais tarde." },
}));
app.use("/api/auth/reset-password", rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Muitas tentativas de redefinição. Aguarde alguns minutos antes de tentar novamente." },
}));

app.get("/.well-known/google-connected-apps", (_req, res) => {
  const token = env.GOOGLE_CONNECTED_APP_VERIFICATION_TOKEN;
  if (!token) {
    res.status(404).json({ message: "Google Connected Apps domain verification is not configured." });
    return;
  }
  res.setHeader("Cache-Control", "no-store");
  res.status(200).json({ verification_tokens: [token] });
});

app.get("/.well-known/oauth-authorization-server", (_req, res) => {
  res.setHeader("Cache-Control", "public, max-age=300");
  res.status(200).json(mcpOAuthService.authorizationServerMetadata());
});

app.get(["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/api/mcp"], (_req, res) => {
  res.setHeader("Cache-Control", "public, max-age=300");
  res.status(200).json(mcpOAuthService.protectedResourceMetadata());
});

app.use("/api", router);

app.use(notFoundMiddleware);
app.use(errorMiddleware);

