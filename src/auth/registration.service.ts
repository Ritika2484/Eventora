import { getPrisma } from '../db.js';
import { Prisma, UserRole } from '../generated/prisma/client.js';
import { hashPassword } from './password.js';
import type { RegistrationInput } from './registration.validation.js';

export async function registerUser({
  email,
  password,
  role,
}: RegistrationInput) {
  if (role === UserRole.ADMIN) {
    return { status: 'forbidden' } as const;
  }

  try {
    const passwordHash = await hashPassword(password);
    const user = await getPrisma().user.create({
      data: { email, passwordHash, role: UserRole.USER },
      select: { id: true, email: true, role: true },
    });

    return { status: 'created', user } as const;
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      return { status: 'duplicate-email' } as const;
    }

    throw error;
  }
}
