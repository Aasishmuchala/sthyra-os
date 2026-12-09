import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { createSampleGuard } from '../../../guard/sample';
import { GuardProvider } from '../../../guard/react';
import { ToastProvider } from '../../../components';
import { WorkspaceLayout } from '../../../shell/WorkspaceLayout';
import { ShotsTab } from './ShotsTab';

// Mounts only this tab inside the real WorkspaceLayout, so the test does not depend on other screens.
async function mountShots(projectId = 'veranza') {
  const user = userEvent.setup();
  const view = render(
    <GuardProvider guard={createSampleGuard({ latencyMs: 0, applyStepMs: 0 })}>
      <ToastProvider>
        <MemoryRouter initialEntries={[`/projects/${projectId}/shots`]}>
          <Routes>
            <Route path="projects/:projectId" element={<WorkspaceLayout />}>
              <Route path="shots" element={<ShotsTab />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </GuardProvider>,
  );
  await waitFor(() => expect(view.container.querySelector('[data-screen="shots"][data-state="ready"]')).not.toBeNull());
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  return { user, ...view };
}

function cards(container: HTMLElement) {
  return Array.from(container.querySelectorAll<HTMLElement>('.shot-card'));
}

describe('Shots tab', () => {
  it('shows one card per camera on veranza, with the count line', async () => {
    const { container } = await mountShots();
    expect(cards(container)).toHaveLength(10);
    expect(screen.getByTestId('shots-count')).toHaveTextContent('10 cameras · 3 approved · 5 open client notes');
    expect(screen.getAllByText('$4.20 · 6.5 h · 3 rounds').length).toBeGreaterThan(0);
  });

  it('the Approved filter shows only approved shots', async () => {
    const { user, container } = await mountShots();
    await user.click(screen.getByRole('radio', { name: 'Approved' }));
    const shown = cards(container);
    expect(shown).toHaveLength(3);
    for (const card of shown) {
      expect(card).toHaveAttribute('data-status', 'approved');
      expect(within(card).getByText('Approved')).toBeInTheDocument();
    }
  });

  it('a shot rendered from v13 says which scene is attached now', async () => {
    const { container } = await mountShots();
    const stale = screen.getAllByText('The scene is now Veranza_Tower_A_v14.max');
    expect(stale).toHaveLength(3);
    const c06 = container.querySelector<HTMLElement>('[data-shot="shot-vz-c06"]')!;
    expect(within(c06).getByText('Rendered from Veranza_Tower_A_v13.max')).toBeInTheDocument();
    expect(within(c06).getByText('The scene is now Veranza_Tower_A_v14.max')).toBeInTheDocument();
  });

  it('ticking a note Done lowers the open-note count', async () => {
    const { user } = await mountShots();
    await user.click(screen.getByRole('button', { name: 'C03' }));
    const sheet = await screen.findByRole('dialog', { name: 'C03' });
    expect(within(sheet).getByText('2 open')).toBeInTheDocument();
    const boxes = within(sheet).getAllByRole('checkbox', { name: 'Done' });
    expect(boxes).toHaveLength(2);
    await user.click(boxes[0]);
    await waitFor(() => expect(screen.getByTestId('shots-count')).toHaveTextContent('4 open client notes'));
    expect(within(sheet).getByText('1 open')).toBeInTheDocument();
    expect(within(sheet).getAllByRole('checkbox', { name: 'Done' })).toHaveLength(1);
    expect(within(sheet).getByRole('button', { name: /Done/ })).toHaveAttribute('aria-expanded', 'false');
  });

  it('a note that conflicts with the Locked Set shows its notice', async () => {
    const { user } = await mountShots();
    await user.click(screen.getByRole('button', { name: 'C04' }));
    const sheet = await screen.findByRole('dialog', { name: 'C04' });
    expect(within(sheet).getByText(/^Conflicts with the Locked Set: Podium_Wall_East is in the Locked Set/)).toBeInTheDocument();
  });

  it('the Status select changes the shot', async () => {
    const { user, container } = await mountShots();
    await user.click(screen.getByRole('button', { name: 'C05' }));
    const sheet = await screen.findByRole('dialog', { name: 'C05' });
    await user.selectOptions(within(sheet).getByRole('combobox', { name: 'Status' }), 'approved');
    await waitFor(() => expect(container.querySelector('[data-shot="shot-vz-c05"]')).toHaveAttribute('data-status', 'approved'));
    expect(screen.getByTestId('shots-count')).toHaveTextContent('4 approved');
  });
});
