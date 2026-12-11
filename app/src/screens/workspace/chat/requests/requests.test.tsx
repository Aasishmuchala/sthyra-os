// More sample requests, the draft from the address, the terrace's review block, the Workflow run card and
// "Save as a Workflow", on a sample Guard. The Workflow members are replaced by spies: that area is built later.

import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../../../App';
import { createSampleGuard } from '../../../../guard/sample';
import type { SampleGuard } from '../../../../guard/client';
import { GuardError, type SampleRequestGroup, type Workflow, type WorkflowRun } from '../../../../guard/types';

let errorSpy: ReturnType<typeof vi.spyOn>;
let warnSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  errorSpy = vi.spyOn(console, 'error');
  warnSpy = vi.spyOn(console, 'warn');
});

afterEach(async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  try {
    expect(errorSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  } finally {
    errorSpy.mockRestore();
    warnSpy.mockRestore();
  }
});

const fresh = () => createSampleGuard({ latencyMs: 0, applyStepMs: 0 });

async function mount(path: string, guard: SampleGuard = fresh()) {
  window.location.hash = `#${path}`;
  const user = userEvent.setup();
  const view = render(<App guard={guard} />);
  await waitFor(() => expect(view.container.querySelector('[data-screen="chat"][data-state="ready"]')).not.toBeNull(), {
    timeout: 3000,
  });
  return { user, guard, container: view.container };
}

async function findSheet(name: string): Promise<HTMLElement> {
  let found: HTMLElement | null = null;
  await waitFor(
    () => {
      found = document.querySelector<HTMLElement>(`[role="dialog"][data-sheet="${name}"]`);
      expect(found).not.toBeNull();
    },
    { timeout: 3000 },
  );
  return found as unknown as HTMLElement;
}

const RUN: WorkflowRun = {
  id: 'run-test-1',
  workflowId: 'wf-reference-to-material',
  workflowName: 'Reference to material',
  projectId: 'veranza',
  projectName: 'Trifecta Veranza',
  startedAt: '2026-12-09T09:40:00Z',
  state: 'waiting-approval',
  atStep: 3,
  steps: [
    { n: 1, status: 'done' },
    { n: 2, status: 'done', quoteId: 'q-0001' },
    { n: 3, status: 'waiting', changeId: 'chg-0147', note: 'Waiting for your decision on chg-0147' },
    { n: 4, status: 'pending' },
  ],
};

/** A Guard whose Veranza conversation ends with a Guard message holding one Workflow run block. */
function withRunBlock(guard: SampleGuard): SampleGuard {
  const real = guard.conversation.get;
  guard.conversation.get = async (projectId) => {
    const conversation = await real(projectId);
    if (projectId !== 'veranza') return conversation;
    return {
      ...conversation,
      messages: [
        ...conversation.messages,
        { id: 'msg-run', projectId, at: '2026-12-09T09:41:00Z', author: { kind: 'guard' }, blocks: [{ type: 'workflow-run', runId: RUN.id }] },
      ],
    };
  };
  return guard;
}

