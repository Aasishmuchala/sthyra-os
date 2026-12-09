import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { createSampleGuard } from '../../guard/sample';
import { GuardProvider } from '../../guard/react';
import { ToastProvider } from '../../components';
import { LibraryScreen } from './LibraryScreen';

// Mounts only this screen, so the test does not depend on other screens.
async function mountLibrary(path = '/library') {
  const user = userEvent.setup();
  const view = render(
    <GuardProvider guard={createSampleGuard({ latencyMs: 0, applyStepMs: 0 })}>
      <ToastProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="library" element={<LibraryScreen />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </GuardProvider>,
  );
  await waitFor(() => expect(view.container.querySelector('[data-screen="library"][data-state="ready"]')).not.toBeNull());
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  return { user, ...view };
}

const cards = (container: HTMLElement) => Array.from(container.querySelectorAll<HTMLElement>('.library-card'));

describe('Library', () => {
  it('shows at least 24 items', async () => {
    const { container } = await mountLibrary();
    expect(cards(container).length).toBeGreaterThanOrEqual(24);
    expect(screen.getByText('Generated Asset')).toBeInTheDocument();
  });

  it('typing "travertine" narrows the grid', async () => {
    const { user, container } = await mountLibrary();
    const before = cards(container).length;
    await user.type(screen.getByRole('searchbox', { name: 'Search the Library' }), 'travertine');
    await waitFor(() => expect(cards(container).length).toBeLessThan(before));
    expect(cards(container).length).toBeGreaterThan(0);
    for (const card of cards(container)) {
      expect(card.textContent?.toLowerCase()).toContain('travertine');
    }
  });

  it('"Source unknown only" leaves only items showing "source unknown"', async () => {
    const { user, container } = await mountLibrary();
    await user.click(screen.getByRole('checkbox', { name: 'Source unknown only' }));
    await waitFor(() => expect(cards(container).length).toBeLessThan(24));
    const shown = cards(container);
    expect(shown.length).toBeGreaterThanOrEqual(6);
    for (const card of shown) {
      expect(within(card).getByText('source unknown')).toBeInTheDocument();
    }
  });

  it('an item opens its sheet with the Licence Note or the unknown-source sentence', async () => {
    const { user } = await mountLibrary();
    await user.click(screen.getByRole('button', { name: 'Concrete, board-formed' }));
    const sheet = await screen.findByRole('dialog', { name: 'Concrete, board-formed' });
    expect(within(sheet).getByText('Poly Haven')).toBeInTheDocument();
    expect(within(sheet).getByText('Licence')).toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: 'Close' }));
    await user.click(screen.getByRole('button', { name: 'Brick, clinker grey' }));
    const unknown = await screen.findByRole('dialog', { name: 'Brick, clinker grey' });
    expect(within(unknown).getByText("This item was in the studio's folders before Sthyra OS. Its source is unknown.")).toBeInTheDocument();
  });

  it('search by picture shows the matches with a "% alike" figure and a removable chip', async () => {
    const { user, container } = await mountLibrary();
    await user.click(screen.getByRole('button', { name: 'Search by picture' }));
    const sheet = await screen.findByRole('dialog', { name: 'Search by picture' });
    expect(within(sheet).getByText('Sample data: choose one of these pictures.')).toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: /Travertine wall/ }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Search by picture' })).toBeNull());
    expect(screen.getByText('Looks like: Travertine wall')).toBeInTheDocument();
    expect(cards(container)).toHaveLength(4);
    expect(within(cards(container)[0]).getByText('96% alike')).toBeInTheDocument();
    expect(screen.getAllByText(/% alike$/)).toHaveLength(4);
    await user.click(screen.getByRole('button', { name: 'Remove Looks like: Travertine wall' }));
    expect(screen.queryByText(/% alike$/)).toBeNull();
    expect(cards(container).length).toBeGreaterThanOrEqual(24);
  });

  it('the Sources table shows Poliigon as By Hand, waiting for a written answer', async () => {
    const { user } = await mountLibrary();
    await user.click(screen.getByRole('radio', { name: 'Sources' }));
    const table = await screen.findByRole('table', { name: 'Sources' });
    const row = within(table).getByText('Poliigon').closest('tr')!;
    expect(within(row).getByText('By Hand')).toBeInTheDocument();
    expect(within(row).getByText('Waiting for a written answer')).toBeInTheDocument();
    expect(screen.getByText('No official route. A person downloads; Sthyra OS files the download.')).toBeInTheDocument();
  });

  it('in the Holding Folder a failed item cannot be filed and the passed item files into the Library', async () => {
    const { user, container } = await mountLibrary();
    await user.click(screen.getByRole('radio', { name: 'Holding Folder' }));
    const failed = container.querySelector<HTMLElement>('[data-holding="hold-02"]')!;
    expect(within(failed).getByRole('button', { name: 'File into the Library' })).toBeDisabled();
    expect(within(failed).getByText('Every check must pass first.')).toBeInTheDocument();

    const passed = container.querySelector<HTMLElement>('[data-holding="hold-01"]')!;
    const fileButton = within(passed).getByRole('button', { name: 'File into the Library' });
    expect(fileButton).toBeEnabled();
    await user.click(fileButton);
    await waitFor(() => expect(container.querySelector('[data-holding="hold-01"]')).toBeNull());
    expect(screen.getByText('Plaster, rough is filed into the Library, with its Licence Note.')).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Materials and assets' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search the Library' }), 'plaster');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Plaster, rough' })).toBeInTheDocument());
  });

  it('Discard asks first, then removes the item', async () => {
    const { user, container } = await mountLibrary('/library?view=holding');
    const item = container.querySelector<HTMLElement>('[data-holding="hold-05"]')!;
    await user.click(within(item).getByRole('button', { name: 'Discard' }));
    const dialog = await screen.findByRole('dialog', { name: 'Discard outdoor_lantern_set.rar?' });
    await user.click(within(dialog).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(container.querySelector('[data-holding="hold-05"]')).toBeNull());
  });
});
