import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, expect, it, vi } from 'vitest';
import app from '../../src/app.js';
import { signAccessToken } from '../../src/auth/jwt.js';
import { getPrisma } from '../../src/db.js';

const prisma = getPrisma();
const userId = randomUUID();
const eventId = randomUUID();

afterAll(async () => {
  try {
    await prisma.$transaction([
      prisma.booking.deleteMany({ where: { OR: [{ eventId }, { userId }] } }),
      prisma.event.deleteMany({ where: { id: eventId } }),
      prisma.user.deleteMany({ where: { id: userId } }),
    ]);
  } finally {
    vi.unstubAllEnvs();
    await prisma.$disconnect();
  }
});

it('books two tickets, leaves eight available seats, and stores the exact total', async () => {
  vi.stubEnv('JWT_SECRET', randomBytes(32).toString('base64url'));
  await prisma.user.create({
    data: { id: userId, email: `booking-${userId}@example.test` },
  });
  await prisma.event.create({
    data: {
      id: eventId,
      code: eventId.replaceAll('-', '').slice(0, 12).toUpperCase(),
      title: 'Booking test concert',
      startsAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      availableSeats: 10,
      ticketPrice: '19.95',
    },
  });
  const token = await signAccessToken(userId);

  const response = await request(app)
    .post('/api/bookings')
    .set('Authorization', `Bearer ${token}`)
    .send({ eventId, quantity: 2 });

  expect(response.status).toBe(201);
  const [event, bookings] = await Promise.all([
    prisma.event.findUnique({
      where: { id: eventId },
      select: { availableSeats: true },
    }),
    prisma.booking.findMany({ where: { OR: [{ eventId }, { userId }] } }),
  ]);
  expect(event).toEqual({ availableSeats: 8 });
  expect(bookings).toHaveLength(1);
  expect(bookings[0]).toMatchObject({ eventId, userId });
  expect(bookings[0].totalPrice.toFixed(2)).toBe('39.90');
});
