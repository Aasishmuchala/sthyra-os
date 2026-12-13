import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../../App';
import { createSampleGuard, type SampleGuard } from '../../../guard/sample';

const TITLE = 'What the AI is told at the start of a session';

async function renderBriefing(projectId = 'veranza', guard: SampleGuard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 })) {
  const user = userEvent.setup();
  window.location.hash = `#/projects/${projectId}/rules`;
  const view = render(<App guard={guard} />);
  await waitFor(() => expect(view.container.querySelector('[data-screen="rules"][data-state="ready"]')).not.toBeNull());
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  const toggle = screen.getByRole('button', { name: TITLE });
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await user.click(toggle);
  return { guard, user, ...view };
}

describe('The session briefing', () => {
  it('loading: a skeleton while the briefing loads', async () => {
    const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    guard.rules = { ...guard.rules, briefing: () => new Promise(() => {}) };
    await renderBriefing('veranza', guard);
    expect(screen.getByText('Loading the session briefing').closest('[aria-busy="true"]')).not.toBeNull();
  });

  it('error: the Guard not answering shows its message and Try again', async () => {
    const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    guard.rules = { ...guard.rules, briefing: () => Promise.reject(new Error('The Guard did not answer.')) };
    await renderBriefing('veranza', guard);
    await waitFor(() => expect(screen.getByText('This could not be loaded')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('no Attached Scene: cedar is told it has none', async () => {
    await renderBriefing('cedar');
    const briefing = await screen.findByTestId('briefing');
    expect(within(briefing).getByText('No Attached Scene.')).toBeInTheDocument();
    expect(within(within(briefing).getByRole('region', { name: 'Kept' })).getByText('None yet.')).toBeInTheDocument();
  });

  it('ready: identity, setting, rules, scene, and the kept and reversed Changes with links', async () => {
    await renderBriefing();
    const briefing = await screen.findByTestId('briefing');
    expect(within(briefing).getByText('Written by the Guard from History. It cannot be edited here.')).toBeInTheDocument();
    expect(within(briefing).getByText(/^You are working in Trifecta Veranza for Meera/)).toBeInTheDocument();
    expect(within(briefing).getByText(/^Veranza_Tower_A_v14\.max: 4,812 objects, 312 in the Locked Set/)).toBeInTheDocument();
    const rules = within(briefing).getByRole('region', { name: 'Standing Rules told to the AI' });
    expect(within(rules).getAllByRole('listitem')).toHaveLength(5);
    expect(within(rules).queryByText('Keep the sun at 0.9 intensity for day cameras.')).toBeNull();
    const kept = within(briefing).getByRole('region', { name: 'Kept' });
    expect(within(kept).getByRole('link', { name: 'chg-0144' })).toHaveAttribute('href', '#/projects/veranza/chat?change=chg-0144');
    const reversed = within(briefing).getByRole('region', { name: 'Reversed' });
    expect(within(reversed).getByRole('link', { name: 'chg-0135' })).toBeInTheDocument();
  });

  it('a Change reversed after approval joins the reversed list', async () => {
    const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    await guard.decisions.approve('chg-0147');
    await guard.decisions.reverse('chg-0147');
    await renderBriefing('veranza', guard);
    const reversed = within(await screen.findByTestId('briefing')).getByRole('region', { name: 'Reversed' });
    expect(within(reversed).getByRole('link', { name: 'chg-0147' })).toBeInTheDocument();
  });
});
