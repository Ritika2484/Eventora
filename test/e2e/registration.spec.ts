import { expect } from '@playwright/test';
import { test } from './fixtures.js';

test('registers an account and signs in with the new credentials', async ({
  page,
  fixtures: { registrant },
}) => {
  await page.goto('/register');
  await page.getByLabel('Email address').fill(registrant.email);
  await page.getByLabel('Password', { exact: true }).fill(registrant.password);
  await page.getByRole('button', { name: 'Create account' }).click();

  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('status')).toHaveText(
    'Account created. Sign in to continue.',
  );

  await page.getByLabel('Email address').fill(registrant.email);
  await page.getByLabel('Password', { exact: true }).fill(registrant.password);
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page).toHaveURL(/\/events$/);
  await expect(page.getByRole('status')).toHaveText(
    `Signed in as ${registrant.email}.`,
  );
});
