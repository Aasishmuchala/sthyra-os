import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../../App';
import { createSampleGuard } from '../../../guard/sample';

async function renderHistory(projectId = 'veranza') {
  window.location.hash = `#/projects/${projectId}/history`;
  const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
  const view = render(<App guard={guard} />);
  await waitFor(() => expect(view.container.querySelector('[data-screen="history"][data-state="ready"]')).not.toBeNull());
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  return { guard, ...view };
}

function rows(container: HTMLElement) {
  return Array.from(container.querySelectorAll<HTMLElement>('[data-history-id]'));
}

function keptRow(container: HTMLElement, changeId: string) {
  const row = container.querySelector<HTMLElement>(`[data-kind="kept"][data-change-id="${changeId}"]`);
  if (!row) throw new Error(`No kept row for ${changeId}`);
  return row;
}

describe('History', () => {
  it('lists at least 14 entries on veranza, newest first, with the Guard line', async () => {
    const { container } = await renderHistory();
    expect(rows(container).length).toBeGreaterThanOrEqual(14);
    expect(screen.getByText('History is written by the Guard. It cannot be edited.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Today' })).toBeInTheDocument();
    expect(rows(container)[0]).toHaveAttribute('data-kind', 'request');
    const link = within(rows(container)[0]).getByRole('link', { name: 'chg-0147' });
    expect(link).toHaveAttribute('href', '#/projects/veranza/chat?change=chg-0147');
  });

  it('narrows the list when searching for Canopy', async () => {
    const user = userEvent.setup();
    const { container } = await renderHistory();
    const before = rows(container).length;
    await user.type(screen.getByRole('searchbox', { name: 'Search History' }), 'Canopy');
    await waitFor(() => {
      const now = rows(container);
      expect(now.length).toBeGreaterThan(0);
      expect(now.length).toBeLessThan(before);
      for (const row of now) expect(row.textContent).toMatch(/canopy/i);
    });
  });

  it('shows only refusals under Refusals', async () => {
    const user = userEvent.setup();
    const { container } = await renderHistory();
    await user.click(within(screen.getByRole('radiogroup', { name: 'Show' })).getByRole('radio', { name: 'Refusals' }));
    await waitFor(() => {
      const now = rows(container);
      expect(now.length).toBeGreaterThan(0);
      for (const row of now) expect(row).toHaveAttribute('data-kind', 'refusal');
    });
  });

  it('shows an empty state when nothing matches', async () => {
    const user = userEvent.setup();
    await renderHistory();
    await user.type(screen.getByRole('searchbox', { name: 'Search History' }), 'no such words here');
    expect(await screen.findByText('Nothing in History matches.')).toBeInTheDocument();
  });

  it('reverses chg-0141 and puts a reversed entry on top', async () => {
    const user = userEvent.setup();
    const { container } = await renderHistory();
    await user.click(within(keptRow(container, 'chg-0141')).getByRole('button', { name: 'Reverse' }));
    await waitFor(() => {
      const top = rows(container)[0];
      expect(top).toHaveAttribute('data-kind', 'reversed');
      expect(top).toHaveAttribute('data-change-id', 'chg-0141');
    });
    expect(screen.getByRole('status')).toHaveTextContent('Reversed. The previous values are back.');
    expect(within(keptRow(container, 'chg-0141')).queryByRole('button', { name: 'Reverse' })).toBeNull();
  });

  it('asks before reversing chg-0139 because Canopy_Fascia_03 changed since', async () => {
    const user = userEvent.setup();
    const { container } = await renderHistory();
    await user.click(within(keptRow(container, 'chg-0139')).getByRole('button', { name: 'Reverse' }));
    const dialog = await screen.findByRole('dialog', { name: 'Some objects changed since' });
    expect(within(dialog).getByText('Canopy_Fascia_03')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Reverse anyway' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Some objects changed since' })).toBeNull());
    await waitFor(() => {
      const top = rows(container)[0];
      expect(top).toHaveAttribute('data-kind', 'reversed');
      expect(top).toHaveAttribute('data-change-id', 'chg-0139');
    });
  });

  it('cancelling the dialog leaves chg-0139 kept', async () => {
    const user = userEvent.setup();
    const { container, guard } = await renderHistory();
    await user.click(within(keptRow(container, 'chg-0139')).getByRole('button', { name: 'Reverse' }));
    const dialog = await screen.findByRole('dialog', { name: 'Some objects changed since' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Some objects changed since' })).toBeNull());
    expect((await guard.changes.get('chg-0139')).state).toBe('kept');
  });

  it('disables every Reverse button while one Reverse is in flight', async () => {
    const user = userEvent.setup();
    const { container, guard } = await renderHistory();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const reverse = guard.decisions.reverse;
    guard.decisions.reverse = async (...args) => {
      await gate;
      return reverse(...args);
    };
    const buttons = () => screen.getAllByRole('button', { name: 'Reverse' });
    expect(buttons().length).toBeGreaterThanOrEqual(2);
    for (const button of buttons()) expect(button).toBeEnabled();
    await user.click(within(keptRow(container, 'chg-0141')).getByRole('button', { name: 'Reverse' }));
    await waitFor(() => {
      for (const button of buttons()) expect(button).toBeDisabled();
    });
    await act(async () => {
      release();
      await gate;
    });
    await waitFor(() => expect(rows(container)[0]).toHaveAttribute('data-change-id', 'chg-0141'));
    await waitFor(() => {
      expect(buttons().length).toBeGreaterThanOrEqual(1);
      for (const button of buttons()) expect(button).toBeEnabled();
    });
  });

  it('shows the Free Script reason on chg-0128 and no Reverse button', async () => {
    const { container } = await renderHistory();
    const row = keptRow(container, 'chg-0128');
    expect(within(row).getByText(/A Free Script has no Change Record/)).toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: 'Reverse' })).toBeNull();
  });
});
