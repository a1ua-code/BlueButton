// Account API calls. OWNER: A
import { api } from "./client";
import type { User } from "./types";

export const fetchMe = () => api<{ user: User | null }>("/auth/me").then((r) => r.user);

export const login = (email: string, password: string) =>
  api<{ user: User }>("/auth/login", { method: "POST", body: { email, password } }).then(
    (r) => r.user,
  );

export type RegisterInput = {
  email: string;
  password: string;
  nickname: string;
  ageConfirmed: boolean;
  termsAccepted: boolean;
};

export const register = (input: RegisterInput) =>
  api<{ user: User }>("/auth/register", { method: "POST", body: input }).then((r) => r.user);

export const logout = () => api("/auth/logout", { method: "POST" });

// Email verification and password reset (FR-06, FR-20..FR-23)
export const verifyEmail = (token: string) =>
  api<{ ok: true }>("/auth/verify-email", { method: "POST", body: { token } });

export const resendVerification = () =>
  api<{ sent: boolean; message: string }>("/auth/resend-verification", { method: "POST" });

export const requestPasswordReset = (email: string) =>
  api<{ ok: true }>("/auth/password-reset/request", { method: "POST", body: { email } });

export const confirmPasswordReset = (token: string, password: string) =>
  api<{ ok: true }>("/auth/password-reset/confirm", { method: "POST", body: { token, password } });
