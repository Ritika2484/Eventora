import type { RequestHandler } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { sendError } from '../http/errors.js';
import { insertEvent } from './event-creation.service.js';
import type { CreateEventInput } from './event-creation.validation.js';
import { serializeEvent } from './event-response.js';

export const createEvent: RequestHandler<
  ParamsDictionary,
  unknown,
  CreateEventInput
> = async (request, response) => {
  const result = await insertEvent(request.body);
  if (result.status === 'duplicate-code') {
    return sendError(response, 409, 'An event with this code already exists.');
  }

  response.status(201).json(serializeEvent(result.event));
};
