import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../../../App';
import { createSampleGuard, type SampleGuard } from '../../../../guard/sample';

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

async function renderVersions(address = '/projects/veranza/scene?view=versions', guard: SampleGuard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 })) {
  window.location.hash = `#${address}`;
  const view = render(<App guard={guard} />);
  await waitFor(() => expect(view.container.querySelector('[data-screen="scene"][data-state="ready"]')).not.toBeNull());
  await settle();
  return { guard, ...view };
}

const versionRows = () => screen.getByRole('table').querySelectorAll('tbody tr[data-row-key]');

describe('Scene, Versions', () => {
  it('loading: a skeleton while the versions load', async () => {
    const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    guard.scene = { ...guard.scene, versions: () => new Promise(() => {}) };
    await renderVersions(undefined, guard);
    expect(screen.getByText('Loading versions').closest('[aria-busy="true"]')).not.toBeNull();
  });

  it('error: the Guard not answering shows its message and Try again', async () => {
    await renderVersions(undefined, createSampleGuard({ latencyMs: 0, applyStepMs: 0, failAreas: ['scene'] }));
    await waitFor(() => expect(screen.getByText('This could not be loaded')).toBeInTheDocument());
    expect(screen.getByText('The Guard did not answer.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('no Attached Scene: cedar lists its one version and Save is disabled with the reason', async () => {
    await renderVersions('/projects/cedar/scene?view=versions');
    await waitFor(() => expect(versionRows()).toHaveLength(1));
    expect(screen.getByText('Cedar_Row_Massing_v02.max')).toBeInTheDocument();
    expect(screen.queryByText('Attached')).toBeNull();
    const save = screen.getByRole('button', { name: 'Save as a new version' });
    expect(save).toBeDisabled();
    expect(save).toHaveAccessibleDescription('This Project has no Attached Scene.');
  });

  it('empty: a new Project has no versions yet', async () => {
    const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    const project = await guard.projects.create({ name: 'Elm Yard', setting: 'cloud-allowed', capCents: 5000, folder: 'P:\\Projects\\2026\\Elm Yard' });
    await renderVersions(`/projects/${project.id}/scene?view=versions`, guard);
    expect(await screen.findByText('No versions yet')).toBeInTheDocument();
  });

  it('ready: five versions newest first, v14 attached, and the line about never saving over', async () => {
    await renderVersions();
    expect(screen.getByText('Always a new numbered file. Sthyra OS never saves over a scene.')).toBeInTheDocument();
    await waitFor(() => expect(versionRows()).toHaveLength(5));
    const rows = [...versionRows()];
    expect(within(rows[0] as HTMLElement).getByText('v14')).toBeInTheDocument();
    expect(within(rows[0] as HTMLElement).getByText('Attached')).toBeInTheDocument();
    expect(within(rows[4] as HTMLElement).getByText('v10')).toBeInTheDocument();
  });

  it('save a version: v15 with its note becomes the attached one', async () => {
    const user = userEvent.setup();
    const { guard } = await renderVersions();
    await user.click(screen.getByRole('button', { name: 'Save as a new version' }));
    const dialog = await screen.findByRole('dialog', { name: 'Save as a new version' });
    expect(within(dialog).getByText('Always a new numbered file. Sthyra OS never saves over a scene.')).toBeInTheDocument();
    await user.type(within(dialog).getByRole('textbox', { name: 'Note (optional)' }), 'before the canopy change');
    await user.click(within(dialog).getByRole('button', { name: 'Save the new version' }));
    expect(await screen.findByText('Saved Veranza_Tower_A_v15.max. It is now the Attached Scene.')).toBeInTheDocument();
    await waitFor(() => expect(versionRows()).toHaveLength(6));
    const first = versionRows()[0] as HTMLElement;
    expect(within(first).getByText('v15')).toBeInTheDocument();
    expect(within(first).getByText('Attached')).toBeInTheDocument();
    expect(within(first).getByText('before the canopy change')).toBeInTheDocument();
    expect((await guard.projects.get('veranza')).attachedScene?.fileName).toBe('Veranza_Tower_A_v15.max');
  });

  it('save is disabled on busy alder, with the reason', async () => {
    await renderVersions('/projects/alder/scene?view=versions');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save as a new version' })).toHaveAccessibleDescription('3ds Max is busy. Sthyra OS never interrupts it.'));
    expect(screen.getByRole('button', { name: 'Save as a new version' })).toBeDisabled();
  });

  it('tick two and What changed: rows grouped by kind, locked marked, Changes linked', async () => {
    const user = userEvent.setup();
    await renderVersions();
    await waitFor(() => expect(versionRows()).toHaveLength(5));
    const what = screen.getByRole('button', { name: 'What changed' });
    expect(what).toBeDisabled();
    expect(what).toHaveAccessibleDescription('Tick two versions.');
    await user.click(screen.getByRole('checkbox', { name: 'Choose v14' }));
    await user.click(screen.getByRole('checkbox', { name: 'Choose v12' }));
    await user.click(screen.getByRole('button', { name: 'What changed' }));
    const sheet = await screen.findByRole('dialog', { name: 'v12 to v14' });
    expect(window.location.hash).toContain('from=ver-veranza-12');
    expect(window.location.hash).toContain('to=ver-veranza-14');
    expect(within(sheet).getByTestId('compare-summary')).toHaveTextContent('7 differences · 5 made by a Change in Sthyra OS · no locked object');
    const moved = within(sheet).getByRole('region', { name: 'Moved' });
    expect(within(moved).getAllByRole('listitem')).toHaveLength(2);
    const material = within(sheet).getByRole('region', { name: 'Material' });
    expect(within(material).getByRole('link', { name: 'chg-0139' })).toHaveAttribute('href', '#/projects/veranza/chat?change=chg-0139');
    expect(within(sheet).getByRole('region', { name: 'Set aside' })).toBeInTheDocument();
  });

  it('a locked object is marked in what changed', async () => {
    await renderVersions('/projects/veranza/scene?view=versions&from=ver-veranza-11&to=ver-veranza-12');
    const sheet = await screen.findByRole('dialog', { name: 'v11 to v12' });
    const row = within(sheet).getByText('Podium_Wall_East').closest('li')!;
    expect(within(row).getByText('Locked')).toBeInTheDocument();
    expect(within(row).getByText('Not by Sthyra OS')).toBeInTheDocument();
  });

  it('two versions with nothing different say so', async () => {
    await renderVersions('/projects/birchfield/scene?view=versions&from=ver-birchfield-21&to=ver-birchfield-22');
    const sheet = await screen.findByRole('dialog', { name: 'v21 to v22' });
    expect(within(sheet).getByText('Nothing differs between these two versions.')).toBeInTheDocument();
  });

  it('an unknown version toasts once and removes the parameters', async () => {
    await renderVersions('/projects/veranza/scene?view=versions&from=ver-none&to=ver-veranza-14');
    expect(await screen.findByText('That version is not in this Project.')).toBeInTheDocument();
    await waitFor(() => expect(window.location.hash).not.toContain('from='));
    expect(window.location.hash).toContain('view=versions');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
