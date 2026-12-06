import type { AuthPrincipal } from "../lib/principal.js";

declare module "fastify" {
  interface FastifyRequest {
    auth?: AuthPrincipal;
    tenantId?: string | null;
  }
}
