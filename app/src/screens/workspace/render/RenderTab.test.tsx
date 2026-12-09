import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../../App';
import { createSampleGuard } from '../../../guard/sample';

async function open() {
  window.location.hash = '#/projects/veranza/render';
  const view = render(<App guard={createSampleGuard({ latencyMs: 0, applyStepMs: 0 })} />);
  await waitFor(() => expect(view.container.querySelector('[data-screen="render"][data-state="ready"]')).not.toBeNull(), { timeout: 3000 });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  return view;
}

describe('Render tab', () => {
  it('shows the notice, at least nine jobs and six Pool cards', async () => {
    await open();
    expect(screen.getByText(/Render manager: not connected\./)).toBeInTheDocument();
    const jobs = screen.getByRole('table', { name: 'Render jobs' });
    expect(within(jobs).getAllByRole('row').length - 1).toBeGreaterThanOrEqual(9);
    const cards = screen.getAllByTestId('pool-card');
    expect(cards).toHaveLength(6);
    expect(cards.filter((card) => within(card).queryByText('Taken back by its artist'))).toHaveLength(1);
  });

  it('expands the failed row and Retry queues it', async () => {
    await open();
    const user = userEvent.setup();
    const jobs = screen.getByRole('table', { name: 'Render jobs' });
    const failed = within(jobs).getByText('Failed').closest('tr') as HTMLElement;
    await user.click(failed);
    expect(await within(jobs).findByText(/Out of memory on WS-04/)).toBeInTheDocument();
    await user.click(within(jobs).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(within(jobs).queryByText('Failed')).toBeNull());
    expect(within(jobs).getAllByText('Queued').length).toBe(4);
  });
});
