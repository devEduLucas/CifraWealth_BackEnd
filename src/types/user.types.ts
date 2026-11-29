import { z } from "zod";
import { isProfileImage } from "../utils/profileImage.js";

export const registerUserSchema = z.object({
  fullName: z.string().trim().min(3, "Nome completo deve ter no mínimo 3 caracteres.").refine((value) => {
    const [first = "", ...rest] = value.split(/\s+/);
    return first.length <= 50 && rest.join(" ").length <= 50;
  }, "Nome e sobrenome devem ter até 50 caracteres cada."),
  email: z.string().trim().toLowerCase().email("E-mail inválido."),
  password: z
    .string()
    .min(8, "A senha deve ter no mínimo 8 caracteres.")
    .refine((val) => Buffer.byteLength(val, "utf8") <= 72, "A senha não pode exceder 72 bytes."),
});

export type RegisterUserInput = z.infer<typeof registerUserSchema>;

export const verifyEmailSchema = z.object({
  token: z.string().min(1, "Token de confirmação é obrigatório."),
  password: z
    .string()
    .min(8, "Informe a senha escolhida no cadastro.")
    .refine((value) => Buffer.byteLength(value, "utf8") <= 72, "A senha não pode exceder 72 bytes."),
});

export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;

export const resendVerificationSchema = z.object({
  email: z.string().trim().toLowerCase().email("E-mail inválido."),
});

export type ResendVerificationInput = z.infer<typeof resendVerificationSchema>;

export const loginUserSchema = z.object({
  email: z.string().trim().toLowerCase().email("E-mail inválido."),
  password: z.string().min(1, "Informe a senha."),
  client: z.enum(["web", "mobile"]).optional(),
});

export type LoginUserInput = z.infer<typeof loginUserSchema>;

export const googleLoginSchema = z.object({
  idToken: z.string().min(1, "Token do Google é obrigatório.").max(12000, "Token do Google inválido."),
  client: z.enum(["web", "mobile"]).optional(),
}).strict();

export type GoogleLoginInput = z.infer<typeof googleLoginSchema>;

export interface UserResponse {
  id_usuario: number;
  nome: string;
  sobrenome: string | null;
  email: string;
  foto_perfil: string | null;
  capa_perfil: string | null;
  tem_senha: boolean;
  acesso_google: boolean;
}

export interface AuthResponse {
  user: UserResponse;
  token: string;
  refreshToken?: string;
  sessionId?: string;
}

export const forgotPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email("E-mail inválido."),
});

export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const refreshSessionSchema = z.object({
  refreshToken: z.string().min(64).max(128),
}).strict();

export type RefreshSessionInput = z.infer<typeof refreshSessionSchema>;

export const resetPasswordSchema = z.object({
  token: z.string().min(1, "Token de redefinição é obrigatório."),
  password: z
    .string()
    .min(8, "A nova senha deve ter no mínimo 8 caracteres.")
    .refine((val) => Buffer.byteLength(val, "utf8") <= 72, "A senha não pode exceder 72 bytes."),
});

export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

// Schema para atualização de perfil
export const updateProfileSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(3, "Nome completo deve ter no mínimo 3 caracteres.")
    .max(101)
    .refine((value) => {
      const [first = "", ...rest] = value.split(/\s+/);
      return first.length <= 50 && rest.join(" ").length <= 50;
    }, "Nome e sobrenome devem ter até 50 caracteres cada."),
  avatar: z.string().max(275000, "A imagem deve ter até 200 KB.").refine(isProfileImage, "Escolha uma imagem JPEG, PNG ou WebP de até 200 KB.").nullable().optional(),
  cover: z.string().max(275000, "A imagem deve ter até 200 KB.").refine(isProfileImage, "Escolha uma imagem JPEG, PNG ou WebP de até 200 KB.").nullable().optional(),
}).strict();

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

// Schema para exclusão de conta
export const deleteAccountSchema = z.union([
  z.object({ 
    password: z
      .string()
      .min(1, 'Informe sua senha para confirmar.')
      .refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'A senha não pode exceder 72 bytes.') 
  }).strict(),
  z.object({ 
    googleIdToken: z.string().min(1).max(12000), 
    challengeToken: z.string().min(1).max(4096) 
  }).strict(),
]);

export type DeleteAccountInput = z.infer<typeof deleteAccountSchema>;
