import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { createSampleGuard } from '../../../guard/sample';
import type { SampleGuardOptions } from '../../../guard/client';
import { GuardProvider } from '../../../guard/react';
import { GuardError } from '../../../guard/types';
import { ToastProvider } from '../../../components';
import { WorkspaceLayout } from '../../../shell/WorkspaceLayout';
import { ShotsTab } from './ShotsTab';

type Guard = ReturnType<typeof createSampleGuard>;

const SAMPLE_FIRST_LINE = 'C01: the travertine reads too yellow, please cool it slightly.';
const N1 = 'On sample data only the sample notes are read in full.';
const R1 = 'Advice only. It never blocks a render and never changes the scene.';

function Search() {
  return <output data-testid="search">{useLocation().search}</output>;
}

interface MountOptions {
  projectId?: string;
  search?: string;
  options?: SampleGuardOptions;
  /** Changes the Guard before it is mounted, such as making a read never answer. */
  adjust?: (g: Guard) => void;
  /** Waits for the shot book to be ready. Default true. */
  ready?: boolean;
}

// Mounts only this tab inside the real WorkspaceLayout, as ShotsTab.test.tsx does.
async function mount({ projectId = 'veranza', search = '', options = {}, adjust, ready = true }: MountOptions = {}) {
  const user = userEvent.setup();
  const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0, ...options });
  adjust?.(guard);
  const view = render(
    <GuardProvider guard={guard}>
      <ToastProvider>
        <MemoryRouter initialEntries={[`/projects/${projectId}/shots${search}`]}>
          <Routes>
            <Route path="projects/:projectId" element={<WorkspaceLayout />}>
              <Route
                path="shots"
                element={
                  <>
                    <ShotsTab />
                    <Search />
                  </>
                }
              />
            </Route>
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </GuardProvider>,
  );
  await waitFor(() => expect(view.container.querySelector('[data-screen="shots"]')).not.toBeNull());
  if (ready) await waitFor(() => expect(view.container.querySelector('[data-screen="shots"][data-state="ready"]')).not.toBeNull());
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  return { user, guard, ...view };
}

const never = () => new Promise<never>(() => {});

async function openNotes(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Add client notes' }));
  return screen.findByRole('dialog', { name: 'Client notes' });
}

async function readSampleNotes(user: ReturnType<typeof userEvent.setup>) {
  const sheet = await openNotes(user);
  await user.click(within(sheet).getByRole('button', { name: 'Use the sample notes' }));
  await waitFor(() => expect((within(sheet).getByRole('textbox', { name: 'Client notes' }) as HTMLTextAreaElement).value).toContain(SAMPLE_FIRST_LINE));
  await user.click(within(sheet).getByRole('button', { name: 'Read the notes' }));
  await waitFor(() => expect(sheet.querySelectorAll('[data-item]')).toHaveLength(6));
  return sheet;
}

function item(sheet: HTMLElement, text: RegExp): HTMLElement {
  const found = Array.from(sheet.querySelectorAll<HTMLElement>('[data-item]')).find((el) => text.test(el.textContent ?? ''));
  if (!found) throw new Error(`no item matching ${text}`);
  return found;
}

