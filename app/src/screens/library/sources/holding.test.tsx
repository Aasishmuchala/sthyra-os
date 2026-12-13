// The Holding item sheet and the linked Library folders (T10).

import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { createSampleGuard, type SampleGuard } from '../../../guard/sample';
import { GuardProvider } from '../../../guard/react';
import { GuardError } from '../../../guard/types';
import { ToastProvider } from '../../../components';
import { LibraryScreen } from '../LibraryScreen';

function Where() {
  const location = useLocation();
  return <output data-testid="where">{location.pathname + location.search}</output>;
}

const where = () => decodeURIComponent(screen.getByTestId('where').textContent ?? '');

async function mount(path: string, guard: SampleGuard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 })) {
  const user = userEvent.setup();
  const view = render(
    <GuardProvider guard={guard}>
      <ToastProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route
              path="library"
              element={
                <>
                  <LibraryScreen />
                  <Where />
                </>
              }
            />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </GuardProvider>,
  );
  await waitFor(() => expect(view.container.querySelector('[data-screen="library"][data-state="ready"]')).not.toBeNull());
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  return { user, guard, ...view };
}

const sheet = (name: string) => document.querySelector<HTMLElement>(`[data-sheet="${name}"]`);
const fresh = () => createSampleGuard({ latencyMs: 0, applyStepMs: 0 });

