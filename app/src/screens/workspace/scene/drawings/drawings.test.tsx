import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../../../App';
import { createSampleGuard, type SampleGuard } from '../../../../guard/sample';

const G3 =
  'Drawing revision intake waits on a one-day test of scripted DWG import on the workstation. Nothing in the model changes until you decide.';

async function renderDrawings(projectId = 'veranza', guard: SampleGuard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 })) {
  window.location.hash = `#/projects/${projectId}/scene?view=drawings`;
  const view = render(<App guard={guard} />);
  await waitFor(() => expect(view.container.querySelector('[data-screen="scene"][data-state="ready"]')).not.toBeNull());
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  return { guard, ...view };
}

describe('Scene, Drawings', () => {
  it('loading: the sentence, then a skeleton while revisions load', async () => {
    const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    guard.scene = { ...guard.scene, drawings: () => new Promise(() => {}) };
    await renderDrawings('veranza', guard);
    expect(screen.getByText(G3)).toBeInTheDocument();
    expect(screen.getByText('Loading drawing revisions').closest('[aria-busy="true"]')).not.toBeNull();
  });

  it('error: the Guard not answering shows its message and Try again', async () => {
    await renderDrawings('veranza', createSampleGuard({ latencyMs: 0, applyStepMs: 0, failAreas: ['scene'] }));
    await waitFor(() => expect(screen.getByText('This could not be loaded')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('empty: a Project with no revisions says what will appear', async () => {
    await renderDrawings('alder');
    expect(await screen.findByText('No drawing revisions yet')).toBeInTheDocument();
    expect(screen.getByText(G3)).toBeInTheDocument();
  });

  it('a revision that waits for the workstation test shows no differences (cedar, no Attached Scene)', async () => {
    await renderDrawings('cedar');
    const revision = await screen.findByRole('region', { name: 'CR-110_Rev_A.dwg' });
    expect(within(revision).getByText('Waits for the workstation test')).toBeInTheDocument();
    expect(within(revision).getByText('Not compared yet. It waits on the one-day test named above.')).toBeInTheDocument();
    expect(within(revision).queryAllByRole('listitem')).toHaveLength(0);
  });

  it('ready: the sentence at the top, each revision with its differences and the lock mark', async () => {
    await renderDrawings();
    expect(await screen.findByText(G3)).toBeInTheDocument();
    const revD = screen.getByRole('region', { name: 'A-201_Rev_D.dwg' });
    expect(within(revD).getByText('4 differences, 2 on locked objects')).toBeInTheDocument();
    const wall = within(revD).getByRole('listitem', { name: 'Podium_Wall_East' });
    expect(within(wall).getByRole('img', { name: 'In the Locked Set' })).toBeInTheDocument();
    expect(within(wall).getByText(/300 mm east/)).toBeInTheDocument();
    const fascia = within(revD).getByRole('listitem', { name: 'Canopy_Fascia_03' });
    expect(within(fascia).queryByRole('img', { name: 'In the Locked Set' })).toBeNull();
  });

  it("a difference's state is set by the person and only that difference changes; no Change is made", async () => {
    const user = userEvent.setup();
    const { guard } = await renderDrawings();
    const before = await guard.changes.list('veranza');
    const revD = await screen.findByRole('region', { name: 'A-201_Rev_D.dwg' });
    const wall = within(revD).getByRole('listitem', { name: 'Podium_Wall_East' });
    await user.click(within(wall).getByRole('radio', { name: 'Noted' }));
    await waitFor(() =>
      expect(within(within(revD).getByRole('listitem', { name: 'Podium_Wall_East' })).getByRole('radio', { name: 'Noted' })).toHaveAttribute('aria-checked', 'true'),
    );
    const fascia = within(revD).getByRole('listitem', { name: 'Canopy_Fascia_03' });
    expect(within(fascia).getByRole('radio', { name: 'Open' })).toHaveAttribute('aria-checked', 'true');
    expect(await guard.changes.list('veranza')).toHaveLength(before.length);
  });

  it('Take to Chat carries the difference in words to the composer', async () => {
    await renderDrawings();
    const revD = await screen.findByRole('region', { name: 'A-201_Rev_D.dwg' });
    const wall = within(revD).getByRole('listitem', { name: 'Podium_Wall_East' });
    const href = within(wall).getByRole('link', { name: 'Take to Chat' }).getAttribute('href')!;
    expect(href.startsWith('#/projects/veranza/chat?draft=')).toBe(true);
    const draft = decodeURIComponent(href.split('draft=')[1]);
    expect(draft).toContain('A-201_Rev_D.dwg shows Podium_Wall_East: moved, 300 mm east.');
    expect(draft).toContain('Locked Set');
  });
});
