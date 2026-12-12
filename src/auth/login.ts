import { json, Router } from 'express';
import { handleLoginError, login } from './login.controller.js';

export const loginRouter = Router();

loginRouter.post('/login', json(), login, handleLoginError);
