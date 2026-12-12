import type { RequestHandler } from 'express';
import { sendError } from './auth-errors.js';
import { verifyAccessToken } from './jwt.js';

export const requireAuth: RequestHandler = async (request, response, next) => {
  const token = request.get('authorization')?.match(/^Bearer +(\S+)$/i)?.[1];
  const userId = token ? await verifyAccessToken(token) : null;

  if (!userId) {
    response.set('WWW-Authenticate', 'Bearer');
    return sendError(response, 401, 'Unauthorized.');
  }

  response.locals.userId = userId;
  next();
};
