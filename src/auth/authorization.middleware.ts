import type { RequestHandler } from 'express';
import { getPrisma } from '../db.js';
import type { UserRole } from '../generated/prisma/enums.js';
import { sendError } from '../http/errors.js';
import { sendUnauthorized } from './auth-errors.js';

export function requireRole(requiredRole: UserRole): RequestHandler {
  return async (_request, response, next) => {
    const userId: unknown = response.locals.userId;
    if (typeof userId !== 'string' || !userId.trim()) {
      return sendUnauthorized(response);
    }

    const account = await getPrisma().user.findUnique({
      where: { id: userId },
      select: { role: true },
    });

    if (account?.role !== requiredRole) {
      return sendError(response, 403, 'Forbidden.');
    }

    next();
  };
}
