import type { FastifyReply, FastifyRequest } from "fastify";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import { AppError } from "../lib/errors.js";
import { logger } from "../lib/logger.js";

export function sendError(reply: FastifyReply, request: FastifyRequest, error: unknown) {
  const requestId = request.id;
  if (error instanceof AppError) {
    return reply.status(error.statusCode).send({
      error: {
        code: error.code,
        message: error.message,
        details: error.details ?? null,
        requestId,
      },
    });
  }
  if (error instanceof ZodError) {
    return reply.status(400).send({
      error: {
        code: "VALIDATION_ERROR",
        message: "Check the highlighted fields.",
        details: error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
        requestId,
      },
    });
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    return reply.status(409).send({
      error: {
        code: "CONFLICT",
        message: "A record with those details already exists.",
        requestId,
      },
    });
  }
  logger.error({ err: error, requestId }, "unhandled request error");
  return reply.status(500).send({
    error: {
      code: "INTERNAL",
      message: "The request could not be completed.",
      requestId,
    },
  });
}
