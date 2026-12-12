import type { RequestHandler } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { sendError } from '../http/errors.js';
import type { LoginInput } from './credentials.validation.js';
import { loginUser } from './login.service.js';

export const login: RequestHandler<
  ParamsDictionary,
  unknown,
  LoginInput
> = async (request, response) => {
  const result = await loginUser(request.body);
  if (!result) {
    return sendError(response, 401, 'Invalid credentials.');
  }

  response.set('Cache-Control', 'no-store').status(200).json(result);
};
