import type { ErrorRequestHandler, RequestHandler, Response } from 'express';
import { registerUser } from './registration.service.js';
import { registrationSchema } from './registration.validation.js';

function sendError(response: Response, status: number, message: string): void {
  response.status(status).json({ error: message });
}

export const register: RequestHandler = async (request, response) => {
  const registration = registrationSchema.safeParse(request.body);
  if (!registration.success) {
    return sendError(response, 400, 'Invalid registration details.');
  }

  const result = await registerUser(registration.data);
  switch (result.status) {
    case 'forbidden':
      return sendError(
        response,
        403,
        'Public registration is limited to normal users.',
      );
    case 'duplicate-email':
      return sendError(
        response,
        409,
        'An account with this email already exists.',
      );
    case 'created':
      response.status(201).json(result.user);
  }
};

export const handleRegistrationError: ErrorRequestHandler = (
  error: unknown,
  _request,
  response,
  next,
) => {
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
    return sendError(response, error.status, 'Invalid registration request.');
  }

  sendError(response, 500, 'Registration failed.');
};
