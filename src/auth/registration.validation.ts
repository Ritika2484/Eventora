import { z } from 'zod';
import { UserRole } from '../generated/prisma/enums.js';
import { emailSchema } from './credentials.validation.js';
import { maximumBcryptPasswordBytes } from './password.js';

const minimumPasswordCharacters = 12;

export const registrationSchema = z.strictObject({
  email: emailSchema,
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

export type RegistrationInput = z.infer<typeof registrationSchema>;
