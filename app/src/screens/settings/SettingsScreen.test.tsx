import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../App';
import { createSampleGuard } from '../../guard/sample';
import { roleLabels } from '../../guard/labels';

async function open() {
  window.location.hash = '#/settings';
  const view = render(<App guard={createSampleGuard({ latencyMs: 0, applyStepMs: 0 })} />);
  await waitFor(() => expect(view.container.querySelector('[data-screen="settings"][data-state="ready"]')).not.toBeNull(), { timeout: 3000 });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  return view;
}

describe('Settings', () => {
  it('shows where keys are stored and never a key', async () => {
    const { container } = await open();
    const keys = screen.getByRole('table', { name: 'Keys' });
    const rows = within(keys).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      if (!within(row).queryByText('Not set')) expect(row).toHaveTextContent('Stored in Windows credential store');
    }
    expect(container.querySelector('input[type="password"]')).toBeNull();
    expect(document.body.textContent).not.toMatch(/sk-/);
  });

  it('sets the theme to dark', async () => {
    await open();
    const user = userEvent.setup();
    await user.click(screen.getByRole('radio', { name: 'Dark' }));
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'));
    expect(await screen.findByText('Saved. This is sample data.')).toBeInTheDocument();
  });

  it('removes the warning when a Project cap is raised', async () => {
    await open();
    const user = userEvent.setup();
    const caps = screen.getByRole('table', { name: 'Project caps' });
    expect(within(caps).getByText('Warning: 80% reached')).toBeInTheDocument();
    const field = within(caps).getByRole('textbox', { name: 'Cap for Alder Court (USD)' });
    await user.clear(field);
    await user.type(field, '120');
    await user.tab();
    await waitFor(() => expect(within(caps).queryByText('Warning: 80% reached')).toBeNull());
  });

  it('rejects a cap that is not a positive number', async () => {
    await open();
    const user = userEvent.setup();
    const field = screen.getByRole('textbox', { name: 'Default cap for new Projects (USD)' });
    await user.clear(field);
    await user.type(field, 'abc');
    await user.tab();
    expect(await screen.findByText('Enter a whole number of dollars above 0.')).toBeInTheDocument();
  });

  it('lists all ten Roles and three Seats with one marked', async () => {
    await open();
    const roles = screen.getByRole('table', { name: 'Roles' });
    for (const label of Object.values(roleLabels)) expect(within(roles).getAllByText(label).length).toBeGreaterThan(0);
    const seats = screen.getByRole('table', { name: 'Seats' });
    expect(within(seats).getAllByRole('row').length - 1).toBe(3);
    expect(within(seats).getAllByText('This Seat')).toHaveLength(1);
  });
});
