// One walk across the screens through the real links, on a zero-latency sample Guard:
// Projects → Veranza chat → approve and keep chg-0147 → History → Rules → Pictures →
// Hub, Library and Settings from the sidebar → the dark theme → Birchfield's NDA notice.

import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { createSampleGuard } from '../guard/sample';

const MARKER = 'Sample data · not connected to 3ds Max';

function expectMarker() {
  expect(screen.getByTestId('sample-marker')).toHaveTextContent(MARKER);
}

async function ready(container: HTMLElement, screenId: string) {
  await waitFor(
    () => {
      expect(container.querySelector(`[data-screen="${screenId}"][data-state="ready"]`)).not.toBeNull();
    },
    { timeout: 3000 },
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  expectMarker();
}

async function findSheet(name: string): Promise<HTMLElement> {
  let found: HTMLElement | null = null;
  await waitFor(
    () => {
      found = document.querySelector<HTMLElement>(`[role="dialog"][data-sheet="${name}"]`);
      expect(found).not.toBeNull();
    },
    { timeout: 3000 },
  );
  return found as unknown as HTMLElement;
}

const sidebar = () => within(screen.getByRole('navigation', { name: 'Sthyra OS' }));
const tabs = () => within(screen.getByRole('navigation', { name: 'Project tabs' }));

describe('walkthrough', () => {
  it('crosses every screen through the real links without a console error', async () => {
    const error = vi.spyOn(console, 'error');
    try {
      window.location.hash = '#/projects';
      const user = userEvent.setup();
      const { container } = render(<App guard={createSampleGuard({ latencyMs: 0, applyStepMs: 0 })} />);

      // Projects → Trifecta Veranza.
      await ready(container, 'projects');
      await user.click(screen.getByRole('link', { name: /^Trifecta Veranza/ }));
      await ready(container, 'chat');
      expect(screen.getByText(/\$38\.40 of \$100\.00/)).toBeInTheDocument();

      // Review and decide → Approve → compare → Keep → close the record sheet.
      const card = container.querySelector<HTMLElement>('[data-block="change"][data-change-id="chg-0147"]');
      expect(card).not.toBeNull();
      await user.click(within(card!).getByRole('button', { name: 'Review and decide' }));
      const approval = await screen.findByRole('dialog', { name: 'Your decision' });
      expect(approval).toHaveAttribute('data-sheet', 'approval');
      await user.click(within(approval).getByRole('button', { name: 'Approve' }));
      const compare = await findSheet('compare');
      await user.click(within(compare).getByRole('button', { name: 'Keep' }));
      const record = await findSheet('record');
      await user.click(within(record).getByRole('button', { name: 'Close' }));
      await waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
      expectMarker();

      // History: the newest row is the kept entry for chg-0147.
      await user.click(tabs().getByRole('link', { name: 'History' }));
      await ready(container, 'history');
      const first = container.querySelector<HTMLElement>('.history-row');
      expect(first).not.toBeNull();
      expect(first).toHaveAttribute('data-kind', 'kept');
      expect(first).toHaveAttribute('data-change-id', 'chg-0147');

      // Rules: the Locked Set count.
      await user.click(tabs().getByRole('link', { name: 'Rules' }));
      await ready(container, 'rules');
      expect(screen.getByText('312 objects')).toBeInTheDocument();

      // Pictures: the three label headings.
      await user.click(tabs().getByRole('link', { name: 'Pictures' }));
      await ready(container, 'pictures');
      const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
      expect(headings).toEqual(expect.arrayContaining(['Scene Edit', 'Finish', 'Concept']));

      // Hub, Library and Settings from the sidebar.
      for (const [name, id] of [
        ['Hub', 'hub'],
        ['Library', 'library'],
        ['Settings', 'settings'],
      ] as const) {
        await user.click(sidebar().getByRole('link', { name }));
        await ready(container, id);
      }

      // Settings: Dark.
      await user.click(screen.getByRole('radio', { name: 'Dark' }));
      await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'));
      expectMarker();

      // Back to Projects, then Birchfield House: an NDA Project.
      await user.click(sidebar().getByRole('link', { name: 'Projects' }));
      await ready(container, 'projects');
      await user.click(screen.getByRole('link', { name: /^Birchfield House/ }));
      await ready(container, 'chat');
      expect(window.location.hash).toBe('#/projects/birchfield/chat');
      expect(screen.getByTestId('nda-notice')).toBeInTheDocument();
      expect(document.documentElement.dataset.theme).toBe('dark');

      expect(error).not.toHaveBeenCalled();
    } finally {
      error.mockRestore();
    }
  });
});
