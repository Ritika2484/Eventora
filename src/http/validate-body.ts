import type { RequestHandler } from 'express';
import type { ZodType } from 'zod';
import { sendError } from './errors.js';

export function validateBody(schema: ZodType, message: string): RequestHandler {
  return (request, response, next) => {
    const result = schema.safeParse(request.body);
    if (!result.success) {
      return sendError(response, 400, message);
    }

    request.body = result.data;
    next();
  };
}