describe('Library: the Holding item (T10)', () => {
  it('a card opens its sheet: how it arrived, every check with its detail, the facts and the Licence Note', async () => {
    const { user, container } = await mount('/library?view=holding');
    const card = container.querySelector<HTMLElement>('[data-holding="hold-01"]')!;
    await user.click(within(card).getByRole('button', { name: 'rough_plaster_02_4k.zip' }));
    await waitFor(() => expect(where()).toBe('/library?view=holding&holding=hold-01'));
    const s = await waitFor(() => sheet('holding-item')!);
    expect(await within(s).findByText(/Sthyra OS searched Poly Haven, an Open Source/)).toBeInTheDocument();
    expect(within(s).getByText('ZIP of PNG maps, as expected')).toBeInTheDocument();
    expect(within(s).getByText('Maps and resolution')).toBeInTheDocument();
    expect(within(s).getAllByText('4096 × 4096').length).toBeGreaterThan(1);
    expect(within(s).getByDisplayValue('CC0, free for any use')).toBeInTheDocument();
    expect(within(s).getByRole('button', { name: 'File into the Library' })).toBeEnabled();
  });

  it('the .exe file fails "File type" and can only be discarded', async () => {
    const guard = fresh();
    const item = await guard.library.fileByHand({
      fileName: 'texture_pack_setup.exe',
      sourceId: 'poliigon',
      otherSourceName: null,
      licence: 'Poliigon standard licence',
      account: null,
      kind: 'material',
    });
    const { user, container } = await mount(`/library?view=holding&holding=${item.id}`, guard);
    const s = await waitFor(() => sheet('holding-item')!);
    const fileType = await waitFor(() => s.querySelector<HTMLElement>('[data-check="File type"]')!);
    expect(within(fileType).getByText('Failed')).toBeInTheDocument();
    expect(within(fileType).getByText(/A \.exe file is not a material or an asset/)).toBeInTheDocument();
    expect(within(s).getByText('A check failed. It can only be discarded.')).toBeInTheDocument();
    expect(within(s).getByRole('button', { name: 'File into the Library' })).toBeDisabled();
    expect(within(s).getByText('Every check must pass first.')).toBeInTheDocument();
    expect(container.querySelector(`[data-holding="${item.id}"]`)).not.toBeNull();

    await user.click(within(s).getByRole('button', { name: 'Discard' }));
    const dialog = await screen.findByRole('dialog', { name: 'Discard texture_pack_setup.exe?' });
    await user.click(within(dialog).getByRole('button', { name: 'Discard' }));
    expect(await screen.findByText('texture_pack_setup.exe is discarded. Nothing reached the Library.')).toBeInTheDocument();
    await waitFor(() => expect(container.querySelector(`[data-holding="${item.id}"]`)).toBeNull());
    await waitFor(() => expect(sheet('holding-item')).toBeNull());
    expect(screen.queryByText('That file is not in the Holding Folder.')).toBeNull();
  });

  it('filing is blocked by an incomplete Licence Note with the reason, until the note is written', async () => {
    const { user, container, guard } = await mount('/library?view=holding&holding=hold-06');
    const card = container.querySelector<HTMLElement>('[data-holding="hold-06"]')!;
    expect(within(card).getByRole('button', { name: 'File into the Library' })).toBeDisabled();
    expect(within(card).getByText('Write the Licence Note first: where it came from and its licence.')).toBeInTheDocument();

    const s = await waitFor(() => sheet('holding-item')!);
    expect(await within(s).findByText('The Licence Note is not complete')).toBeInTheDocument();
    expect(within(s).getByRole('button', { name: 'File into the Library' })).toBeDisabled();
    expect(within(s).getByText('Write the Licence Note first: where it came from and its licence.')).toBeInTheDocument();

    await user.type(within(s).getByLabelText('Licence'), 'Poliigon standard licence');
    await user.type(within(s).getByLabelText('Account'), 'Studio account');
    await user.click(within(s).getByRole('button', { name: 'Save the Licence Note' }));
    expect(await screen.findByText('Licence Note saved.')).toBeInTheDocument();
    await waitFor(() => expect(within(s).getByRole('button', { name: 'File into the Library' })).toBeEnabled());
    await user.click(within(s).getByRole('button', { name: 'File into the Library' }));
    expect(await screen.findByText('Oak veneer, quarter cut is filed into the Library, with its Licence Note.')).toBeInTheDocument();
    const [filed] = await guard.library.search({ text: 'oak veneer' });
    expect(filed.licenceNote).toMatchObject({ source: 'Poliigon', licence: 'Poliigon standard licence', account: 'Studio account' });
  });

  it('the .max file waits for 3ds Max while no Project is connected', async () => {
    const guard = fresh();
    await guard.demo!.setMaxRunning(false);
    const item = await guard.library.fileByHand({
      fileName: 'reception_desk_curved.max',
      sourceId: null,
      otherSourceName: 'Manufacturer download',
      licence: 'Free for project use',
      account: null,
      kind: 'asset',
    });
    await mount(`/library?view=holding&holding=${item.id}`, guard);
    const s = await waitFor(() => sheet('holding-item')!);
    const scripts = await waitFor(() => s.querySelector<HTMLElement>('[data-check="Opened with embedded scripts blocked"]')!);
    expect(within(scripts).getByText('Needs 3ds Max')).toBeInTheDocument();
    expect(within(scripts).getByText('Needs 3ds Max. It runs when a scene is attached.')).toBeInTheDocument();
    expect(within(s).getByRole('button', { name: 'File into the Library' })).toBeDisabled();

    await act(async () => {
      await guard.demo!.setMaxRunning(true);
    });
    await waitFor(() => expect(within(scripts).getByText('Passed')).toBeInTheDocument());
    await waitFor(() => expect(within(s).getByRole('button', { name: 'File into the Library' })).toBeEnabled());
  });

  it('an id the Guard does not know toasts once and removes the parameter', async () => {
    await mount('/library?view=holding&holding=hold-99');
    expect(await screen.findByText('That file is not in the Holding Folder.')).toBeInTheDocument();
    await waitFor(() => expect(where()).toBe('/library?view=holding'));
  });

  it('loading, error with "Try again", and the empty facts and empty Holding Folder', async () => {
    const pending = fresh();
    pending.library.holdingItem = () => new Promise(() => {});
    const first = await mount('/library?view=holding&holding=hold-01', pending);
    expect(within(sheet('holding-item')!).getByText('Loading the file')).toBeInTheDocument();
    first.unmount();

    const broken = fresh();
    const real = broken.library.holdingItem;
    let fail = true;
    broken.library.holdingItem = (id) => (fail ? Promise.reject(new GuardError('invalid-state', 'The Guard did not answer.')) : real(id));
    const second = await mount('/library?view=holding&holding=hold-02', broken);
    const s = sheet('holding-item')!;
    expect(await within(s).findByText('This could not be loaded')).toBeInTheDocument();
    fail = false;
    await second.user.click(within(s).getByRole('button', { name: 'Try again' }));
    expect(await within(s).findByText('No facts: the checks stopped when one failed.')).toBeInTheDocument();
    second.unmount();

    const empty = fresh();
    empty.library.holding = () => Promise.resolve([]);
    await mount('/library?view=holding', empty);
    expect(screen.getByText('The Holding Folder is empty')).toBeInTheDocument();
  });
});

