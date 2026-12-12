import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { GuardProvider } from '../guard/react';
import { createSampleGuard } from '../guard/sample';
import type { GuardClient } from '../guard/client';
import { TopBar } from './TopBar';

async function mount(source?: GuardClient['source']) {
  const sample = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
  const guard = source ? Object.assign(Object.create(sample), { source }) : sample;
  render(
    <MemoryRouter>
      <GuardProvider guard={guard}>
        <TopBar />
      </GuardProvider>
    </MemoryRouter>,
  );
  await waitFor(() => expect(screen.getByRole('banner')).toBeInTheDocument());
}

describe('TopBar marker', () => {
  it('says sample data when the Guard has no source', async () => {
    await mount();
    expect(screen.getByTestId('sample-marker')).toHaveTextContent('Sample data · not connected to 3ds Max');
  });

  it('says stand-in for the stand-in', async () => {
    await mount('stand-in');
    expect(screen.getByTestId('sample-marker')).toHaveTextContent('Stand-in for 3ds Max · not connected to 3ds Max');
  });

  it('shows no line for the real Max', async () => {
    await mount('max');
    expect(screen.queryByTestId('sample-marker')).toBeNull();
  });
});
