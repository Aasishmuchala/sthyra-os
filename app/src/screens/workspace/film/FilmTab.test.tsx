import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../../App';
import { createSampleGuard } from '../../../guard/sample';
import type { SampleGuardOptions } from '../../../guard/client';

const CONCEPT_REASON = 'A Concept can never be delivered to a client.';

async function mount(hash: string, options: SampleGuardOptions = {}) {
  window.location.hash = `#${hash}`;
  const user = userEvent.setup();
  const view = render(<App guard={createSampleGuard({ latencyMs: 0, applyStepMs: 0, ...options })} />);
  await waitFor(() => expect(view.container.querySelector('[data-screen="film"][data-state="ready"]')).not.toBeNull(), { timeout: 3000 });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  return { user, ...view };
}

const section = (name: string) => document.querySelector<HTMLElement>(`[data-section="${name}"]`)!;

describe('Film tab', () => {
  it('has four sections in order', async () => {
    await mount('/projects/veranza/film');
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(['Separate apps', 'Clips', 'Storyboard', 'Camera path checks']);
  });

  it('opens PLATE with the Project loaded and records the time', async () => {
    const { user } = await mount('/projects/veranza/film');
    const plate = section('apps').querySelector<HTMLElement>('[data-app="plate"]')!;
    expect(within(plate).getByText('Found on this workstation')).toBeInTheDocument();
    await user.click(within(plate).getByRole('button', { name: 'Open with Trifecta Veranza loaded' }));
    expect(await screen.findByText('Recorded: PLATE opened with Trifecta Veranza loaded. On sample data nothing opens.')).toBeInTheDocument();
    await waitFor(() => expect(within(plate).getByText('just now')).toBeInTheDocument());
  });

  it('MaxFarm is not found: the button is disabled with the reason, and its note is shown', async () => {
    await mount('/projects/veranza/film');
    const maxfarm = section('apps').querySelector<HTMLElement>('[data-app="maxfarm"]')!;
    expect(within(maxfarm).getByRole('button', { name: 'Open with Trifecta Veranza loaded' })).toBeDisabled();
    expect(within(maxfarm).getByText('MaxFarm was not found on this workstation.')).toBeInTheDocument();
    expect(within(maxfarm).getByText('Its code is not yet recovered.')).toBeInTheDocument();
    expect(within(maxfarm).getByText('Not found on this workstation')).toBeInTheDocument();
  });

  it('a Concept clip is veiled and cannot be sent; a Finish clip can', async () => {
    const { user } = await mount('/projects/veranza/film');
    const concept = section('clips').querySelector<HTMLElement>('[data-clip="clip-vz-03"]')!;
    expect(within(concept).getByRole('button', { name: 'Send to client' })).toBeDisabled();
    expect(within(concept).getByText(CONCEPT_REASON)).toBeInTheDocument();
    expect(within(concept).getByText('Watermarked')).toBeInTheDocument();
    expect(concept.querySelector('[data-testid="concept-veil"]')).not.toBeNull();

    const finish = section('clips').querySelector<HTMLElement>('[data-clip="clip-vz-01"]')!;
    await user.click(within(finish).getByRole('button', { name: 'Send to client' }));
    await waitFor(() => expect(within(finish).queryByRole('button', { name: 'Send to client' })).toBeNull());
    expect(within(finish).getByText(/^Sent/)).toBeInTheDocument();
    expect(within(section('clips')).getByText('A Finish clip can go to a client. A Concept clip is watermarked and never does.')).toBeInTheDocument();
  });

  it('a clip opens its sheet with the note of how it was made', async () => {
    const { user } = await mount('/projects/veranza/film');
    await user.click(screen.getByRole('button', { name: 'Orbit of the tower A crown' }));
    const sheet = await screen.findByRole('dialog', { name: 'Orbit of the tower A crown' });
    expect(window.location.hash).toContain('clip=clip-vz-03');
    expect(within(sheet).getByText('Instruction')).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Send to client' })).toBeDisabled();
  });

  it('an unknown clip in the address toasts and removes the parameter', async () => {
    await mount('/projects/veranza/film?clip=clip-none');
    expect(await screen.findByText('That clip is not in this Project.')).toBeInTheDocument();
    await waitFor(() => expect(window.location.hash).not.toContain('clip='));
  });

  it('moves a storyboard shot up, and shows the total length', async () => {
    const { user } = await mount('/projects/veranza/film');
    const list = within(section('storyboard')).getByRole('list');
    const shotIds = () => Array.from(list.querySelectorAll('[data-shot]')).map((li) => li.getAttribute('data-shot'));
    expect(shotIds()[0]).toBe('sb-vz-1');
    expect(within(section('storyboard')).getByTestId('storyboard-total')).toHaveTextContent('Total 0:48');
    const first = list.querySelector<HTMLElement>('[data-shot="sb-vz-1"]')!;
    expect(within(first).getByRole('button', { name: 'Move up' })).toBeDisabled();
    expect(within(first).getByRole('button', { name: 'Move up' })).toHaveAccessibleDescription('Already the first shot.');
    const second = list.querySelector<HTMLElement>('[data-shot="sb-vz-2"]')!;
    await user.click(within(second).getByRole('button', { name: 'Move up' }));
    await waitFor(() => expect(shotIds().slice(0, 2)).toEqual(['sb-vz-2', 'sb-vz-1']));
    expect(within(list.querySelector<HTMLElement>('[data-shot="sb-vz-2"]')!).getByText('1')).toBeInTheDocument();
  });

  it('lists the camera path checks with their findings', async () => {
    await mount('/projects/veranza/film');
    const checks = section('path-checks');
    const c07 = checks.querySelector<HTMLElement>('[data-camera="C07"]')!;
    expect(within(c07).getByText('2 findings')).toBeInTheDocument();
    expect(within(c07).getByText('Clipping')).toBeInTheDocument();
    expect(within(c07).getByText('Frame 212')).toBeInTheDocument();
    expect(within(checks.querySelector<HTMLElement>('[data-camera="C04"]')!).getByText('No findings')).toBeInTheDocument();
  });

  it('cedar shows an empty state in clips, storyboard and path checks', async () => {
    await mount('/projects/cedar/film');
    expect(within(section('clips')).getByText('No clips yet')).toBeInTheDocument();
    expect(within(section('storyboard')).getByText('No storyboard yet')).toBeInTheDocument();
    expect(within(section('path-checks')).getByText('No animated cameras')).toBeInTheDocument();
    expect(within(section('apps')).getAllByRole('button', { name: 'Open with Cedar Row loaded' }).length).toBe(4);
  });

  it('on birchfield the Clips section carries the NDA notice Pictures uses', async () => {
    await mount('/projects/birchfield/film');
    expect(
      within(section('clips')).getByText(
        'Finish and Concept pictures are off on an NDA Project. They need an outside Connector, and no picture leaves the studio.',
      ),
    ).toBeInTheDocument();
    expect(section('clips').querySelectorAll('[data-clip]')).toHaveLength(0);
  });

  it('shows the screen skeleton until the four sections have answered', async () => {
    window.location.hash = '#/projects/veranza/film';
    // The Project loads; one section of the film area never answers.
    const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    guard.film.pathChecks = () => new Promise<never>(() => {});
    const view = render(<App guard={guard} />);
    await waitFor(() => expect(view.container.querySelector('[data-screen="film"][data-state="loading"]')).not.toBeNull(), { timeout: 3000 });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    const main = view.container.querySelector('[data-screen="film"]')!;
    expect(main).toHaveAttribute('aria-busy', 'true');
    expect(main.querySelector('[data-section]')).toBeNull();
  });

  it('each section shows the Guard message and Try again when the film area does not answer', async () => {
    await mount('/projects/veranza/film', { failAreas: ['film'] });
    for (const name of ['apps', 'clips', 'storyboard', 'path-checks']) {
      await within(section(name)).findByText('This could not be loaded');
      expect(within(section(name)).getByText('The Guard did not answer.')).toBeInTheDocument();
      expect(within(section(name)).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    }
  });

  it('the clip sheet opens from the address at once and holds a skeleton until the clips answer', async () => {
    window.location.hash = '#/projects/veranza/film?clip=clip-vz-03';
    const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    guard.film.clips = () => new Promise<never>(() => {});
    render(<App guard={guard} />);
    const sheet = await screen.findByRole('dialog', { name: 'Clip' }, { timeout: 3000 });
    expect(sheet.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(within(sheet).getByText('Loading the clip')).toBeInTheDocument();
  });

  it('the clip sheet shows the Guard message and Try again when the film area does not answer', async () => {
    await mount('/projects/veranza/film?clip=clip-vz-03', { failAreas: ['film'] });
    const sheet = await screen.findByRole('dialog', { name: 'Clip' });
    expect(await within(sheet).findByText('This could not be loaded')).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