describe('More sample requests', () => {
  it('opens from the composer, lists every group, and sends the one chosen', async () => {
    const { user, container } = await mount('/projects/veranza/chat');
    await user.click(screen.getByRole('button', { name: 'More sample requests' }));
    expect(window.location.hash).toContain('requests=1');
    const sheet = await findSheet('requests');
    const groups = await within(sheet).findAllByRole('region');
    expect(groups.map((g) => g.getAttribute('aria-label'))).toEqual([
      'Suggested',
      'Free Script',
      'Lighting',
      'Cameras',
      'Landscape',
      'Modelling',
      'Several Roles',
    ]);
    expect(within(sheet).getAllByRole('button', { name: /./ }).length).toBeGreaterThanOrEqual(11);

    await user.click(within(sheet).getByRole('button', { name: 'Dress the terrace and have it reviewed' }));
    await waitFor(() => expect(document.querySelector('[data-sheet="requests"]')).toBeNull());
    expect(window.location.hash).not.toContain('requests=');
    const review = await waitFor(() => {
      const found = container.querySelector<HTMLElement>('[data-block="review"]');
      expect(found).not.toBeNull();
      return found!;
    });
    expect(review).toHaveTextContent('Creative Director');
    expect(review).toHaveTextContent('Worth a look');
    expect(review).toHaveTextContent('Advice only. It never blocks a render and never changes the scene.');
    const plans = container.querySelectorAll<HTMLElement>('[data-block="plan"]');
    const plan = plans[plans.length - 1];
    expect(within(plan).getAllByText(/Asset|Lighting|Creative Director/).length).toBeGreaterThanOrEqual(3);
  });

  it('opens by its address on a Project with only the suggested requests', async () => {
    await mount('/projects/alder/chat?requests=1');
    const sheet = await findSheet('requests');
    const groups = await within(sheet).findAllByRole('region');
    expect(groups.map((g) => g.getAttribute('aria-label'))).toEqual(['Suggested']);
  });

  it('loading: a skeleton, marked busy', async () => {
    const guard = fresh();
    guard.conversation.sampleRequests = () => new Promise<SampleRequestGroup[]>(() => {});
    await mount('/projects/veranza/chat?requests=1', guard);
    const sheet = await findSheet('requests');
    expect(sheet.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it('error: the Guard did not answer, with Try again', async () => {
    const guard = fresh();
    guard.conversation.sampleRequests = () => Promise.reject(new GuardError('invalid-state', 'The Guard did not answer.'));
    await mount('/projects/veranza/chat?requests=1', guard);
    const sheet = await findSheet('requests');
    expect(await within(sheet).findByText('This could not be loaded')).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('empty: says what will appear', async () => {
    const guard = fresh();
    guard.conversation.sampleRequests = async () => [{ group: 'Suggested', requests: [] }];
    await mount('/projects/veranza/chat?requests=1', guard);
    const sheet = await findSheet('requests');
    expect(await within(sheet).findByText('No sample requests')).toBeInTheDocument();
  });
});

describe('A draft from the address', () => {
  it('fills the composer once, takes the focus, and removes itself', async () => {
    await mount('/projects/veranza/chat?draft=Add%20two%20benches%20by%20the%20pond');
    const box = screen.getByRole('textbox', { name: 'Message the Coordinator' });
    await waitFor(() => expect(box).toHaveValue('Add two benches by the pond'));
    expect(box).toHaveFocus();
    await waitFor(() => expect(window.location.hash).not.toContain('draft='));
    expect(box).toHaveValue('Add two benches by the pond');
    expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
  });
});

describe('Workflows in Chat', () => {
  it('a run card shows the Workflow, its state and steps, and opens the run', async () => {
    const guard = withRunBlock(fresh());
    const getRun = vi.fn(async () => RUN);
    guard.workflows.getRun = getRun;
    const { container } = await mount('/projects/veranza/chat', guard);
    const card = await waitFor(() => {
      const found = container.querySelector<HTMLElement>('[data-block="workflow-run"]');
      expect(found).not.toBeNull();
      return found!;
    });
    expect(await within(card).findByText('Reference to material')).toBeInTheDocument();
    expect(within(card).getByText('Waiting for your decision')).toBeInTheDocument();
    expect(within(card).getAllByRole('listitem')).toHaveLength(4);
    expect(within(card).getByText('Waiting for your decision on chg-0147')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Open the run' })).toHaveAttribute('href', '#/workflows?run=run-test-1');
    expect(getRun).toHaveBeenCalledWith('run-test-1');
  });

  it('a run card whose run the Guard cannot read says so inline', async () => {
    const guard = withRunBlock(fresh());
    guard.workflows.getRun = () => Promise.reject(new GuardError('not-found', 'There is no Workflow run run-test-1.'));
    const { container } = await mount('/projects/veranza/chat', guard);
    const card = await waitFor(() => {
      const found = container.querySelector<HTMLElement>('[data-block="workflow-run"]');
      expect(found).not.toBeNull();
      return found!;
    });
    expect(await within(card).findByText('There is no Workflow run run-test-1.')).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('Save as a Workflow asks for a name and saves the plan through the Guard', async () => {
    const guard = fresh();
    const saved: Workflow = {
      id: 'wf-test',
      name: 'Facade travertine',
      summary: 'From a plan.',
      writtenFrom: '',
      createdBy: 'Meera',
      createdAt: '2026-12-09T10:00:00Z',
      steps: [],
      runs: [],
    };
    const saveFromPlan = vi.fn(async () => saved);
    guard.workflows.saveFromPlan = saveFromPlan;
    const { user, container } = await mount('/projects/veranza/chat', guard);
    const plan = container.querySelector<HTMLElement>('[data-block="plan"]')!;
    await user.click(within(plan).getByRole('button', { name: 'Save as a Workflow' }));
    const sheet = await findSheet('save-workflow');
    const name = within(sheet).getByRole('textbox', { name: 'Name' });
    await user.clear(name);
    const save = within(sheet).getByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();
    expect(save).toHaveAccessibleDescription('Give it a name first.');
    await user.type(name, 'Facade travertine');
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(document.querySelector('[data-sheet="save-workflow"]')).toBeNull());
    expect(saveFromPlan).toHaveBeenCalledTimes(1);
    const [planId, value] = saveFromPlan.mock.calls[0] as unknown as [string, string];
    expect(value).toBe('Facade travertine');
    expect(Object.keys((await guard.conversation.get('veranza')).plans)).toContain(planId);
    expect(await screen.findByText('Saved as the Workflow "Facade travertine".')).toBeInTheDocument();
  });

  it('Save as a Workflow shows the Guard refusal inline and stays open', async () => {
    const guard = fresh();
    guard.workflows.saveFromPlan = () => Promise.reject(new GuardError('invalid-input', 'A Workflow needs at least one step.'));
    const { user, container } = await mount('/projects/veranza/chat', guard);
    const plan = container.querySelector<HTMLElement>('[data-block="plan"]')!;
    await user.click(within(plan).getByRole('button', { name: 'Save as a Workflow' }));
    const sheet = await findSheet('save-workflow');
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    expect(await within(sheet).findByRole('alert')).toHaveTextContent('A Workflow needs at least one step.');
    expect(document.querySelector('[data-sheet="save-workflow"]')).not.toBeNull();
  });
});
