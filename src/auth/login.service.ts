import { getPrisma } from '../db.js';
import type { LoginInput } from './credentials.validation.js';
import { signAccessToken } from './jwt.js';
import { verifyPassword } from './password.js';

export async function loginUser({ email, password }: LoginInput) {
  const account = await getPrisma().user.findUnique({
    where: { email },
    select: { id: true, email: true, role: true, passwordHash: true },
  });

  const matches = await verifyPassword(password, account?.passwordHash);
  if (!account || !matches) return null;

  const token = await signAccessToken(account.id);

  return {
    token,
    user: { id: account.id, email: account.email, role: account.role },
  };
}
