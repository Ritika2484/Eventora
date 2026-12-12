import type { RequestHandler } from 'express';
import { createAuthErrorHandler, sendError } from './auth-errors.js';
import { registerUser } from './registration.service.js';
import { registrationSchema } from './registration.validation.js';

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

export const handleRegistrationError = createAuthErrorHandler(
  'Invalid registration request.',
  'Registration failed.',
);
