import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../App';
import { createSampleGuard, type SampleGuard, type SampleGuardOptions } from '../../guard/sample';

const fresh = (options: SampleGuardOptions = {}) => createSampleGuard({ latencyMs: 0, applyStepMs: 0, ...options });

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

async function open(route = '/workflows', guard: SampleGuard = fresh()) {
  window.location.hash = `#${route}`;
  const view = render(<App guard={guard} />);
  await waitFor(() => expect(view.container.querySelector('[data-screen="workflows"][data-state="ready"]')).not.toBeNull(), {
    timeout: 3000,
  });
  await settle();
  return { ...view, guard, user: userEvent.setup() };
}

async function sheet(name: string): Promise<HTMLElement> {
  let found: HTMLElement | null = null;
  await waitFor(() => {
    found = document.querySelector<HTMLElement>(`[data-sheet="${name}"]`);
    expect(found).not.toBeNull();
  });
  return found!;
}

async function loadedSheet(name: string): Promise<HTMLElement> {
  const el = await sheet(name);
  await waitFor(() => expect(el.querySelector('[aria-busy="true"]')).toBeNull());
  return el;
}

function param(name: string): string | null {
  const hash = window.location.hash;
  const query = hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '';
  return new URLSearchParams(query).get(name);
}

/** The run's state, as its tag says. */
async function expectRunState(el: HTMLElement, text: string) {
  await waitFor(() => expect(el.querySelector('.wf-run__head')).toHaveTextContent(text));
}

function stepOf(el: HTMLElement, n: number): HTMLElement {
  return el.querySelector<HTMLElement>(`.wf-run [data-step="${n}"]`)!;
}

/** Opens a Workflow's sheet, chooses the Project and runs it; resolves with the run sheet. */
async function runOn(user: ReturnType<typeof userEvent.setup>, workflowName: string, projectName: string): Promise<HTMLElement> {
  await user.click(within(screen.getByRole('table', { name: 'Workflows' })).getByText(workflowName));
  const el = await loadedSheet('workflow');
  await waitFor(() => expect(within(el).getByRole('combobox', { name: 'Project' })).toBeInTheDocument());
  const select = within(el).getByRole('combobox', { name: 'Project' });
  const option = within(select).getByRole('option', { name: projectName }) as HTMLOptionElement;
  await user.selectOptions(select, option.value);
  await user.click(within(el).getByRole('button', { name: 'Run' }));
  await waitFor(() => expect(param('run')).not.toBeNull());
  return loadedSheet('workflow-run');
}

