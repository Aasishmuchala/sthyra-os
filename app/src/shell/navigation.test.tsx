import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { createSampleGuard } from '../guard/sample';

async function mount(hash: string, screenId: string) {
  window.location.hash = `#${hash}`;
  const view = render(<App guard={createSampleGuard({ latencyMs: 0, applyStepMs: 0 })} />);
  await waitFor(
    () => expect(view.container.querySelector(`[data-screen="${screenId}"][data-state="ready"]`)).not.toBeNull(),
    { timeout: 3000 },
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  return view;
}

const TABS = ['Chat', 'Scene', 'Shots', 'Pictures', 'Film', 'Render', 'Delivery', 'History', 'Rules'];
const SEGMENTS = ['Health', 'Files', 'Versions', 'Recovery Points', 'Set Aside', 'Drawings'];

describe('navigation', () => {
  it('the sidebar has five entries in order', async () => {
    await mount('/projects', 'projects');
    const rail = screen.getByRole('navigation', { name: 'Sthyra OS' });
    const labels = within(rail)
      .getAllByRole('link')
      .map((a) => a.textContent);
    expect(labels).toEqual(['Projects', 'Library', 'Workflows', 'Hub', 'Settings']);
    expect(within(rail).getByRole('link', { name: 'Workflows' })).toHaveAttribute('href', '#/workflows');
  });

  it('a Project has nine tabs in order, each with its link', async () => {
    await mount('/projects/veranza/chat', 'chat');
    const tabs = within(screen.getByRole('navigation', { name: 'Project tabs' })).getAllByRole('link');
    expect(tabs.map((a) => a.textContent)).toEqual(TABS);
    TABS.forEach((label, i) => expect(tabs[i]).toHaveAttribute('href', `#/projects/veranza/${label.toLowerCase()}`));
  });

  it('the top bar names Workflows and Set-up', async () => {
    await mount('/workflows', 'workflows');
    expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByText('Workflows')).toBeInTheDocument();
  });

  it('Set-up is named in the top bar', async () => {
    await mount('/welcome', 'welcome');
    expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByText('Set-up')).toBeInTheDocument();
  });

  it('each scene view is reached by its control, and Health leaves no view in the address', async () => {
    const user = userEvent.setup();
    await mount('/projects/veranza/scene', 'scene');
    const group = screen.getByRole('radiogroup', { name: 'Scene view' });
    expect(within(group).getAllByRole('radio').map((r) => r.textContent)).toEqual(SEGMENTS);
    expect(within(group).getByRole('radio', { name: 'Health' })).toHaveAttribute('aria-checked', 'true');
    const addresses: [string, string][] = [
      ['Files', 'files'],
      ['Versions', 'versions'],
      ['Recovery Points', 'recovery'],
      ['Set Aside', 'set-aside'],
      ['Drawings', 'drawings'],
    ];
    for (const [label, value] of addresses) {
      await user.click(within(group).getByRole('radio', { name: label }));
      expect(within(group).getByRole('radio', { name: label })).toHaveAttribute('aria-checked', 'true');
      expect(window.location.hash).toContain(`view=${value}`);
    }
    await user.click(within(group).getByRole('radio', { name: 'Health' }));
    expect(window.location.hash).not.toContain('view');
  });

  it('each scene view is reached by its address', async () => {
    const values: [string, string][] = [
      ['files', 'Files'],
      ['versions', 'Versions'],
      ['recovery', 'Recovery Points'],
      ['set-aside', 'Set Aside'],
      ['drawings', 'Drawings'],
    ];
    for (const [value, label] of values) {
      const { unmount } = await mount(`/projects/veranza/scene?view=${value}`, 'scene');
      expect(screen.getByRole('radio', { name: label })).toHaveAttribute('aria-checked', 'true');
      unmount();
    }
  });

  it('Library shows Folders', async () => {
    const user = userEvent.setup();
    await mount('/library', 'library');
    await user.click(screen.getByRole('radio', { name: 'Folders' }));
    expect(window.location.hash).toContain('view=folders');
    expect(screen.getByRole('radio', { name: 'Folders' })).toBeChecked();
  });
});
