import type { Response } from 'express';
import { sendError } from '../http/errors.js';

export function sendUnauthorized(response: Response): void {
  response.set('WWW-Authenticate', 'Bearer');
  sendError(response, 401, 'Unauthorized.');
}
