import { getPrisma } from '../db.js';

export async function softDeleteEvent(id: string) {
  const { count } = await getPrisma().event.updateMany({
    where: { id, deletedAt: null },
    data: { deletedAt: new Date() },
  });

  return count > 0;
}
