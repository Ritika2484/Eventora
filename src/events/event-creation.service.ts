import { getPrisma } from '../db.js';
import { Prisma } from '../generated/prisma/client.js';
import type { CreateEventInput } from './event-creation.validation.js';
import { publicEventSelect } from './event-response.js';

export async function insertEvent(input: CreateEventInput) {
  try {
    const event = await getPrisma().event.create({
      data: input,
      select: publicEventSelect,
    });
    return { status: 'created', event } as const;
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
