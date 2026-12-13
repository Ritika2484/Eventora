import { json } from 'express';

export const parseJsonBody = json({
  limit: 16 * 1024,
  strict: true,
  inflate: false,
});
