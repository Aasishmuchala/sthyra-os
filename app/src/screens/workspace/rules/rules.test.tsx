import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../../App';
import { createSampleGuard } from '../../../guard/sample';

async function renderRules(projectId = 'veranza') {
  window.location.hash = `#/projects/${projectId}/rules`;
  const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
  const view = render(<App guard={guard} />);
  await waitFor(() => expect(view.container.querySelector('[data-screen="rules"][data-state="ready"]')).not.toBeNull());
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  return { guard, ...view };
}

const proposedRules = () => screen.getByRole('region', { name: /^Proposed by the AI/ });
const confirmedRules = () => screen.getByRole('region', { name: /^Confirmed/ });
const lockedCount = () => screen.getByTestId('locked-set-count');

describe('Rules', () => {
  it('shows the Standing Rules and the Locked Set', async () => {
    await renderRules();
    expect(screen.getByText('A Standing Rule holds for the whole Project. The AI may propose one; only a person confirms it.')).toBeInTheDocument();
    expect(within(confirmedRules()).getAllByRole('listitem')).toHaveLength(5);
    expect(within(proposedRules()).getAllByRole('listitem')).toHaveLength(2);
    expect(lockedCount()).toHaveTextContent('312 objects');
    expect(screen.getByText('Unchanged since it was named')).toBeInTheDocument();
    expect(screen.getByText('The AI may propose additions. Only a person locks or unlocks.')).toBeInTheDocument();
  });

  it('Confirm moves a proposed rule into Confirmed', async () => {
    const user = userEvent.setup();
    await renderRules();
    const rule = within(proposedRules()).getByText('Keep the sun at 0.9 intensity for day cameras.').closest('li')!;
    await user.click(within(rule).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(within(confirmedRules()).getByText('Keep the sun at 0.9 intensity for day cameras.')).toBeInTheDocument());
    expect(within(proposedRules()).queryByText('Keep the sun at 0.9 intensity for day cameras.')).toBeNull();
    expect(within(confirmedRules()).getAllByRole('listitem')).toHaveLength(6);
  });

  it('Dismiss removes a proposed rule', async () => {
    const user = userEvent.setup();
    await renderRules();
    const text = 'Use Bronze_Anodised_Dark for every canopy and fascia.';
    const rule = within(proposedRules()).getByText(text).closest('li')!;
    await user.click(within(rule).getByRole('button', { name: 'Dismiss' }));
    await waitFor(() => expect(screen.queryByText(text)).toBeNull());
    expect(within(confirmedRules()).getAllByRole('listitem')).toHaveLength(5);
  });

  it('adding a rule shows it under Confirmed', async () => {
    const user = userEvent.setup();
    await renderRules();
    await user.click(screen.getByRole('button', { name: 'Add a Standing Rule' }));
    await user.type(screen.getByRole('textbox', { name: 'New Standing Rule' }), 'Night cameras keep every tower light on.');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(within(confirmedRules()).getByText('Night cameras keep every tower light on.')).toBeInTheDocument());
    expect(screen.queryByRole('textbox', { name: 'New Standing Rule' })).toBeNull();
  });

  it('Retire asks first, then removes the rule', async () => {
    const user = userEvent.setup();
    await renderRules();
    const text = 'No people on balconies above level 10.';
    const rule = within(confirmedRules()).getByText(text).closest('li')!;
    await user.click(within(rule).getByRole('button', { name: 'Retire' }));
    const dialog = await screen.findByRole('dialog', { name: 'Retire this Standing Rule?' });
    await user.click(within(dialog).getByRole('button', { name: 'Retire' }));
    await waitFor(() => expect(within(confirmedRules()).queryByText(text)).toBeNull());
  });

  it('Lock these objects raises the Locked Set from 312 to 326 objects', async () => {
    const user = userEvent.setup();
    await renderRules();
    await user.click(screen.getByRole('button', { name: 'Lock these objects' }));
    await waitFor(() => expect(lockedCount()).toHaveTextContent('326 objects'));
    expect(screen.queryByRole('button', { name: 'Lock these objects' })).toBeNull();
  });

  it('Unlock asks first, then lists the object under Recently unlocked and lowers the count; Lock again restores it', async () => {
    const user = userEvent.setup();
    await renderRules();
    const examples = screen.getByRole('region', { name: 'Examples' });
    const row = within(examples).getByText('Podium_Wall_East').closest('li')!;
    await user.click(within(row).getByRole('button', { name: 'Unlock' }));
    const dialog = await screen.findByRole('dialog', { name: 'Unlock Podium_Wall_East?' });
    expect(within(dialog).getByText('The AI will then be able to ask to move, reshape or remove it.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Unlock' }));
    await waitFor(() => expect(lockedCount()).toHaveTextContent('311 objects'));
    const recent = screen.getByRole('region', { name: 'Recently unlocked' });
    expect(within(recent).getByText('Podium_Wall_East')).toBeInTheDocument();
    await user.click(within(recent).getByRole('button', { name: 'Lock again' }));
    await waitFor(() => expect(lockedCount()).toHaveTextContent('312 objects'));
    expect(screen.queryByRole('region', { name: 'Recently unlocked' })).toBeNull();
  });

  it('Cedar has no Attached Scene, so the Locked Set waits', async () => {
    await renderRules('cedar');
    expect(screen.getByText('No Attached Scene yet. The Locked Set is named once a scene is attached.')).toBeInTheDocument();
    expect(screen.queryByTestId('locked-set-count')).toBeNull();
  });
});
