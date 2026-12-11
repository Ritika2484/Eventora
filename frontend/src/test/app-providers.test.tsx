import { useQuery } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { useLocation } from 'react-router';
import { expect, it } from 'vitest';
import { AppProviders } from '../app/AppProviders';

function ProviderProbe() {
  const { pathname } = useLocation();
  const { data } = useQuery({
    queryKey: ['probe', pathname],
    queryFn: () => Promise.resolve(pathname),
  });

  return <output>{data}</output>;
}

it('provides browser routing and a query client to descendants', async () => {
  render(
    <AppProviders>
      <ProviderProbe />
    </AppProviders>,
  );

  expect(await screen.findByText('/')).toBeInTheDocument();
});
