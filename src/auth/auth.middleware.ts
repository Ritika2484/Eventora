import type { RequestHandler } from 'express';
import { sendUnauthorized } from './auth-errors.js';
import { verifyAccessToken } from './jwt.js';

export const requireAuth: RequestHandler = async (request, response, next) => {
  const token = request.get('authorization')?.match(/^Bearer +(\S+)$/i)?.[1];
  const userId = token ? await verifyAccessToken(token) : null;

  if (!userId) {
    return sendUnauthorized(response);
  }

  response.locals.userId = userId;
  next();
};
