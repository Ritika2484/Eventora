import { UserRole } from '../generated/prisma/enums.js';
import { requireRole } from './authorization.middleware.js';

export const requireAdmin = requireRole(UserRole.ADMIN);
