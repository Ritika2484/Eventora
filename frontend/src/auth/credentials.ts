export type Credentials = { email: string; password: string };

export type FieldError = {
  field: keyof Credentials;
  message: string;
};

// Match the backend's email syntax after normalization.
const emailPattern =
  /^(?:[A-Za-z0-9_'+-]+\.)*[A-Za-z0-9_'+-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/;

export function validateCredentials(
  { email, password }: Credentials,
  registration: boolean,
): FieldError | null {
  if (email.length > 254 || !emailPattern.test(email)) {
    return { field: 'email', message: 'Enter a valid email address.' };
  }
  if (!password) {
    return { field: 'password', message: 'Enter your password.' };
  }
  if (registration && ([...password].length < 12 || !password.trim())) {
    return { field: 'password', message: 'Use at least 12 characters.' };
  }
  if (registration && new TextEncoder().encode(password).byteLength > 72) {
    return {
      field: 'password',
      message: 'Use a password of 72 bytes or fewer.',
    };
  }
  return null;
}
