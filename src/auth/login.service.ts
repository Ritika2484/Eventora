import { SignJWT } from 'jose';
import { getPrisma } from '../db.js';
import type { LoginInput } from './credentials.validation.js';
import { verifyPassword } from './password.js';

export async function loginUser({ email, password }: LoginInput) {
  const account = await getPrisma().user.findUnique({
    where: { email },
    select: { id: true, email: true, role: true, passwordHash: true },
  });

  const matches = await verifyPassword(password, account?.passwordHash);
  if (!account || !matches) return null;

  const secret = process.env.JWT_SECRET;
  if (!secret?.trim() || Buffer.byteLength(secret, 'utf8') < 32) {
    throw new Error('JWT_SECRET must be at least 32 bytes.');
  }

  const token = await new SignJWT({})
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(account.id)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(Buffer.from(secret, 'utf8'));

  return {
    token,
    user: { id: account.id, email: account.email, role: account.role },
  };
}
