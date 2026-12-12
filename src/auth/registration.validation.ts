import { z } from 'zod';
import { UserRole } from '../generated/prisma/enums.js';

const minimumPasswordCharacters = 12;
const maximumBcryptPasswordBytes = 72;

export const registrationSchema = z.strictObject({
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

export type RegistrationInput = z.infer<typeof registrationSchema>;
