import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../../App';
import { createSampleGuard, type SampleGuard } from '../../../guard/sample';

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

async function renderEditor(address = '/projects/veranza/rules?locked-set=edit', guard: SampleGuard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 })) {
  window.location.hash = `#${address}`;
  const view = render(<App guard={guard} />);
  await waitFor(() => expect(view.container.querySelector('[data-screen="rules"][data-state="ready"]')).not.toBeNull());
  await settle();
  const editor = await screen.findByRole('dialog', { name: 'Edit the Locked Set' });
  return { guard, editor, ...view };
}

async function ready(editor: HTMLElement) {
  await waitFor(() => expect(within(editor).getByTestId('pager')).toBeInTheDocument());
}

const count = (editor: HTMLElement) => within(editor).getByTestId('editor-locked-count');
const pager = (editor: HTMLElement) => within(editor).getByTestId('pager');

// Many clicks over a 4,812-object table: give each test room when the whole suite runs at once.
describe('The Locked Set editor', () => {
  it('opens from the Rules tab with Edit the Locked Set, and closes back', async () => {
    const user = userEvent.setup();
    window.location.hash = '#/projects/veranza/rules';
    const view = render(<App guard={createSampleGuard({ latencyMs: 0, applyStepMs: 0 })} />);
    await waitFor(() => expect(view.container.querySelector('[data-screen="rules"][data-state="ready"]')).not.toBeNull());
    await user.click(screen.getByRole('button', { name: 'Edit the Locked Set' }));
    const editor = await screen.findByRole('dialog', { name: 'Edit the Locked Set' });
    expect(window.location.hash).toContain('locked-set=edit');
    await ready(editor);
    await user.click(within(editor).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(window.location.hash).not.toContain('locked-set');
  });

  it('loading: a skeleton while the objects load', async () => {
    const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    guard.scene = { ...guard.scene, objects: () => new Promise(() => {}) };
    const { editor } = await renderEditor(undefined, guard);
    expect(within(editor).getByText("Loading the scene's objects").closest('[aria-busy="true"]')).not.toBeNull();
  });

  it('error: the Guard not answering shows its message and Try again', async () => {
    const { editor } = await renderEditor(undefined, createSampleGuard({ latencyMs: 0, applyStepMs: 0, failAreas: ['scene'] }));
    await waitFor(() => expect(within(editor).getByText('This could not be loaded')).toBeInTheDocument());
    expect(within(editor).getByText('The Guard did not answer.')).toBeInTheDocument();
    expect(within(editor).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('no Attached Scene: cedar says so', async () => {
    const { editor } = await renderEditor('/projects/cedar/rules?locked-set=edit');
    expect(await within(editor).findByText('No Attached Scene yet')).toBeInTheDocument();
  });

  it('ready: the count, the line, the layers, and the first page of 50', async () => {
    const { editor } = await renderEditor();
    await ready(editor);
    expect(count(editor)).toHaveTextContent('312 locked of 4,812 objects');
    expect(within(editor).getByText('Only a person locks or unlocks. The AI may propose.')).toBeInTheDocument();
    expect(pager(editor)).toHaveTextContent('Showing 1 to 50 of 4,812');
    expect(within(editor).getByRole('table').querySelectorAll('tbody tr[data-row-key]')).toHaveLength(50);
    expect(within(editor).getByRole('region', { name: /^Layers/ })).toBeInTheDocument();
  });

  it('paging: Next and Previous', async () => {
    const user = userEvent.setup();
    const { editor } = await renderEditor();
    await ready(editor);
    expect(within(editor).getByRole('button', { name: 'Previous' })).toBeDisabled();
    await user.click(within(editor).getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(pager(editor)).toHaveTextContent('Showing 51 to 100 of 4,812'));
    await user.click(within(editor).getByRole('button', { name: 'Previous' }));
    await waitFor(() => expect(pager(editor)).toHaveTextContent('Showing 1 to 50 of 4,812'));
  });

  it('search and the locked filter', async () => {
    const user = userEvent.setup();
    const { editor } = await renderEditor();
    await ready(editor);
    await user.type(within(editor).getByRole('searchbox', { name: 'Search objects' }), 'podium_wall_east');
    await waitFor(() => expect(pager(editor)).toHaveTextContent('Showing 1 to 1 of 1'));
    expect(within(editor).getByText('Podium_Wall_East')).toBeInTheDocument();
    await user.clear(within(editor).getByRole('searchbox', { name: 'Search objects' }));
    await user.click(within(editor).getByRole('radio', { name: 'Locked' }));
    await waitFor(() => expect(pager(editor)).toHaveTextContent('Showing 1 to 50 of 312'));
  });

  it('lock three ticked rows, then unlock them with the confirmation the Rules tab uses', async () => {
    const user = userEvent.setup();
    const { editor } = await renderEditor();
    await ready(editor);
    for (const name of ['Facade_Cladding_West_T1', 'Facade_Cladding_West_T2', 'Facade_Cladding_West_Return']) {
      await user.click(within(editor).getByRole('checkbox', { name: `Tick ${name}` }));
    }
    await user.click(within(editor).getByRole('button', { name: 'Lock 3' }));
    await waitFor(() => expect(count(editor)).toHaveTextContent('315 locked'));
    expect(await screen.findByText('3 objects added to the Locked Set.')).toBeInTheDocument();

    for (const name of ['Facade_Cladding_West_T1', 'Facade_Cladding_West_T2', 'Facade_Cladding_West_Return']) {
      await user.click(within(editor).getByRole('checkbox', { name: `Tick ${name}` }));
    }
    await user.click(within(editor).getByRole('button', { name: 'Unlock 3' }));
    const dialog = await screen.findByRole('dialog', { name: 'Unlock 3 objects?' });
    expect(within(dialog).getByText('The AI will then be able to ask to move, reshape or remove them.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Unlock' }));
    await waitFor(() => expect(count(editor)).toHaveTextContent('312 locked'));
  });

  it('lock a layer: ARCH_Canopy adds its unlocked objects', async () => {
    const user = userEvent.setup();
    const { guard, editor } = await renderEditor();
    await ready(editor);
    const before = (await guard.scene.objects('veranza')).layers.find((l) => l.name === 'ARCH_Canopy')!;
    await user.click(within(editor).getByRole('button', { name: 'Lock this layer: ARCH_Canopy' }));
    await waitFor(() => expect(count(editor)).toHaveTextContent(`${312 + before.total - before.locked} locked`));
    const layer = within(editor).getByRole('region', { name: /^Layers/ }).querySelector('[data-layer="ARCH_Canopy"]') as HTMLElement;
    expect(within(layer).getByText('All locked')).toBeInTheDocument();
  });

  it('lock the selection: the three objects selected in 3ds Max', async () => {
    const user = userEvent.setup();
    const { editor } = await renderEditor();
    await ready(editor);
    await user.click(within(editor).getByRole('button', { name: 'Lock the selection (3)' }));
    await waitFor(() => expect(count(editor)).toHaveTextContent('315 locked'));
  });

  it('check now: unchanged; then a disturbed object differs until the present state is taken as locked', async () => {
    const user = userEvent.setup();
    const { guard, editor } = await renderEditor();
    await ready(editor);
    await user.click(within(editor).getByRole('button', { name: 'Check now' }));
    expect(await within(editor).findByText('Unchanged. 312 objects checked in 3.1 s.')).toBeInTheDocument();

    await act(async () => {
      await guard.demo.disturbLockedObject('veranza');
    });
    await user.click(within(editor).getByRole('button', { name: 'Check now' }));
    const result = await within(editor).findByTestId('locked-set-check');
    await waitFor(() => expect(result).toHaveTextContent('The Locked Set differs: 1 object'));
    expect(within(result).getByText('Podium_Wall_East')).toBeInTheDocument();
    expect(within(result).getByRole('link', { name: 'Recovery Points' })).toHaveAttribute('href', '#/projects/veranza/scene?view=recovery');

    await user.click(within(result).getByRole('button', { name: 'Take the present state as locked' }));
    const dialog = await screen.findByRole('dialog', { name: 'Take the present state as locked?' });
    await user.click(within(dialog).getByRole('button', { name: 'Take it as locked' }));
    expect(await within(editor).findByText('Unchanged. 312 objects checked in 3.1 s.')).toBeInTheDocument();
    expect((await guard.history.list('veranza', { kinds: ['locked-set'] }))[0].summary).toContain('as the locked state');
  });

  it('check now is disabled on busy alder, with the reason', async () => {
    const { editor } = await renderEditor('/projects/alder/rules?locked-set=edit');
    await ready(editor);
    const check = within(editor).getByRole('button', { name: 'Check now' });
    await waitFor(() => expect(check).toHaveAccessibleDescription('3ds Max is busy. Sthyra OS never interrupts it.'));
    expect(check).toBeDisabled();
  });

  it('a small sample scene says it lists only part of the scene', async () => {
    const { editor } = await renderEditor('/projects/birchfield/rules?locked-set=edit');
    await ready(editor);
    expect(within(editor).getByText(/^The sample scene lists \d+ of [\d,]+ objects\.$/)).toBeInTheDocument();
  });
});
