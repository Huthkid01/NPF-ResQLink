import { z } from "zod";
import { pageNumber } from "./validate.js";

export const listQuerySchema = z.object({
  limit: pageNumber(50, 1, 100),
  offset: pageNumber(0, 0, 10_000),
  q: z.string().trim().max(80).optional(),
  sort: z.string().trim().max(40).optional(),
  order: z.enum(["asc", "desc"]).optional(),
  tenantId: z.string().uuid().optional(),
});

export type ListQuery = z.infer<typeof listQuerySchema>;

export function sortDirection(order: string | undefined): "asc" | "desc" {
  return order === "asc" ? "asc" : "desc";
}

export function containsTerm(q: string | undefined) {
  const term = q?.trim();
  return term ? term : undefined;
}
