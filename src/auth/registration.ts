import { json, Router } from 'express';
import {
  handleRegistrationError,
  register,
} from './registration.controller.js';

export const registrationRouter = Router();

registrationRouter.post('/register', json(), register, handleRegistrationError);
