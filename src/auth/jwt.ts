import { errors, jwtVerify, SignJWT } from 'jose';

const algorithm = 'HS256';

function signingKey(): Buffer {
  const secret = process.env.JWT_SECRET;
  if (!secret?.trim() || Buffer.byteLength(secret, 'utf8') < 32) {
    throw new Error('JWT_SECRET must be at least 32 bytes.');
  }
  return Buffer.from(secret, 'utf8');
}

export function signAccessToken(userId: string): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: algorithm, typ: 'JWT' })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(signingKey());
}

export async function verifyAccessToken(token: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, signingKey(), {
      algorithms: [algorithm],
      requiredClaims: ['sub', 'exp'],
    });

    return typeof payload.sub === 'string' && payload.sub.trim()
      ? payload.sub
      : null;
  } catch (error) {
    if (error instanceof errors.JOSEError) {
      return null;
    }
    throw error;
  }
}