describe('Shots: client notes', () => {
  it('reads the sample notes in two steps: six items, "No camera named" first, one Locked Set conflict', async () => {
    const { user, container } = await mount();
    const sheet = await openNotes(user);
    expect(within(sheet).getByRole('list', { name: 'Reading client notes' }).querySelector('[aria-current="step"]')).toHaveTextContent('Paste');
    expect(within(sheet).getByText('Read as text. Nothing in the scene changes.')).toBeInTheDocument();
    expect(within(sheet).getByText(N1)).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Read the notes' })).toBeDisabled();

    await user.click(within(sheet).getByRole('button', { name: 'Use the sample notes' }));
    await waitFor(() => expect(within(sheet).getByRole('textbox', { name: 'From' })).toHaveValue('Trifecta design team'));
    await user.click(within(sheet).getByRole('button', { name: 'Read the notes' }));

    await waitFor(() => expect(sheet.querySelectorAll('[data-item]')).toHaveLength(6));
    expect(within(sheet).getByRole('list', { name: 'Reading client notes' }).querySelector('[aria-current="step"]')).toHaveTextContent('Read');
    const groups = Array.from(sheet.querySelectorAll<HTMLElement>('[data-group]')).map((g) => g.dataset.group);
    expect(groups[0]).toBe('none');
    expect(within(sheet.querySelector<HTMLElement>('[data-group="none"]')!).getByText(/balcony railings/)).toBeInTheDocument();
    const conflicts = within(sheet).getAllByText(/^Conflicts with the Locked Set:/);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toHaveTextContent('Podium_Wall_East');
    expect(within(item(sheet, /podium wall move out/)).getByText(/^Conflicts with the Locked Set/)).toBeInTheDocument();
    expect(within(sheet).getByTestId('intake-counts')).toHaveTextContent('0 accepted · 0 skipped · 6 left');
    expect(within(sheet).getByText(N1)).toBeInTheDocument();
    expect(container.querySelector('[data-screen="shots"]')).toBeInTheDocument();
  });

  it('accepting the C03 item adds it to C03, and its link opens the shot sheet showing the note', async () => {
    const { user } = await mount();
    const sheet = await readSampleNotes(user);
    const c03 = item(sheet, /podium wall move out/);
    await user.click(within(c03).getByRole('button', { name: 'Accept' }));

    await waitFor(() => expect(within(c03).getByText(/Added to/)).toBeInTheDocument());
    expect(within(sheet).getByTestId('intake-counts')).toHaveTextContent('1 accepted · 0 skipped · 5 left');
    await waitFor(() => expect(screen.getByTestId('shots-count')).toHaveTextContent('6 open client notes'));

    await user.click(within(c03).getByRole('link', { name: 'C03' }));
    const shotSheet = await screen.findByRole('dialog', { name: 'C03' });
    expect(screen.queryByRole('dialog', { name: 'Client notes' })).toBeNull();
    expect(within(shotSheet).getByText('3 open')).toBeInTheDocument();
    expect(within(shotSheet).getByText('C03 - can the podium wall move out about 300 mm so the entrance feels wider?')).toBeInTheDocument();
  });

  it('the item with no camera cannot be accepted until a camera is chosen', async () => {
    const { user } = await mount();
    const sheet = await readSampleNotes(user);
    const railings = item(sheet, /balcony railings/);
    expect(within(railings).getByRole('button', { name: 'Accept' })).toBeDisabled();
    expect(within(railings).getByText('Choose a camera first.')).toBeInTheDocument();

    await user.selectOptions(within(railings).getByRole('combobox', { name: 'Camera' }), 'C05');
    await waitFor(() => expect(within(railings).getByRole('button', { name: 'Accept' })).toBeEnabled());
    await user.click(within(railings).getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(within(railings).getByRole('link', { name: 'C05' })).toBeInTheDocument());
  });

  it('skip adds nothing to any camera', async () => {
    const { user } = await mount();
    const sheet = await readSampleNotes(user);
    const c01 = item(sheet, /travertine/);
    await user.click(within(c01).getByRole('button', { name: 'Skip' }));
    await waitFor(() => expect(within(c01).getByText('Skipped')).toBeInTheDocument());
    expect(within(sheet).getByTestId('intake-counts')).toHaveTextContent('0 accepted · 1 skipped · 5 left');
    expect(screen.getByTestId('shots-count')).toHaveTextContent('5 open client notes');
  });

  it('other text gives the plain reading, line by line, and the n1 sentence stays', async () => {
    const { user } = await mount();
    const sheet = await openNotes(user);
    await user.type(within(sheet).getByRole('textbox', { name: 'Client notes' }), 'C09 brighter{enter}{enter}more plants');
    await user.click(within(sheet).getByRole('button', { name: 'Read the notes' }));
    await waitFor(() => expect(sheet.querySelectorAll('[data-item]')).toHaveLength(2));
    expect(within(sheet).getByText('Read line by line')).toBeInTheDocument();
    expect(within(sheet.querySelector<HTMLElement>('[data-group="none"]')!).getByText(/more plants/)).toBeInTheDocument();
    expect(within(sheet.querySelector<HTMLElement>('[data-group="C09"]')!).getByText(/C09 brighter/)).toBeInTheDocument();
    expect(within(sheet).getAllByText('Not sorted')).toHaveLength(2);
    expect(within(sheet).getByText(N1)).toBeInTheDocument();
  });

  it('loading, error and empty for the notes sheet', async () => {
    const slow = await mount({ search: '?notes=intake', adjust: (g) => (g.shots.intake = never) });
    const loading = await screen.findByRole('dialog', { name: 'Client notes' });
    expect(loading.querySelector('[aria-busy="true"]')).not.toBeNull();
    slow.unmount();

    const failing = await mount({ search: '?notes=intake', options: { failAreas: ['shots'] }, ready: false });
    const error = await screen.findByRole('dialog', { name: 'Client notes' });
    await waitFor(() => expect(within(error).getByText('This could not be loaded')).toBeInTheDocument());
    expect(within(error).getByText('The Guard did not answer.')).toBeInTheDocument();
    expect(within(error).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    failing.unmount();

    await mount({ projectId: 'cedar', search: '?notes=intake' });
    const empty = await screen.findByRole('dialog', { name: 'Client notes' });
    await waitFor(() => expect(within(empty).getByText('No cameras to file notes against')).toBeInTheDocument());
  });

  it('an unknown sheet parameter says so once and removes itself', async () => {
    await mount({ search: '?notes=nope' });
    await waitFor(() => expect(screen.getByText('That is not a sheet of the Shots tab.')).toBeInTheDocument());
    await waitFor(() => expect(screen.getByTestId('search')).toHaveTextContent(/^$/));
  });
});

describe('Shots: the shot sheet', () => {
  it('each open note offers "Take to Chat" with the note as a draft', async () => {
    await mount({ search: '?shot=shot-vz-c03' });
    const sheet = await screen.findByRole('dialog', { name: 'C03' });
    const links = within(sheet).getAllByRole('link', { name: 'Take to Chat' });
    expect(links).toHaveLength(2);
    const href = decodeURIComponent(links[0].getAttribute('href') ?? '');
    expect(href).toContain('/projects/veranza/chat?draft=Client note on C03:');
    expect(href).toContain('The lobby glow reads a little orange');
  });

  it('a review on veranza: ask, then agree with one note and dismiss another', async () => {
    const { user } = await mount({ search: '?shot=shot-vz-c03' });
    const sheet = await screen.findByRole('dialog', { name: 'C03' });
    const section = within(sheet).getByRole('region', { name: 'Review' });
    expect(within(section).getByText('No review yet')).toBeInTheDocument();
    expect(within(section).getByText(R1)).toBeInTheDocument();
    await user.click(within(section).getByRole('button', { name: 'Ask for a review' }));

    await waitFor(() => expect(section.querySelectorAll('[data-note]').length).toBeGreaterThan(1));
    expect(within(section).getByText(/6 references and 5 Standing Rules/)).toBeInTheDocument();
    expect(within(section).getByText('Exposure')).toBeInTheDocument();
    const notes = Array.from(section.querySelectorAll<HTMLElement>('[data-note]'));
    await user.click(within(notes[0]).getByRole('button', { name: 'Agree' }));
    await waitFor(() => expect(within(notes[0]).getByText('Agreed')).toBeInTheDocument());
    await user.click(within(notes[1]).getByRole('button', { name: 'Dismiss' }));
    await waitFor(() => expect(within(notes[1]).getByText('Dismissed')).toBeInTheDocument());
    expect(within(notes[2]).getByRole('button', { name: 'Agree' })).toBeInTheDocument();
    expect(within(sheet).getByRole('combobox', { name: 'Status' })).toHaveValue('sent');
  });

  it('a review is disabled on birchfield, with the Guard’s reason', async () => {
    const check = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    let reason = '';
    await check.shots.requestReview('shot-bf-c02').catch((error: GuardError) => {
      reason = error.message;
    });
    expect(reason).not.toBe('');

    await mount({ projectId: 'birchfield', search: '?shot=shot-bf-c02' });
    const sheet = await screen.findByRole('dialog', { name: 'C02' });
    const section = within(sheet).getByRole('region', { name: 'Review' });
    await waitFor(() => expect(within(section).getByRole('button', { name: 'Ask for a review' })).toBeDisabled());
    expect(within(section).getByText(reason)).toBeInTheDocument();
  });

  it('two renders side by side', async () => {
    const { user } = await mount({ search: '?shot=shot-vz-c03' });
    const sheet = await screen.findByRole('dialog', { name: 'C03' });
    const section = within(sheet).getByRole('region', { name: 'Renders' });
    await waitFor(() => expect(section.querySelectorAll('[data-version]')).toHaveLength(3));
    expect(within(section).queryByRole('slider')).toBeNull();
    await user.click(within(section).getByRole('checkbox', { name: 'Side by side: version 3' }));
    await user.click(within(section).getByRole('checkbox', { name: 'Side by side: version 1' }));
    expect(within(section).getByRole('slider', { name: / divider$/ })).toBeInTheDocument();
    expect(within(section).getByText('Version 1 on the left, version 3 on the right.')).toBeInTheDocument();
    await user.click(within(section).getByRole('checkbox', { name: 'Side by side: version 2' }));
    expect(within(section).getByText('Version 1 on the left, version 2 on the right.')).toBeInTheDocument();
  });

  it('an unknown shot says so once and removes itself', async () => {
    await mount({ search: '?shot=shot-nope' });
    await waitFor(() => expect(screen.getByText('That camera is not in this shot book.')).toBeInTheDocument());
    await waitFor(() => expect(screen.getByTestId('search')).toHaveTextContent(/^$/));
  });
});

describe('Shots: set consistency', () => {
  it('the control switches to one row per camera, with the outliers named', async () => {
    const { user, container } = await mount();
    await user.click(screen.getByRole('radio', { name: 'Set consistency' }));
    expect(screen.getByTestId('search')).toHaveTextContent('?set=consistency');
    const table = await screen.findByRole('table', { name: 'Set consistency, one row per camera' });
    expect(within(table).getAllByRole('row')).toHaveLength(11);
    expect(screen.getByText(/^Measured on finished renders, on this workstation\./)).toBeInTheDocument();
    expect(container.querySelector('[data-outlier="C03"]')).toHaveTextContent('Out of line: exposure');
    expect(container.querySelector('[data-outlier="C05"]')).toHaveTextContent('Out of line: contrast');
    expect(container.querySelector('[data-outlier="C07"]')).toHaveTextContent('Out of line: white balance');
    expect(container.querySelectorAll('[data-outlier]')).toHaveLength(3);
    expect(screen.getByTestId('consistency-median')).toHaveTextContent('11.2 EV · 5,550 K · contrast 0.61 · 3 out of line');
    expect(screen.queryByRole('radiogroup', { name: 'Status' })).toBeNull();

    await user.click(screen.getByRole('radio', { name: 'Shot book' }));
    expect(container.querySelectorAll('.shot-card')).toHaveLength(10);
  });

  it('loading, error and empty for the set view', async () => {
    const slow = await mount({ search: '?set=consistency', adjust: (g) => (g.shots.consistency = never) });
    expect(slow.container.querySelector('[data-view="consistency"] [aria-busy="true"]')).not.toBeNull();
    slow.unmount();

    const failing = await mount({ search: '?set=consistency', options: { failAreas: ['shots'] } });
    const view = failing.container.querySelector<HTMLElement>('[data-view="consistency"]')!;
    await waitFor(() => expect(within(view).getByText('This could not be loaded')).toBeInTheDocument());
    expect(within(view).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    failing.unmount();

    const empty = await mount({ projectId: 'cedar', search: '?set=consistency' });
    await waitFor(() => expect(within(empty.container).getByText('Fewer than two cameras have finished renders')).toBeInTheDocument());
  });
});
