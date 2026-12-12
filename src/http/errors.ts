import type { ErrorRequestHandler, RequestHandler, Response } from 'express';

type ErrorMessages = {
  invalidRequest: string;
  serverError: string;
};

type ErrorResponse = Response<unknown, { errorMessages?: ErrorMessages }>;

export function sendError(
  response: Response,
  status: number,
  message: string,
): void {
  response.status(status).json({ error: message });
}

export function withErrorMessages(messages: ErrorMessages): RequestHandler {
  return (_request, response: ErrorResponse, next) => {
    response.locals.errorMessages = messages;
    next();
  };
}

export const notFound: RequestHandler = (_request, response) => {
  sendError(response, 404, 'Not found.');
};

export const handleError: ErrorRequestHandler = (
  error: unknown,
  _request,
  response: ErrorResponse,
  next,
) => {
  if (response.headersSent) {
    next(error);
    return;
  }

  const messages = response.locals.errorMessages;
  if (
    error instanceof Error &&
    'status' in error &&
    typeof error.status === 'number' &&
    Number.isInteger(error.status) &&
    error.status >= 400 &&
    error.status < 500
  ) {
    return sendError(
      response,
      error.status,
      messages?.invalidRequest ?? 'Invalid request.',
    );
  }

  sendError(response, 500, messages?.serverError ?? 'Internal server error.');
};
