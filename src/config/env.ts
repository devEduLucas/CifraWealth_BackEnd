import "dotenv/config";
import { z } from "zod";
import { trustProxySchema } from "./trustProxy.js";

const optionalEnvString = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().trim().optional()
);

const optionalEmailEnv = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().email().optional()
);

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().min(1, "DATABASE_URL é obrigatória."),
  SLOW_REQUEST_MS: z.coerce.number().int().min(50).max(60_000).default(500),
  SLOW_QUERY_MS: z.coerce.number().int().min(50).max(60_000).default(250),
  JWT_SECRET: z.string().min(32, "JWT_SECRET deve ter pelo menos 32 caracteres aleatórios."),
  EMAIL_VERIFICATION_SECRET: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().min(32, "EMAIL_VERIFICATION_SECRET deve ter pelo menos 32 caracteres.").optional()
  ),
  JWT_EXPIRES_IN: z.string().default("15d"),
  CORS_ORIGIN: z.string().min(1, "CORS_ORIGIN é obrigatória."),
  TRUST_PROXY: trustProxySchema,
  GOOGLE_CLIENT_ID: optionalEnvString,
  GOOGLE_VERIFY_TIMEOUT_MS: z.coerce.number().int().min(250).max(30_000).default(5_000),
  FRONTEND_URL: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().url().optional()
  ),
  MCP_SERVER_URL: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().url().default("https://cifrawealth-backend.onrender.com")
  ),
  GOOGLE_CONNECTED_APP_VERIFICATION_TOKEN: optionalEnvString,
  HOOKTRACE_CAPTURE_URL: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().url().optional()
  ),
  // Brevo (antigo Sendinblue) - API REST via HTTPS (porta 443)
  BREVO_API_KEY: optionalEnvString,
  BREVO_SENDER_EMAIL: optionalEmailEnv,
  BREVO_SENDER_NAME: optionalEnvString.default("Cifra Wealth"),
  BREVO_TIMEOUT_MS: z.coerce.number().int().min(100).max(30_000).default(10_000),
  // Suporte a URL customizada da Brevo (para testes/mocks)
  BREVO_API_URL: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().url().default("https://api.brevo.com/v3/smtp/email")
  ),
});

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  console.error("Variáveis de ambiente inválidas:", parsedEnv.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsedEnv.data;