describe('Library: linked folders (T10)', () => {
  it('shows the offline row as offline, not missing; links a folder; unlinks it without removing a file', async () => {
    const { user, guard } = await mount('/library?view=folders');
    expect(screen.getByText('Sthyra OS links folders where they are. It never copies or moves them. The index stays on this workstation.')).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'Linked folders' });
    const offline = within(table).getByText('Texture archive 2019').closest('tr')!;
    expect(within(offline).getByText('Drive offline')).toBeInTheDocument();
    expect(within(offline).getByText('Offline, not missing. Its items stay in the Library.')).toBeInTheDocument();
    expect(within(offline).getByText('External drive')).toBeInTheDocument();
    expect(within(table).getByText('Indexed · 1,284 items')).toBeInTheDocument();
    expect(within(table).getByRole('progressbar', { name: 'Indexing Assets 2026' })).toHaveAttribute('aria-valuenow', '62');

    await user.click(screen.getByRole('button', { name: 'Link a folder' }));
    const s = await waitFor(() => sheet('link-folder')!);
    expect(within(s).getByRole('button', { name: 'Link' })).toBeDisabled();
    await user.click(within(s).getByRole('radio', { name: '\\\\studio-nas\\library\\entourage' }));
    await user.click(within(s).getByRole('button', { name: 'Link' }));
    const row = (await within(table).findByText('entourage')).closest('tr')!;
    expect(within(row).getByText('Indexing')).toBeInTheDocument();
    expect(within(row).getByText('Studio NAS')).toBeInTheDocument();

    const before = (await guard.library.search({})).length;
    await user.click(within(row).getByRole('button', { name: 'Unlink entourage' }));
    const dialog = await screen.findByRole('dialog', { name: 'Unlink entourage?' });
    expect(within(dialog).getByText(/No file is removed\./)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Unlink' }));
    await waitFor(() => expect(within(table).queryByText('entourage')).toBeNull());
    expect((await guard.library.search({})).length).toBe(before);
  });

  it('loading, error with "Try again", and empty', async () => {
    const pending = fresh();
    pending.library.folders = () => new Promise(() => {});
    const first = await mount('/library?view=folders', pending);
    expect(screen.getByText('Loading the linked folders')).toBeInTheDocument();
    first.unmount();

    const broken = fresh();
    const real = broken.library.folders;
    let fail = true;
    broken.library.folders = () => (fail ? Promise.reject(new GuardError('invalid-state', 'The Guard did not answer.')) : real());
    const second = await mount('/library?view=folders', broken);
    expect(await screen.findByText('This could not be loaded')).toBeInTheDocument();
    fail = false;
    await second.user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('table', { name: 'Linked folders' })).toBeInTheDocument();
    second.unmount();

    const empty = fresh();
    empty.library.folders = () => Promise.resolve([]);
    await mount('/library?view=folders', empty);
    expect(await screen.findByText('No folders are linked')).toBeInTheDocument();
  });

  it('with the Guard not answering, the Library says so (failAreas)', async () => {
    const guard = createSampleGuard({ latencyMs: 0, failAreas: ['library'] });
    const view = render(
      <GuardProvider guard={guard}>
        <ToastProvider>
          <MemoryRouter initialEntries={['/library?view=folders']}>
            <Routes>
              <Route path="library" element={<LibraryScreen />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </GuardProvider>,
    );
    await waitFor(() => expect(view.container.querySelector('[data-screen="library"][data-state="error"]')).not.toBeNull());
    expect(screen.getAllByText('The Guard did not answer.').length).toBeGreaterThan(0);
  });
});
