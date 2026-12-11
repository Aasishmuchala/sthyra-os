import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../../../App';
import { createSampleGuard, type SampleGuard } from '../../../../guard/sample';
import { GuardError } from '../../../../guard/types';

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

async function renderSetAside(address = '/projects/veranza/scene?view=set-aside', guard: SampleGuard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 })) {
  window.location.hash = `#${address}`;
  const view = render(<App guard={guard} />);
  await waitFor(() => expect(view.container.querySelector('[data-screen="scene"][data-state="ready"]')).not.toBeNull());
  await settle();
  return { guard, ...view };
}

describe('Scene, Set Aside', () => {
  it('loading: a skeleton while the list loads', async () => {
    const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    guard.scene = { ...guard.scene, setAside: () => new Promise(() => {}) };
    await renderSetAside(undefined, guard);
    expect(screen.getByText('Loading Set Aside').closest('[aria-busy="true"]')).not.toBeNull();
  });

  it('error: the Guard not answering shows its message and Try again', async () => {
    await renderSetAside(undefined, createSampleGuard({ latencyMs: 0, applyStepMs: 0, failAreas: ['scene'] }));
    await waitFor(() => expect(screen.getByText('This could not be loaded')).toBeInTheDocument());
    expect(screen.getByText('The Guard did not answer.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('no Attached Scene: cedar has nothing set aside and says why', async () => {
    await renderSetAside('/projects/cedar/scene?view=set-aside');
    expect(await screen.findByText('Nothing is set aside')).toBeInTheDocument();
    expect(screen.getByText('This Project has no Attached Scene. Objects a Change sets aside are listed here.')).toBeInTheDocument();
  });

  it('ready: the two hoarding objects of chg-0130, with their original layer and the line', async () => {
    await renderSetAside();
    expect(screen.getByText('Sthyra OS sets objects aside instead of deleting them. They wait on a hidden, frozen Sthyra layer.')).toBeInTheDocument();
    const group = await screen.findByRole('region', { name: 'Set aside by chg-0130' });
    expect(within(group).getByText('Site_Hoarding_North')).toBeInTheDocument();
    expect(within(group).getByText('Site_Hoarding_East')).toBeInTheDocument();
    expect(within(group).getAllByText('SITE_Temporary')).toHaveLength(2);
    expect(within(group).getAllByText('Meera')).toHaveLength(2);
    expect(within(group).getByRole('link', { name: 'chg-0130' })).toHaveAttribute('href', '#/projects/veranza/chat?change=chg-0130');
  });

  it('Bring back reverses chg-0130: the list empties and both objects are on SITE_Temporary again', async () => {
    const user = userEvent.setup();
    const { guard } = await renderSetAside();
    const group = await screen.findByRole('region', { name: 'Set aside by chg-0130' });
    await user.click(within(group).getByRole('button', { name: 'Bring back the objects of chg-0130' }));
    expect(await screen.findByText('Brought back: 2 objects on SITE_Temporary again.')).toBeInTheDocument();
    expect(await screen.findByText('Nothing is set aside')).toBeInTheDocument();
    expect((await guard.changes.get('chg-0130')).state).toBe('reversed');
    const page = await guard.scene.objects('veranza', { text: 'Site_Hoarding' });
    expect(page.rows.map((r) => r.layer)).toEqual(['SITE_Temporary', 'SITE_Temporary']);
  });

  it('Bring back asks first when an object changed since, as History does', async () => {
    const user = userEvent.setup();
    const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    // The sample has no way to change a set-aside object by hand, so the Guard's answer is stood in for: the first
    // reverse is refused objects-differ, as it is when an object changed again since the Change.
    const reverse = guard.decisions.reverse;
    let asked = 0;
    guard.decisions = {
      ...guard.decisions,
      reverse: async (id, options) => {
        asked += 1;
        if (!options?.confirmDiffering) {
          throw new GuardError('objects-differ', 'Site_Hoarding_East changed again since this Change.', { objectNames: ['Site_Hoarding_East'] });
        }
        return reverse(id, options);
      },
    };
    await renderSetAside(undefined, guard);
    const group = await screen.findByRole('region', { name: 'Set aside by chg-0130' });
    await user.click(within(group).getByRole('button', { name: 'Bring back the objects of chg-0130' }));
    const dialog = await screen.findByRole('dialog', { name: 'Some objects changed since' });
    expect(within(dialog).getByText('Site_Hoarding_East')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Bring back anyway' }));
    expect(await screen.findByText('Nothing is set aside')).toBeInTheDocument();
    expect(asked).toBe(2);
  });

  it('Bring back is disabled on a busy 3ds Max, with the reason', async () => {
    const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    await guard.demo.setMaxConnection('veranza', 'busy');
    await renderSetAside(undefined, guard);
    const button = await screen.findByRole('button', { name: 'Bring back the objects of chg-0130' });
    await waitFor(() => expect(button).toHaveAccessibleDescription('3ds Max is busy. Sthyra OS never interrupts it.'));
    expect(button).toBeDisabled();
  });
});
