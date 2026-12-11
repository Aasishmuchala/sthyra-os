// The Sources view, the Source sheet, a pasted link and By Hand filing (T10).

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

async function mount(path: string, guard: SampleGuard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 }), ready = true) {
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
  if (ready) {
    await waitFor(() => expect(view.container.querySelector('[data-screen="library"][data-state="ready"]')).not.toBeNull());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  }
  return { user, guard, ...view };
}

const sheet = (name: string) => document.querySelector<HTMLElement>(`[data-sheet="${name}"]`);

async function checkLink(user: ReturnType<typeof userEvent.setup>, address: string) {
  const field = screen.getByLabelText('Paste a link');
  await user.clear(field);
  await user.type(field, address);
  await user.click(screen.getByRole('button', { name: 'Check' }));
}

describe('Library: Sources (T10)', () => {
  it('checks an Open link, fetches it into the Holding Folder and links to it', async () => {
    const { user, guard } = await mount('/library?view=sources');
    await checkLink(user, 'polyhaven.com/a/travertine_slab');
    expect(await screen.findByText('Poly Haven is an Open Source. Sthyra OS may fetch this by itself, into the Holding Folder.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Fetch into the Holding Folder' }));
    const link = await screen.findByRole('link', { name: 'Open it in the Holding Folder' });
    const held = (await guard.library.holding()).find((h) => h.fileName === 'travertine_slab_4k.zip')!;
    expect(held.origin).toBe('pasted-link');
    expect(await guard.library.search({ text: 'travertine_slab' })).toEqual([]);
    await user.click(link);
    await waitFor(() => expect(where()).toBe(`/library?view=holding&holding=${held.id}`));
    const opened = await waitFor(() => sheet('holding-item')!);
    expect(within(opened).getByText('Fetched from a link pasted for Poly Haven.')).toBeInTheDocument();
  });

  it("refuses a By Hand link in the Guard's words, with nothing to fetch", async () => {
    const { user } = await mount('/library?view=sources');
    await checkLink(user, 'https://www.poliigon.com/texture/brushed-steel');
    expect(await screen.findByText('Poliigon has no official route for programs. Download it yourself, then file it by hand.')).toBeInTheDocument();
    expect(screen.getByText('Poliigon', { selector: '.paste-link__source-name' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Fetch into the Holding Folder' })).toBeNull();
  });

  it('says an address is no Source it knows, and asks for an address when the field is empty', async () => {
    const { user } = await mount('/library?view=sources');
    await user.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('Paste an address first.')).toBeInTheDocument();
    await checkLink(user, 'notpolyhaven.com/a/travertine');
    expect(
      await screen.findByText('This address is not a Source Sthyra OS knows. Download it yourself, then file it by hand.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Fetch into the Holding Folder' })).toBeNull();
  });

  it('an Account link needs the "I am here" box before it can be fetched', async () => {
    const { user, guard } = await mount('/library?view=sources');
    await checkLink(user, 'sketchfab.com/3d-models/city-bicycle');
    await screen.findByText(/Sketchfab is an Account Source/);
    expect(screen.getByRole('button', { name: 'Fetch into the Holding Folder' })).toBeDisabled();
    expect(screen.getByText('Tick the box first: you are here, and this is the one asset.')).toBeInTheDocument();
    await user.click(screen.getByLabelText('I am here, and this is the one asset I want'));
    expect(screen.getByRole('button', { name: 'Fetch into the Holding Folder' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Fetch into the Holding Folder' }));
    await screen.findByRole('link', { name: 'Open it in the Holding Folder' });
    const held = (await guard.library.holding()).find((h) => h.fileName === 'city_bicycle.fbx')!;
    expect(held.licenceNote!.account).toBe('Studio account');
  });

  it('a row opens the Source sheet; an Open Source is searched and a result downloaded to the Holding Folder, not the Library', async () => {
    const { user, guard } = await mount('/library?view=sources');
    const table = screen.getByRole('table', { name: 'Sources' });
    await user.click(within(table).getByText('Poly Haven'));
    await waitFor(() => expect(where()).toContain('source=polyhaven'));
    const s = await waitFor(() => sheet('source')!);
    await within(s).findByText('Search and download');
    expect(within(s).getByText('A Source changes class only after its terms are read again.')).toBeInTheDocument();
    expect(within(s).getByText('polyhaven.com')).toBeInTheDocument();
    const concrete = await within(s).findByText('Concrete, board-formed');
    expect(within(concrete.closest('li')!).getByText('In the Library')).toBeInTheDocument();

    await user.type(within(s).getByRole('searchbox', { name: 'Search Poly Haven' }), 'granite');
    await waitFor(() => expect(within(s).queryByText('Concrete, board-formed')).toBeNull());
    await user.click(within(s).getByRole('button', { name: 'Download Granite, flamed grey to the Holding Folder' }));
    expect(await within(s).findByText(/granite_flamed_grey_2k\.zip is in the Holding Folder/)).toBeInTheDocument();
    expect((await guard.library.holding()).some((h) => h.fileName === 'granite_flamed_grey_2k.zip')).toBe(true);
    expect(await guard.library.search({ text: 'granite' })).toEqual([]);

    await user.clear(within(s).getByRole('searchbox', { name: 'Search Poly Haven' }));
    await user.type(within(s).getByRole('searchbox', { name: 'Search Poly Haven' }), 'zzzz');
    expect(await within(s).findByText('Nothing on Poly Haven matches “zzzz”')).toBeInTheDocument();
  });

  it("an Account download needs the box, one at a time, with the Guard's sentence while one is being checked", async () => {
    const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 60_000 });
    const { user } = await mount('/library?view=sources&source=sketchfab', guard);
    const s = await waitFor(() => sheet('source')!);
    await within(s).findByText('Search, then one asset at a time');
    await user.click(await within(s).findByRole('button', { name: 'Choose Bicycle, city' }));
    expect(within(s).getByRole('button', { name: 'Download Bicycle, city to the Holding Folder' })).toBeDisabled();
    expect(within(s).getByText('Tick the box first: you are here, and this is the one asset.')).toBeInTheDocument();
    await user.click(within(s).getByLabelText('I am here, and this is the one asset I want'));
    await user.click(within(s).getByRole('button', { name: 'Download Bicycle, city to the Holding Folder' }));
    expect(await within(s).findByText(/city_bicycle\.fbx is in the Holding Folder/)).toBeInTheDocument();

    await user.click(within(s).getByRole('button', { name: 'Choose Planter, concrete bowl' }));
    await user.click(within(s).getByLabelText('I am here, and this is the one asset I want'));
    await user.click(within(s).getByRole('button', { name: 'Download Planter, concrete bowl to the Holding Folder' }));
    expect(await within(s).findByText(/city_bicycle\.fbx from Sketchfab is still being checked/)).toBeInTheDocument();
  });

  it('a By Hand Source shows the written-answer sentence and no search, and leads to filing by hand', async () => {
    const { user } = await mount('/library?view=sources&source=poliigon');
    const s = await waitFor(() => sheet('source')!);
    expect(
      await within(s).findByText("Waiting for the vendor's written answer. Until it arrives this Source is By Hand: you download, Sthyra OS files."),
    ).toBeInTheDocument();
    expect(within(s).queryByRole('searchbox')).toBeNull();
    await user.click(within(s).getByRole('button', { name: 'File a download by hand' }));
    await waitFor(() => expect(where()).toContain('file=by-hand'));
    const filing = await waitFor(() => sheet('file-by-hand')!);
    await user.click(await within(filing).findByRole('radio', { name: /walnut_crown_cut_4k\.zip/ }));
    await user.click(within(filing).getByRole('button', { name: 'Next' }));
    expect(await within(filing).findByLabelText('Where it came from')).toHaveValue('poliigon');
  });

  it('files a download by hand, through the Holding Folder, into the Library with its Licence Note', async () => {
    const { user, guard } = await mount('/library?view=sources&file=by-hand');
    const filing = await waitFor(() => sheet('file-by-hand')!);
    expect(within(filing).getByRole('list', { name: 'Filing steps' })).toBeInTheDocument();
    expect(within(filing).getByRole('button', { name: 'Next' })).toBeDisabled();
    await user.click(await within(filing).findByRole('radio', { name: /walnut_crown_cut_4k\.zip/ }));
    await user.click(within(filing).getByRole('button', { name: 'Next' }));

    expect(within(filing).getByRole('button', { name: 'File into the Holding Folder' })).toBeDisabled();
    await user.selectOptions(await within(filing).findByLabelText('Where it came from'), 'other');
    await user.type(within(filing).getByLabelText('Name of the Source'), 'Timber Yard Archive');
    expect(within(filing).getByText('Write the licence it came with first.')).toBeInTheDocument();
    await user.type(within(filing).getByLabelText('Licence'), 'Bought outright, studio use');
    await user.click(within(filing).getByRole('button', { name: 'File into the Holding Folder' }));

    expect(await within(filing).findByText('walnut_crown_cut_4k.zip is in the Holding Folder')).toBeInTheDocument();
    const held = (await guard.library.holding()).find((h) => h.fileName === 'walnut_crown_cut_4k.zip')!;
    expect(held.origin).toBe('by-hand');
    await user.click(within(filing).getByRole('link', { name: 'Open it in the Holding Folder' }));
    await waitFor(() => expect(where()).toBe(`/library?view=holding&holding=${held.id}`));

    const item = await waitFor(() => sheet('holding-item')!);
    expect(await within(item).findByDisplayValue('Bought outright, studio use')).toBeInTheDocument();
    await user.click(within(item).getByRole('button', { name: 'File into the Library' }));
    expect(await screen.findByText('walnut_crown_cut_4k.zip is filed into the Library, with its Licence Note.')).toBeInTheDocument();
    await waitFor(() => expect(sheet('holding-item')).toBeNull());
    const [filed] = await guard.library.search({ text: 'walnut' });
    expect(filed.licenceNote).toMatchObject({ source: 'Timber Yard Archive', licence: 'Bought outright, studio use', account: null });
  });

  it('a Source id the Guard does not know toasts once and removes the parameter', async () => {
    await mount('/library?view=sources&source=nowhere');
    expect(await screen.findByText('There is no such Source.')).toBeInTheDocument();
    await waitFor(() => expect(where()).toBe('/library?view=sources'));
    expect(sheet('source')).toBeNull();
  });

  it('loading and error: the screen, the Source sheet and its search', async () => {
    const slow = await mount('/library?view=sources', createSampleGuard({ latencyMs: 600_000 }), false);
    expect(slow.container.querySelector('[data-screen="library"][data-state="loading"]')).not.toBeNull();
    slow.unmount();

    const failing = await mount('/library?view=sources', createSampleGuard({ latencyMs: 0, failAreas: ['library'] }), false);
    await waitFor(() => expect(failing.container.querySelector('[data-screen="library"][data-state="error"]')).not.toBeNull());
    expect(screen.getAllByText('The Guard did not answer.').length).toBeGreaterThan(0);
    failing.unmount();

    const pending = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    pending.library.source = () => new Promise(() => {});
    await mount('/library?view=sources&source=polyhaven', pending);
    expect(sheet('source')!.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(within(sheet('source')!).getByText('Loading the Source')).toBeInTheDocument();
  });

  it('error in the Source sheet: the Guard\'s message and "Try again"', async () => {
    const broken = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    const real = broken.library.source;
    let fail = true;
    broken.library.source = (id) => (fail ? Promise.reject(new GuardError('invalid-state', 'The Guard did not answer.')) : real(id));
    const { user } = await mount('/library?view=sources&source=polyhaven', broken);
    const s = sheet('source')!;
    expect(await within(s).findByText('This could not be loaded')).toBeInTheDocument();
    expect(within(s).getByText('The Guard did not answer.')).toBeInTheDocument();
    fail = false;
    await user.click(within(s).getByRole('button', { name: 'Try again' }));
    expect(await within(s).findByText('Search and download')).toBeInTheDocument();

    broken.library.searchSource = () => Promise.reject(new GuardError('invalid-state', 'The Guard did not answer.'));
    await user.type(within(s).getByRole('searchbox', { name: 'Search Poly Haven' }), 'x');
    expect(await within(s).findByText('This could not be loaded')).toBeInTheDocument();
  });

  it('empty: no Sources, no downloads to file', async () => {
    const empty = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    empty.library.sources = () => Promise.resolve([]);
    empty.library.byHandFiles = () => Promise.resolve([]);
    await mount('/library?view=sources&file=by-hand', empty);
    expect(screen.getByText('No Sources yet')).toBeInTheDocument();
    const filing = sheet('file-by-hand')!;
    expect(await within(filing).findByText('No downloads to file')).toBeInTheDocument();
  });

  it('filing sheet: loading and error', async () => {
    const pending = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    pending.library.byHandFiles = () => new Promise(() => {});
    const first = await mount('/library?view=sources&file=by-hand', pending);
    expect(within(sheet('file-by-hand')!).getByText('Loading the downloads')).toBeInTheDocument();
    first.unmount();

    const broken = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    broken.library.byHandFiles = () => Promise.reject(new GuardError('invalid-state', 'The Guard did not answer.'));
    await mount('/library?view=sources&file=by-hand', broken);
    expect(await within(sheet('file-by-hand')!).findByText('This could not be loaded')).toBeInTheDocument();
  });
});
