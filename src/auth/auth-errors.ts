import type { ErrorRequestHandler, Response } from 'express';

export function sendError(
  response: Response,
  status: number,
  message: string,
): void {
  response.status(status).json({ error: message });
}

export function sendUnauthorized(response: Response): void {
  response.set('WWW-Authenticate', 'Bearer');
  sendError(response, 401, 'Unauthorized.');
}

export function createAuthErrorHandler(
  requestMessage: string,
  serverMessage: string,
): ErrorRequestHandler {
  return (error: unknown, _request, response, next) => {
    if (response.headersSent) {
      next(error);
      return;
    }

    if (
      error instanceof Error &&
      'status' in error &&
      typeof error.status === 'number' &&
      error.status >= 400 &&
      error.status < 500
    ) {
      return sendError(response, error.status, requestMessage);
    }

    sendError(response, 500, serverMessage);
  };
}
