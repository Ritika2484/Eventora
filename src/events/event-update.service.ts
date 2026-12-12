import { getPrisma } from '../db.js';
import { Prisma } from '../generated/prisma/client.js';
import { publicEventSelect } from './event-response.js';
import type { UpdateEventInput } from './event-update.validation.js';

export async function updateEventById(id: string, changes: UpdateEventInput) {
  try {
    const [event] = await getPrisma().event.updateManyAndReturn({
      where: { id, deletedAt: null },
      data: changes,
      select: publicEventSelect,
    });
    if (!event) {
      return { status: 'not-found' } as const;
    }

    return { status: 'updated', event } as const;
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      return { status: 'duplicate-code' } as const;
    }

    throw error;
  }
}