describe('Workflows', () => {
  it('lists the four Workflows with their steps, approval points and last run, and the runs', async () => {
    await open();
    const table = screen.getByRole('table', { name: 'Workflows' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(4);
    const reference = within(table).getByText('Reference to material').closest('tr') as HTMLElement;
    expect(within(reference).getByText('Step 3')).toBeInTheDocument();
    expect(within(reference).getByText('Not run yet')).toBeInTheDocument();
    const slim = within(table).getByText('Pre-render and slim').closest('tr') as HTMLElement;
    expect(within(slim).getByText('Stopped')).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'Workflow runs' })).getAllByRole('row')).toHaveLength(3);
  });

  it('empty: with every Workflow removed it says what will appear and how', async () => {
    const guard = fresh();
    for (const w of await guard.workflows.list()) await guard.workflows.remove(w.id);
    await open('/workflows', guard);
    expect(screen.getByText('No Workflows yet')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Write a Workflow' })).toHaveLength(2);
  });

  it('writes a Workflow from a sentence and saves it', async () => {
    const { user, guard } = await open();
    await user.click(screen.getByRole('button', { name: 'Write a Workflow' }));
    expect(param('new')).toBe('1');
    const el = await sheet('write-workflow');
    expect(within(el).getByText('The drafted steps appear here')).toBeInTheDocument();
    expect(within(el).getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(within(el).getByRole('button', { name: 'Draft the steps' })).toBeDisabled();

    await user.type(within(el).getByRole('textbox', { name: 'What should it do?' }), 'Match the podium paving to the photo.');
    await user.click(within(el).getByRole('button', { name: 'Draft the steps' }));
    const steps = await within(el).findByRole('list', { name: 'Drafted steps' });
    expect(within(steps).getAllByRole('listitem')).toHaveLength(4);
    expect(within(steps).getAllByText('Stops for your approval')).toHaveLength(1);
    expect(within(el).getByText('Every Change step stops for your approval.')).toBeInTheDocument();
    expect(within(el).getByText('A Workflow is a list. There is no canvas.')).toBeInTheDocument();

    const name = within(el).getByRole('textbox', { name: 'Name' });
    expect(name).toHaveValue('Match the podium paving to the photo');
    await user.clear(name);
    expect(within(el).getByRole('button', { name: 'Save' })).toHaveAccessibleDescription('Give it a name first.');
    await user.type(name, 'Podium paving');
    await user.click(within(el).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Saved the Workflow "Podium paving".')).toBeInTheDocument();
    await waitFor(() => expect(param('workflow')).not.toBeNull());
    const saved = await loadedSheet('workflow');
    expect(within(saved).getByText('Match the podium paving to the photo.')).toBeInTheDocument();
    expect((await guard.workflows.list()).map((w) => w.name)).toContain('Podium paving');
  });

  it('runs Reference to material on Trifecta Veranza through its Quote and approval to done, the run sheet following', async () => {
    const { user, guard } = await open();
    const el = await runOn(user, 'Reference to material', 'Trifecta Veranza');
    const runId = param('run')!;
    await expectRunState(el, 'Waiting for a Quote');
    const quoteLink = within(stepOf(el, 2)).getByRole('link', { name: /Accept or decline Quote/ });
    expect(quoteLink.getAttribute('href')).toMatch(/^#\/projects\/veranza\/chat\?quote=q-\d+$/);

    const run = await guard.workflows.getRun(runId);
    await act(async () => {
      await guard.decisions.acceptQuote(run.steps[1].quoteId!);
    });
    await expectRunState(el, 'Waiting for your decision');
    const changeId = (await guard.workflows.getRun(runId)).steps[2].changeId!;
    const changeLink = within(stepOf(el, 3)).getByRole('link', { name: `Decide ${changeId} in Chat` });
    expect(changeLink.getAttribute('href')).toBe(`#/projects/veranza/chat?change=${changeId}`);
    expect(within(el).getByRole('button', { name: 'Stop the run' })).toBeInTheDocument();

    await act(async () => {
      await guard.decisions.approve(changeId);
    });
    await expectRunState(el, 'Done');
    expect(stepOf(el, 4).dataset.status).toBe('done');
    expect(within(el).queryByRole('button', { name: 'Stop the run' })).toBeNull();
  });

  it('on Birchfield House the run stops at the paid step with the NDA reason', async () => {
    const { user } = await open();
    const el = await runOn(user, 'Reference to material', 'Birchfield House');
    await expectRunState(el, 'Stopped');
    const step = stepOf(el, 2);
    expect(step.dataset.status).toBe('stopped');
    expect(within(step).getByText(/Birchfield House is an NDA Project/)).toBeInTheDocument();
    expect(within(step).getByRole('button', { name: 'Retry this step' })).toBeInTheDocument();
  });

  it('after a rejection the step can be retried as a new Change', async () => {
    const { user, guard } = await open();
    const el = await runOn(user, 'Reference to material', 'Trifecta Veranza');
    const runId = param('run')!;
    await act(async () => {
      await guard.decisions.acceptQuote((await guard.workflows.getRun(runId)).steps[1].quoteId!);
    });
    const first = (await guard.workflows.getRun(runId)).steps[2].changeId!;
    await act(async () => {
      await guard.decisions.reject(first);
    });
    const step = stepOf(el, 3);
    await waitFor(() => expect(step.dataset.status).toBe('stopped'));
    expect(within(step).getByText(`${first} was rejected. Nothing changed in the scene.`)).toBeInTheDocument();
    await user.click(within(step).getByRole('button', { name: 'Retry this step' }));
    await waitFor(() => expect(stepOf(el, 3).dataset.status).toBe('waiting'));
    const second = (await guard.workflows.getRun(runId)).steps[2].changeId!;
    expect(second).not.toBe(first);
    expect(within(stepOf(el, 3)).getByRole('link', { name: `Decide ${second} in Chat` })).toBeInTheDocument();
  });

  it('stops a run after asking, and leaves its Change waiting', async () => {
    const { user, guard } = await open();
    const el = await runOn(user, 'Dusk set', 'Trifecta Veranza');
    const runId = param('run')!;
    const changeId = (await guard.workflows.getRun(runId)).steps[0].changeId!;
    await user.click(within(el).getByRole('button', { name: 'Stop the run' }));
    const confirm = await sheet('confirm');
    await user.click(within(confirm).getByRole('button', { name: 'Stop the run' }));
    await waitFor(() => expect(stepOf(el, 1).dataset.status).toBe('stopped'));
    expect((await guard.changes.get(changeId)).state).toBe('awaiting-approval');
  });

  it('renames and removes a Workflow, removal asking first', async () => {
    const { user, guard } = await open('/workflows?workflow=wf-tidy-scene');
    const el = await loadedSheet('workflow');
    await user.click(within(el).getByRole('button', { name: 'Rename' }));
    const field = within(el).getByRole('textbox', { name: 'Name' });
    await user.clear(field);
    await user.type(field, 'Tidy the scene');
    await user.click(within(el).getByRole('button', { name: 'Save the name' }));
    await waitFor(() => expect(within(el).getByRole('heading', { name: 'Tidy the scene' })).toBeInTheDocument());

    await user.click(within(el).getByRole('button', { name: 'Remove this Workflow' }));
    const confirm = await sheet('confirm');
    await user.click(within(confirm).getByRole('button', { name: 'Remove' }));
    expect(await screen.findByText('Removed the Workflow "Tidy the scene".')).toBeInTheDocument();
    await waitFor(() => expect(param('workflow')).toBeNull());
    expect((await guard.workflows.list()).map((w) => w.id)).not.toContain('wf-tidy-scene');
  });

  it('loading: the screen and a sheet show their skeletons', async () => {
    window.location.hash = '#/workflows?run=wfrun-0001';
    const { container } = render(<App guard={fresh({ latencyMs: 60_000 })} />);
    expect(container.querySelector('[data-screen="workflows"][data-state="loading"]')).not.toBeNull();
    const el = await sheet('workflow-run');
    expect(el.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it('error: the screen and the run sheet say the Guard did not answer', async () => {
    window.location.hash = '#/workflows?run=wfrun-0001';
    const { container } = render(<App guard={fresh({ failAreas: ['workflows'] })} />);
    await waitFor(() => expect(container.querySelector('[data-screen="workflows"][data-state="error"]')).not.toBeNull());
    const el = await sheet('workflow-run');
    expect(await within(el).findByText('This could not be loaded')).toBeInTheDocument();
    expect(within(el).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('an unknown Workflow or run says so once and removes its parameter', async () => {
    await open('/workflows?workflow=wf-nope');
    expect(await screen.findByText('That Workflow is not in the list.')).toBeInTheDocument();
    await waitFor(() => expect(param('workflow')).toBeNull());
  });

  it('an unknown run says so once and removes its parameter', async () => {
    await open('/workflows?run=wfrun-nope');
    expect(await screen.findByText('The Guard has no record of that run.')).toBeInTheDocument();
    await waitFor(() => expect(param('run')).toBeNull());
    expect(document.querySelector('[data-sheet="workflow-run"]')).toBeNull();
  });
});
