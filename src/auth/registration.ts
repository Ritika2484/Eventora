import bcrypt from 'bcrypt';
import {
  json,
  Router,
  type ErrorRequestHandler,
  type Request,
  type Response,
} from 'express';
import { z } from 'zod';
import { getPrisma } from '../db.js';
import { Prisma, UserRole } from '../generated/prisma/client.js';

const minimumPasswordCharacters = 12;
const maximumBcryptPasswordBytes = 72;
const bcryptCost = 12;

const registrationSchema = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  password: z
    .string()
    .refine(
      (password) =>
        Buffer.byteLength(password, 'utf8') <= maximumBcryptPasswordBytes &&
        [...password].length >= minimumPasswordCharacters &&
        password.trim().length > 0,
    ),
  role: z.enum(UserRole).optional(),
});

const handleRegistrationError: ErrorRequestHandler = (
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
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  ) {
    response
      .status(409)
      .json({ error: 'An account with this email already exists.' });
    return;
  }

  if (
    error instanceof Error &&
    'status' in error &&
    typeof error.status === 'number' &&
    error.status >= 400 &&
    error.status < 500
  ) {
    response
      .status(error.status)
      .json({ error: 'Invalid registration request.' });
    return;
  }

  response.status(500).json({ error: 'Registration failed.' });
};

export const registrationRouter = Router();

registrationRouter.post(
  '/register',
  json(),
  async (request: Request, response: Response) => {
    const registration = registrationSchema.safeParse(request.body);
    if (!registration.success) {
      response.status(400).json({ error: 'Invalid registration details.' });
      return;
    }

    const { email, password, role } = registration.data;
    if (role === UserRole.ADMIN) {
      response
        .status(403)
        .json({ error: 'Public registration is limited to normal users.' });
      return;
    }

    const passwordHash = await bcrypt.hash(password, bcryptCost);
    const user = await getPrisma().user.create({
      data: { email, passwordHash, role: UserRole.USER },
      select: { id: true, email: true, role: true },
    });

    response.status(201).json(user);
  },
  handleRegistrationError,
);
