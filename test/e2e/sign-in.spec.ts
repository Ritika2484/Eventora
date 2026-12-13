import { expect } from '@playwright/test';
import { test } from './fixtures.js';

test('signs in with a seeded account after a protected-route redirect', async ({
  page,
  fixtures: { attendee },
}) => {
  await page.goto('/events');
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel('Email address').fill(attendee.email);
  await page.getByLabel('Password').fill(attendee.password);
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page).toHaveURL(/\/events$/);
  await expect(page.getByRole('heading', { name: 'Events' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText(
    `Signed in as ${attendee.email}.`,
  );
});
