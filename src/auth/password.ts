import { randomBytes, scrypt, scryptSync, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcrypt';

export const maximumBcryptPasswordBytes = 72;
const bcryptCost = 12;
// A hash of a discarded random value for login attempts with no stored password.
const dummyBcryptHash =
  '$2b$12$PO3KrvoLCsXcdp3snL3y/ux5zGzuNOZtM1B8xJ5HTrslUX3tiugvW';

const scryptLogCost = 15;
const scryptOptions = {
  N: 2 ** scryptLogCost,
  r: 8,
  p: 3,
  maxmem: 64 * 1024 * 1024,
};
const seedHashPrefix = `$scrypt$ln=${scryptLogCost},r=${scryptOptions.r},p=${scryptOptions.p}$`;
const seedSaltLength = 16;
const seedKeyLength = 64;

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, bcryptCost);
}

export function hashSeedPassword(password: string): string {
  const salt = randomBytes(seedSaltLength);
  const hash = scryptSync(password, salt, seedKeyLength, scryptOptions);
  const encodedSalt = salt.toString('base64').replace(/=+$/, '');
  const encodedHash = hash.toString('base64').replace(/=+$/, '');
  return `${seedHashPrefix}${encodedSalt}$${encodedHash}`;
}

async function verifySeedPassword(
  password: string,
  passwordHash: string,
): Promise<boolean> {
  const parts = passwordHash.slice(seedHashPrefix.length).split('$');
  if (parts.length !== 2) return false;

  const salt = Buffer.from(parts[0], 'base64');
  const expected = Buffer.from(parts[1], 'base64');
  if (salt.length !== seedSaltLength || expected.length !== seedKeyLength)
    return false;

  const derived = await new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, seedKeyLength, scryptOptions, (error, key) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(key);
    });
  });

  return timingSafeEqual(derived, expected);
}

export async function verifyPassword(
  password: string,
  passwordHash?: string | null,
): Promise<boolean> {
  if (passwordHash?.startsWith(seedHashPrefix)) {
    return verifySeedPassword(password, passwordHash);
  }

  if (Buffer.byteLength(password, 'utf8') > maximumBcryptPasswordBytes)
    return false;

  const matches = await bcrypt.compare(
    password,
    passwordHash || dummyBcryptHash,
  );
  return Boolean(passwordHash) && matches;
}
