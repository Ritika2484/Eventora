import type { RequestHandler } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { sendError } from '../http/errors.js';
import { registerUser } from './registration.service.js';
import type { RegistrationInput } from './registration.validation.js';

export const register: RequestHandler<
  ParamsDictionary,
  unknown,
  RegistrationInput
> = async (request, response) => {
  const result = await registerUser(request.body);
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
      response.status(201).json({
        id: result.user.id,
        email: result.user.email,
        role: result.user.role,
      });
  }
};
