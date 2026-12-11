import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../../../App';
import { createSampleGuard, type SampleGuard } from '../../../../guard/sample';

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

async function renderHealth(address = '/projects/veranza/scene', guard: SampleGuard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 })) {
  window.location.hash = `#${address}`;
  const view = render(<App guard={guard} />);
  await waitFor(() => expect(view.container.querySelector('[data-screen="scene"][data-state="ready"]')).not.toBeNull());
  await settle();
  return { guard, ...view };
}

const findingNamed = (title: string | RegExp) => screen.getByRole('listitem', { name: title });

describe('Scene, Health', () => {
  it('loading: a skeleton while the checks load', async () => {
    const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    guard.scene = { ...guard.scene, checks: () => new Promise(() => {}) };
    await renderHealth('/projects/veranza/scene', guard);
    expect(screen.getByText('Loading Scene health')).toBeInTheDocument();
    expect(screen.getByText('Loading Scene health').closest('[aria-busy="true"]')).not.toBeNull();
  });

  it('error: the Guard not answering shows its message and Try again', async () => {
    const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0, failAreas: ['scene'] });
    await renderHealth('/projects/veranza/scene', guard);
    await waitFor(() => expect(screen.getByText('This could not be loaded')).toBeInTheDocument());
    expect(screen.getByText('The Guard did not answer.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('no Attached Scene: cedar says so and Run the check is disabled with the reason', async () => {
    await renderHealth('/projects/cedar/scene');
    expect(await screen.findByText('No Attached Scene yet')).toBeInTheDocument();
    const run = screen.getByRole('button', { name: 'Run the check' });
    expect(run).toBeDisabled();
    expect(run).toHaveAccessibleDescription('This Project has no Attached Scene.');
    expect(screen.getByRole('link', { name: 'Attach an open scene' })).toHaveAttribute('href', '#/projects/cedar/chat?max=attach');
  });

  it('ready: the seeded scene health check shows nine findings in groups, with the summary', async () => {
    await renderHealth();
    expect(await screen.findByText('A check only reads the scene. Each fix is a Change you approve.')).toBeInTheDocument();
    expect(screen.getByTestId('check-summary')).toHaveTextContent('2 problems · 5 warnings · 2 notes · memory estimate 160 GB');
    expect(screen.getAllByRole('listitem').filter((li) => li.hasAttribute('data-finding-id'))).toHaveLength(9);
    expect(screen.getByRole('region', { name: 'Missing files' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Heavy objects' })).toBeInTheDocument();
    const core = findingNamed('Tower_Core_Shell has 2.4 million faces');
    expect(within(core).getByRole('button', { name: 'Make a V-Ray proxy' })).toBeEnabled();
    expect(within(core).getByText('through MaxOptimizer')).toBeInTheDocument();
    const louvres = findingNamed(/canopy louvres are separate copies/);
    expect(within(louvres).getByText(/and 117 more/)).toBeInTheDocument();
  });

  it('a check that has never run says so; running it shows the pre-render banner and six findings', async () => {
    const user = userEvent.setup();
    const { guard } = await renderHealth('/projects/veranza/scene?check=pre-render');
    expect(await screen.findByText('Pre-render has not run on this scene')).toBeInTheDocument();
    const before = (await guard.history.list('veranza', { kinds: ['request'] })).length;
    await user.click(screen.getByRole('button', { name: 'Run the check' }));
    await waitFor(() => expect(screen.getByTestId('pre-render-banner')).toHaveTextContent('Not ready: 1 problem open'));
    expect(screen.getAllByRole('listitem').filter((li) => li.hasAttribute('data-finding-id'))).toHaveLength(6);
    expect((await guard.history.list('veranza', { kinds: ['request'] })).length).toBe(before + 1);
  });

  it('a fix becomes a waiting Change, and the finding follows approve and reverse', async () => {
    const user = userEvent.setup();
    const { guard } = await renderHealth();
    const finding = findingNamed('Terracotta_Ribbed_Red_bump.png is missing');
    await user.click(within(finding).getByRole('button', { name: 'Relink to the copy in the Project folder' }));
    await waitFor(() => expect(within(findingNamed('Terracotta_Ribbed_Red_bump.png is missing')).getByText('Fix waiting for approval')).toBeInTheDocument());
    expect(screen.getByText('The fix is waiting for your approval in Chat.')).toBeInTheDocument();
    const link = within(findingNamed('Terracotta_Ribbed_Red_bump.png is missing')).getByRole('link', { name: 'Review the Change' });
    const changeId = link.getAttribute('href')!.split('change=')[1];
    expect(link).toHaveAttribute('href', `#/projects/veranza/chat?change=${changeId}`);
    expect((await guard.changes.get(changeId)).kind).toBe('relink-paths');

    await act(async () => {
      await guard.decisions.approve(changeId);
    });
    await waitFor(() => expect(within(findingNamed('Terracotta_Ribbed_Red_bump.png is missing')).getByText('Fixed')).toBeInTheDocument());
    expect(within(findingNamed('Terracotta_Ribbed_Red_bump.png is missing')).getByRole('link', { name: 'See the Change that fixed it' })).toBeInTheDocument();

    await act(async () => {
      await guard.decisions.reverse(changeId);
    });
    await waitFor(() =>
      expect(within(findingNamed('Terracotta_Ribbed_Red_bump.png is missing')).getByRole('button', { name: 'Relink to the copy in the Project folder' })).toBeInTheDocument(),
    );
    expect(within(findingNamed('Terracotta_Ribbed_Red_bump.png is missing')).queryByText('Fixed')).toBeNull();
  });

  it("the locked object's fix is refused, with the Guard's reason on screen", async () => {
    const user = userEvent.setup();
    const { guard } = await renderHealth();
    const before = await guard.changes.list('veranza');
    await user.click(within(findingNamed('Tower_Core_Shell has 2.4 million faces')).getByRole('button', { name: 'Make a V-Ray proxy' }));
    const core = findingNamed('Tower_Core_Shell has 2.4 million faces');
    await waitFor(() => expect(within(core).getByText('Refused by the Guard')).toBeInTheDocument());
    expect(within(core).getByText(/Tower_Core_Shell is in the Locked Set/)).toBeInTheDocument();
    expect(await guard.changes.list('veranza')).toHaveLength(before.length);
  });

  it('Ignore needs a note; the note then shows on the finding', async () => {
    const user = userEvent.setup();
    await renderHealth();
    await user.click(within(findingNamed('Light_Facade_Wash_03 is switched off')).getByRole('button', { name: 'Ignore' }));
    const dialog = await screen.findByRole('dialog', { name: 'Ignore this finding?' });
    await user.click(within(dialog).getByRole('button', { name: 'Ignore' }));
    expect(within(dialog).getByText('Write why this finding is ignored.')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Why is it ignored?'), 'Off for the night cameras on purpose.');
    await user.click(within(dialog).getByRole('button', { name: 'Ignore' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Ignore this finding?' })).toBeNull());
    const finding = findingNamed('Light_Facade_Wash_03 is switched off');
    expect(within(finding).getByText('Ignored')).toBeInTheDocument();
    expect(within(finding).getByText('Off for the night cameras on purpose.')).toBeInTheDocument();
    expect(within(finding).queryByRole('button', { name: 'Ignore' })).toBeNull();
  });

  it('the pre-render banner turns to Ready to render once its problem is ignored', async () => {
    const user = userEvent.setup();
    const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    await guard.scene.runCheck('veranza', 'pre-render');
    await renderHealth('/projects/veranza/scene?check=pre-render', guard);
    await waitFor(() => expect(screen.getByTestId('pre-render-banner')).toHaveTextContent('Not ready: 1 problem open'));
    await user.click(within(findingNamed("The output folder is the previous version's")).getByRole('button', { name: 'Ignore' }));
    const dialog = await screen.findByRole('dialog', { name: 'Ignore this finding?' });
    await user.type(within(dialog).getByLabelText('Why is it ignored?'), 'The v13 folder is cleared first.');
    await user.click(within(dialog).getByRole('button', { name: 'Ignore' }));
    await waitFor(() => expect(screen.getByTestId('pre-render-banner')).toHaveTextContent('Ready to render'));
  });

  it('Studio standards links to the list in Settings', async () => {
    await renderHealth('/projects/veranza/scene?check=standards');
    expect(await screen.findByText('Studio standards has not run on this scene')).toBeInTheDocument();
    const line = screen.getByText(/The standards are listed in/).closest('p')!;
    expect(within(line).getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '#/settings');
  });

  it('the check control is held in ?check=, and scene health leaves it out of the address', async () => {
    const user = userEvent.setup();
    await renderHealth();
    await user.click(screen.getByRole('radio', { name: 'Pre-render' }));
    await waitFor(() => expect(window.location.hash).toBe('#/projects/veranza/scene?check=pre-render'));
    await user.click(screen.getByRole('radio', { name: 'Scene health' }));
    await waitFor(() => expect(window.location.hash).toBe('#/projects/veranza/scene'));
  });

  it('3ds Max busy on alder disables Run the check with the reason', async () => {
    await renderHealth('/projects/alder/scene');
    const run = await screen.findByRole('button', { name: 'Run the check' });
    await waitFor(() => expect(run).toBeDisabled());
    expect(run).toHaveAccessibleDescription('3ds Max is busy. Sthyra OS never interrupts it.');
  });
});
