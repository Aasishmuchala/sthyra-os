import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../App';
import { createSampleGuard } from '../../guard/sample';

async function open() {
  window.location.hash = '#/hub';
  const view = render(<App guard={createSampleGuard({ latencyMs: 0, applyStepMs: 0 })} />);
  await waitFor(() => expect(view.container.querySelector('[data-screen="hub"][data-state="ready"]')).not.toBeNull(), { timeout: 3000 });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  return view;
}

describe('Hub', () => {
  it('has the three headings in order and no controls in Max Plugins', async () => {
    await open();
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(['Max Plugins', 'Extensions', 'Connectors']);
    const section = screen.getByRole('table', { name: 'Max Plugins' }).closest('section') as HTMLElement;
    expect(within(section).queryAllByRole('button')).toHaveLength(0);
    expect(within(section).queryAllByRole('switch')).toHaveLength(0);
  });

  it('lists the six Extensions, toggles one and expands MatForge', async () => {
    await open();
    const user = userEvent.setup();
    for (const name of ['MatForge', 'MaxSlim', 'MaxOptimizer', 'MaxRescue', 'MaxGaffer', 'MaxDirector']) {
      expect(screen.getByRole('switch', { name: `${name} on` })).toBeInTheDocument();
    }
    const rescue = screen.getByRole('switch', { name: 'MaxRescue on' });
    expect(rescue).toHaveAttribute('aria-checked', 'false');
    await user.click(rescue);
    await waitFor(() => expect(screen.getByRole('switch', { name: 'MaxRescue on' })).toHaveAttribute('aria-checked', 'true'));

    const table = screen.getByRole('table', { name: 'Extensions' });
    await user.click(within(table).getByText('MatForge'));
    const list = (await within(table).findByRole('list')) as HTMLElement;
    const item = within(list).getByText('build-from-photo').closest('li') as HTMLElement;
    expect(within(item).getByText('Add')).toBeInTheDocument();
  });

  it('lists the nine Connectors and signs Runway in', async () => {
    await open();
    const user = userEvent.setup();
    const table = screen.getByRole('table', { name: 'Connectors' });
    for (const name of ['Poly Haven', 'ambientCG', 'Sketchfab', 'Poliigon', 'Chaos Cosmos', 'Higgsfield', 'Runway', 'Sthyra Desk', 'Render manager']) {
      expect(within(table).getByText(name)).toBeInTheDocument();
    }
    expect(within(table).getAllByText('Waiting for a written answer')).toHaveLength(2);
    const runway = within(table).getByText('Runway').closest('tr') as HTMLElement;
    await user.click(within(runway).getByRole('button', { name: 'Sign in' }));
    expect(await within(runway).findByRole('button', { name: 'Sign out' })).toBeInTheDocument();
  });
});
