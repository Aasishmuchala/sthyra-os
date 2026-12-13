import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../../../App';
import { createSampleGuard, type SampleGuard } from '../../../../guard/sample';

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

async function renderRecovery(address = '/projects/veranza/scene?view=recovery', guard: SampleGuard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 })) {
  window.location.hash = `#${address}`;
  const view = render(<App guard={guard} />);
  await waitFor(() => expect(view.container.querySelector('[data-screen="scene"][data-state="ready"]')).not.toBeNull());
  await settle();
  return { guard, ...view };
}

const pointRows = () => [...screen.getByRole('table').querySelectorAll('tbody tr[data-row-key]')] as HTMLElement[];

async function material(guard: SampleGuard, name: string) {
  const page = await guard.scene.objects('veranza', { text: name });
  return page.rows.find((r) => r.name === name)?.material;
}

describe('Scene, Recovery Points', () => {
  it('loading: a skeleton while the Recovery Points load', async () => {
    const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    guard.recovery = { ...guard.recovery, list: () => new Promise(() => {}) };
    await renderRecovery(undefined, guard);
    expect(screen.getByText('Loading Recovery Points').closest('[aria-busy="true"]')).not.toBeNull();
  });

  it('error: the Guard not answering shows its message and Try again', async () => {
    await renderRecovery(undefined, createSampleGuard({ latencyMs: 0, applyStepMs: 0, failAreas: ['recovery'] }));
    await waitFor(() => expect(screen.getByText('This could not be loaded')).toBeInTheDocument());
    expect(screen.getByText('The Guard did not answer.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('no Attached Scene: cedar has none, says why, and Take is disabled with the reason', async () => {
    await renderRecovery('/projects/cedar/scene?view=recovery');
    expect(await screen.findByText('No Attached Scene yet')).toBeInTheDocument();
    const take = screen.getByRole('button', { name: 'Take a Recovery Point' });
    expect(take).toBeDisabled();
    expect(take).toHaveAccessibleDescription('This Project has no Attached Scene.');
  });

  it('ready: three points newest first, with why, how and the Change', async () => {
    await renderRecovery();
    expect(screen.getByText('The last five are kept beside the scene, in _sthyra_recovery.')).toBeInTheDocument();
    await waitFor(() => expect(pointRows()).toHaveLength(3));
    const [newest, , oldest] = pointRows();
    expect(within(newest).getByText('Start of the session')).toBeInTheDocument();
    expect(within(newest).getByText('Veranza_Tower_A_v14_recovery_09.max')).toBeInTheDocument();
    expect(within(newest).getByText('Copied from the saved file')).toBeInTheDocument();
    expect(within(oldest).getByText('Before a Free Script')).toBeInTheDocument();
    expect(within(oldest).getByRole('link', { name: 'chg-0128' })).toHaveAttribute('href', '#/projects/veranza/chat?change=chg-0128');
  });

  it('take a sixth point and still see five', async () => {
    const user = userEvent.setup();
    const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    await guard.recovery.take('veranza');
    await guard.recovery.take('veranza');
    await renderRecovery(undefined, guard);
    await waitFor(() => expect(pointRows()).toHaveLength(5));
    await user.click(screen.getByRole('button', { name: 'Take a Recovery Point' }));
    expect(await screen.findByText(/^Recovery Point taken: /)).toBeInTheDocument();
    await waitFor(() => expect(within(pointRows()[0]).getByText('Taken by a person')).toBeInTheDocument());
    expect(pointRows()).toHaveLength(5);
    expect(screen.queryByText('Before a Free Script')).toBeNull();
  });

  it('restore: the button waits for the box; the dialog names chg-0147; restoring brings back the old materials', async () => {
    const user = userEvent.setup();
    const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    await guard.decisions.approve('chg-0147');
    await guard.decisions.keep('chg-0147');
    expect(await material(guard, 'Facade_Cladding_West_T1')).toBe('Travertine_Veranza_01');
    await renderRecovery(undefined, guard);
    await waitFor(() => expect(pointRows()).toHaveLength(3));
    await user.click(within(pointRows()[0]).getByRole('button', { name: 'Restore Veranza_Tower_A_v14_recovery_09.max' }));

    const dialog = await screen.findByRole('dialog', { name: 'Restore Veranza_Tower_A_v14_recovery_09.max?' });
    expect(window.location.hash).toContain('restore=rp-0073');
    const discards = within(dialog).getByRole('region', { name: 'What restoring discards' });
    expect(within(discards).getByRole('link', { name: 'chg-0147' })).toBeInTheDocument();
    expect(within(discards).getByText('Assign Travertine_Veranza_01 to 3 objects')).toBeInTheDocument();
    expect(within(discards).getByText(/^Anything done in 3ds Max since .*, by a person or by Sthyra OS, is discarded\.$/)).toBeInTheDocument();
    expect(within(discards).getByText('No Standing Approvals are dropped.')).toBeInTheDocument();
    expect(within(discards).getByText('A Recovery Point of the scene as it is now is taken first.')).toBeInTheDocument();

    const button = () => within(dialog).getByRole('button', { name: 'Restore this Recovery Point' });
    expect(button()).toBeDisabled();
    expect(button()).toHaveAccessibleDescription('Tick the box above first.');
    await user.click(within(dialog).getByRole('checkbox', { name: 'I have read what will be discarded' }));
    expect(button()).toBeEnabled();
    await user.click(button());

    expect(await screen.findByText('Restored Veranza_Tower_A_v14_recovery_09.max. 1 Change is no longer in the scene.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(within(pointRows()[0]).getByText('Before a restore')).toBeInTheDocument());
    expect(window.location.hash).not.toContain('restore=');
    expect(await material(guard, 'Facade_Cladding_West_T1')).toBe('Terracotta_Ribbed_Red');
    expect((await guard.changes.get('chg-0147')).reversedVia).toBe('recovery-point');
  });

  it('restore with nothing since: "No Change by Sthyra OS since then."', async () => {
    await renderRecovery('/projects/veranza/scene?view=recovery&restore=rp-0073');
    const dialog = await screen.findByRole('dialog', { name: 'Restore Veranza_Tower_A_v14_recovery_09.max?' });
    expect(await within(dialog).findByText('No Change by Sthyra OS since then.')).toBeInTheDocument();
  });

  it('restore is disabled on busy alder with the reason, even with the box ticked', async () => {
    const user = userEvent.setup();
    await renderRecovery('/projects/alder/scene?view=recovery&restore=rp-0021');
    const dialog = await screen.findByRole('dialog', { name: 'Restore Alder_Court_Block_B_v07_recovery_04.max?' });
    await user.click(within(dialog).getByRole('checkbox', { name: 'I have read what will be discarded' }));
    const button = within(dialog).getByRole('button', { name: 'Restore this Recovery Point' });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription('3ds Max is busy. Sthyra OS never interrupts it.');
  });

  it('an unknown restore id toasts once and removes the parameter', async () => {
    await renderRecovery('/projects/veranza/scene?view=recovery&restore=rp-none');
    expect(await screen.findByText('That Recovery Point is not in this Project.')).toBeInTheDocument();
    await waitFor(() => expect(window.location.hash).not.toContain('restore='));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a Recovery Point of another Project is not restored from here', async () => {
    await renderRecovery('/projects/veranza/scene?view=recovery&restore=rp-0021');
    expect(await screen.findByText('That Recovery Point is not in this Project.')).toBeInTheDocument();
    await waitFor(() => expect(window.location.hash).not.toContain('restore='));
  });
});
