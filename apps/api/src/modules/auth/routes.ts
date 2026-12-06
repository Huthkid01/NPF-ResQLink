import type { FastifyInstance } from "fastify";
import { changePasswordSchema, forgotPasswordSchema, loginSchema, registerSchema, resetPasswordSchema } from "@resqlink/shared";
import { getConfig } from "../../config.js";
import { parseInput } from "../../lib/validate.js";
import { actor, requestMeta } from "./guard.js";
import { authenticate } from "./guard.js";
import { clearRefreshCookie, REFRESH_COOKIE, setRefreshCookie } from "./cookies.js";
import {
  changePassword,
  completePasswordReset,
  login,
  registerCitizen,
  requestPasswordReset,
  revokeAllSessions,
  revokeRefreshToken,
  rotateRefreshToken,
} from "./service.js";

export async function registerAuthRoutes(app: FastifyInstance) {
  app.post("/api/v1/auth/register", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (request, reply) => {
    const body = parseInput(registerSchema, request.body);
    const session = await registerCitizen(body, requestMeta(request));
    setRefreshCookie(reply, session.refreshToken, getConfig());
    return { data: { accessToken: session.accessToken, user: session.user } };
  });

  app.post("/api/v1/auth/login", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request, reply) => {
    const body = parseInput(loginSchema, request.body);
    const session = await login(body.email, body.password, requestMeta(request));
    setRefreshCookie(reply, session.refreshToken, getConfig());
    return { data: { accessToken: session.accessToken, user: session.user } };
  });

  app.post("/api/v1/auth/refresh", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (request, reply) => {
    const token = request.cookies[REFRESH_COOKIE];
    if (!token) {
      return reply.status(401).send({
        error: { code: "UNAUTHENTICATED", message: "Sign in is required.", requestId: request.id },
      });
    }
    const session = await rotateRefreshToken(token, requestMeta(request));
    setRefreshCookie(reply, session.refreshToken, getConfig());
    return { data: { accessToken: session.accessToken, user: session.user } };
  });

  app.post("/api/v1/auth/logout", async (request, reply) => {
    await revokeRefreshToken(request.cookies[REFRESH_COOKIE], requestMeta(request));
    clearRefreshCookie(reply, getConfig());
    return { data: { signedOut: true } };
  });

  app.get("/api/v1/auth/me", { preHandler: authenticate }, async (request) => {
    return { data: actor(request) };
  });

  app.post("/api/v1/auth/password", { preHandler: authenticate, config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (request) => {
    const body = parseInput(changePasswordSchema, request.body);
    await changePassword(actor(request).userId, body.currentPassword, body.newPassword, requestMeta(request));
    return { data: { changed: true, sessionsRevoked: true } };
  });

  app.post("/api/v1/auth/forgot-password", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (request) => {
    const body = parseInput(forgotPasswordSchema, request.body);
    const result = await requestPasswordReset(body.email, requestMeta(request));
    return { data: result };
  });

  app.post("/api/v1/auth/reset-password", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (request) => {
    const body = parseInput(resetPasswordSchema, request.body);
    await completePasswordReset(body.token, body.newPassword, requestMeta(request));
    return { data: { reset: true } };
  });

  app.post("/api/v1/auth/sessions/revoke-all", { preHandler: authenticate }, async (request) => {
    const auth = actor(request);
    const revoked = await revokeAllSessions(auth.userId);
    return { data: { revoked } };
  });
}
