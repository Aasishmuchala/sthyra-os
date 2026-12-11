// The 3ds Max panel, the attach sheet, the session, the sample states and the Tasks panel, on a zero-latency
// sample Guard. Connection states are driven through `guard.demo`, as the owner drives them by hand.

import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../../../App';
import { createSampleGuard } from '../../../../guard/sample';
import type { GuardClient } from '../../../../guard/client';
import { taskAddress } from './addresses';

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

const fresh = (extra: Parameters<typeof createSampleGuard>[0] = {}) => createSampleGuard({ latencyMs: 0, applyStepMs: 0, ...extra });

async function mount(path: string, guard: GuardClient = fresh()) {
  window.location.hash = `#${path}`;
  const user = userEvent.setup();
  const view = render(<App guard={guard} />);
  await waitFor(() => expect(view.container.querySelector('[data-screen="chat"][data-state="ready"]')).not.toBeNull(), {
    timeout: 3000,
  });
  await settle();
  return { user, guard, container: view.container };
}

/** The right column. */
const column = () => screen.getByRole('complementary', { name: '3ds Max and Tasks' });
const attachSheet = () => screen.findByRole('dialog', { name: /Attach an open scene|Switch the Attached Scene/ });

beforeEach(() => {
  window.localStorage.clear();
});

describe('3ds Max panel: connection states', () => {
  it('connected: the Attached Scene, Connected, the session and its Recovery Point', async () => {
    const guard = fresh();
    await mount('/projects/veranza/chat', guard);
    const side = column();
    expect(within(side).getByText('Veranza_Tower_A_v14.max')).toBeInTheDocument();
    expect(side.querySelector('[data-connection="connected"]')).toHaveTextContent('Connected');
    const session = within(side).getByTestId('max-session');
    expect(within(session).getByText('Started')).toBeInTheDocument();
    const s = await guard.session.get('veranza');
    const link = within(session).getByRole('link', { name: s.recoveryPoint!.fileName });
    expect(link).toHaveAttribute('href', `#/projects/veranza/scene?view=recovery&restore=${s.recoveryPointId}`);
    expect(within(session).getByRole('button', { name: 'End session' })).toBeInTheDocument();
  });

  it('busy: Alder is seeded busy, with the busy text and "Requests wait"', async () => {
    await mount('/projects/alder/chat');
    const state = column().querySelector('[data-connection="busy"]');
    expect(state).not.toBeNull();
    expect(state).toHaveTextContent('3ds Max is busy. Sthyra OS never interrupts it. Requests wait.');
  });

  it('dialog waiting: "Answer it there first."', async () => {
    const guard = fresh();
    await mount('/projects/veranza/chat', guard);
    await act(async () => {
      await guard.demo.setMaxConnection('veranza', 'dialog-waiting');
    });
    await waitFor(() => expect(column().querySelector('[data-connection="dialog-waiting"]')).toHaveTextContent('A dialog is waiting in 3ds Max. Answer it there first.'));
    expect(within(column()).getByText('Dialog waiting')).toBeInTheDocument();
  });

  it('not responding: the session is interrupted; back on connected, Resume starts a new session', async () => {
    const guard = fresh();
    const { user } = await mount('/projects/veranza/chat', guard);
    const before = await guard.session.get('veranza');
    await act(async () => {
      await guard.demo.setMaxConnection('veranza', 'not-responding');
    });
    await waitFor(() =>
      expect(column().querySelector('[data-connection="not-responding"]')).toHaveTextContent(
        'The session is interrupted. Nothing more is sent.',
      ),
    );
    expect(within(column()).queryByTestId('max-interrupted')).toBeNull();

    await act(async () => {
      await guard.demo.setMaxConnection('veranza', 'connected');
    });
    const notice = await within(column()).findByTestId('max-interrupted');
    expect(within(notice).getByRole('link', { name: 'See the Recovery Point' })).toHaveAttribute(
      'href',
      `#/projects/veranza/scene?view=recovery&restore=${before.recoveryPointId}`,
    );
    await user.click(within(notice).getByRole('button', { name: 'Resume the session' }));
    await waitFor(() => expect(within(column()).queryByTestId('max-interrupted')).toBeNull());
    const after = await guard.session.get('veranza');
    expect(after.id).not.toBe(before.id);
    expect(after.state).toBe('active');
    expect(after.recoveryPointId).not.toBe(before.recoveryPointId);
  });

  it('3ds Max not running: the Attached Scene stays named, with Open in 3ds Max', async () => {
    const guard = fresh();
    await mount('/projects/veranza/chat', guard);
    await act(async () => {
      await guard.demo.setMaxRunning(false);
    });
    const state = await waitFor(() => {
      const found = column().querySelector<HTMLElement>('[data-connection="not-running"]');
      expect(found).not.toBeNull();
      return found!;
    });
    expect(state).toHaveTextContent('3ds Max is not running');
    expect(within(column()).getByText('Veranza_Tower_A_v14.max')).toBeInTheDocument();
    expect(within(state).getByRole('button', { name: 'Open in 3ds Max' })).toBeEnabled();
  });

  it('no Attached Scene: Cedar offers the attach button and no session block', async () => {
    const { user } = await mount('/projects/cedar/chat');
    expect(within(column()).getByText('No Attached Scene')).toBeInTheDocument();
    expect(within(column()).queryByTestId('max-session')).toBeNull();
    await user.click(within(column()).getByRole('button', { name: 'Attach an open scene' }));
    expect(await attachSheet()).toBeInTheDocument();
    expect(window.location.hash).toContain('max=attach');
  });

  it('another Seat has the scene open: one line names them', async () => {
    const guard = fresh();
    await mount('/projects/veranza/chat', guard);
    await act(async () => {
      await guard.demo.setSceneLock('veranza', true);
    });
    expect(await within(column()).findByTestId('max-scene-lock')).toHaveTextContent('Dev also has this scene open on WS-02.');
  });

  it('loading: a skeleton while 3ds Max answers', async () => {
    const guard = fresh();
    guard.max = { ...guard.max, status: () => new Promise(() => {}) };
    await mount('/projects/veranza/chat', guard);
    const busy = within(column()).getByText('Loading 3ds Max').closest('[aria-busy="true"]');
    expect(busy).not.toBeNull();
  });

  it('error: the Guard not answering shows its message and Try again', async () => {
    await mount('/projects/veranza/chat', fresh({ failAreas: ['max'] }));
    await waitFor(() => expect(within(column()).getAllByText('This could not be loaded').length).toBeGreaterThan(0));
    expect(within(column()).getAllByText('The Guard did not answer.').length).toBeGreaterThan(0);
    expect(within(column()).getAllByRole('button', { name: 'Try again' }).length).toBeGreaterThan(0);
  });
});

describe('Sample states', () => {
  it('drive the connection, 3ds Max running and the scene lock by hand', async () => {
    const guard = fresh();
    const { user } = await mount('/projects/veranza/chat', guard);
    const toggle = within(column()).getByRole('button', { name: /Sample states/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    const panel = within(column()).getByTestId('sample-states');
    expect(within(panel).getByText('These switches exist only on sample data.')).toBeInTheDocument();

    await user.click(within(panel).getByRole('radio', { name: 'Busy' }));
    await waitFor(() => expect(column().querySelector('[data-connection="busy"]')).not.toBeNull());
    expect((await guard.max.status('veranza')).connection).toBe('busy');

    await user.click(within(panel).getByRole('switch', { name: 'Another Seat has this scene open' }));
    expect(await within(column()).findByTestId('max-scene-lock')).toBeInTheDocument();

    await user.click(within(panel).getByRole('switch', { name: '3ds Max running' }));
    await waitFor(() => expect(column().querySelector('[data-connection="not-running"]')).not.toBeNull());
    expect(within(panel).getByText('3ds Max is not running.')).toBeInTheDocument();
  });

  it('is absent when the Guard has no demo member', async () => {
    const guard = fresh() as GuardClient;
    const wrapped: GuardClient = { ...guard };
    delete wrapped.demo;
    await mount('/projects/veranza/chat', wrapped);
    expect(within(column()).queryByRole('button', { name: /Sample states/ })).toBeNull();
    expect(within(column()).queryByTestId('sample-states')).toBeNull();
  });
});

describe('Attach sheet', () => {
  it('lists every 3ds Max window with its version, state and one tag', async () => {
    const guard = fresh();
    await mount('/projects/veranza/chat?max=attach', guard);
    const sheet = await attachSheet();
    expect(sheet).toHaveAccessibleName('Switch the Attached Scene');
    const list = await within(sheet).findByRole('list', { name: '3ds Max windows' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength((await guard.max.instances()).length);
    const row = (id: string) => sheet.querySelector<HTMLElement>(`[data-window="${id}"]`)!;
    expect(row('mw-01')).toHaveTextContent('Attached here');
    expect(row('mw-01')).toHaveTextContent('3ds Max 2026.3');
    expect(row('mw-03')).toHaveTextContent('Not part of this Project');
    expect(row('mw-04')).toHaveTextContent('Open on WS-02 by Dev');
    expect(row('mw-05')).toHaveTextContent('Attached to Alder Court');
    expect(row('mw-05')).toHaveTextContent('Busy');
  });

  it('a scene outside the Project is not attached until the person links it; then it is, on Cedar', async () => {
    const guard = fresh();
    const { user } = await mount('/projects/cedar/chat?max=attach', guard);
    const sheet = await attachSheet();
    await user.click(await within(sheet).findByRole('button', { name: 'Attach Untitled_test_scene.max' }));
    const ask = within(sheet).getByRole('group', { name: 'Link Untitled_test_scene.max' });
    expect(ask).toHaveTextContent('Untitled_test_scene.max is not part of Cedar Row.');
    expect((await guard.max.status('cedar')).attachedScene).toBeNull();

    await user.click(within(ask).getByRole('button', { name: 'Link Untitled_test_scene.max to Cedar Row and attach' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(window.location.hash).not.toContain('max=attach');
    expect((await guard.max.status('cedar')).attachedScene?.fileName).toBe('Untitled_test_scene.max');
    expect((await guard.explorer.list('cedar')).some((i) => i.name === 'Untitled_test_scene.max')).toBe(true);
    expect((await guard.recovery.list('cedar'))[0].reason).toBe('session-start');
    await waitFor(() => expect(within(column()).getByText('Untitled_test_scene.max')).toBeInTheDocument());
  });

  it('a scene in the Project attaches at once', async () => {
    const guard = fresh();
    const { user } = await mount('/projects/cedar/chat?max=attach', guard);
    const sheet = await attachSheet();
    await user.click(await within(sheet).findByRole('button', { name: 'Attach Cedar_Row_Massing_v02.max' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((await guard.max.status('cedar')).attachedScene?.fileName).toBe('Cedar_Row_Massing_v02.max');
  });

  it('a scene another Seat has open cannot be chosen, and says why', async () => {
    const guard = fresh();
    await mount('/projects/cedar/chat?max=attach', guard);
    const sheet = await attachSheet();
    const button = await within(sheet).findByRole('button', { name: 'Attach Veranza_Podium_Landscape_v06.max' });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription(
      'Dev has it open on WS-02. Two Seats do not change one scene at the same time.',
    );
    const other = within(sheet).getByRole('button', { name: 'Attach Alder_Court_Block_B_v07.max' });
    expect(other).toBeDisabled();
    expect(other).toHaveAccessibleDescription('Attached to Alder Court. Detach it there first.');
  });

  it('switch asks first, then ends the session and starts a new one on the other scene', async () => {
    const guard = fresh();
    const { user } = await mount('/projects/veranza/chat?max=attach', guard);
    const before = await guard.session.get('veranza');
    const sheet = await attachSheet();
    await user.click(await within(sheet).findByRole('button', { name: 'Switch to Cedar_Row_Massing_v02.max' }));
    const confirm = await screen.findByRole('dialog', { name: 'Switch to Cedar_Row_Massing_v02.max?' });
    expect(confirm).toHaveTextContent('The session on Veranza_Tower_A_v14.max ends.');
    expect(confirm).toHaveTextContent('A new session starts on Cedar_Row_Massing_v02.max, with a new Recovery Point.');
    expect((await guard.max.status('veranza')).attachedScene?.fileName).toBe('Veranza_Tower_A_v14.max');

    await user.click(within(confirm).getByRole('button', { name: 'Link and switch' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const status = await guard.max.status('veranza');
    expect(status.attachedScene?.fileName).toBe('Cedar_Row_Massing_v02.max');
    const after = await guard.session.get('veranza');
    expect(after.id).not.toBe(before.id);
    expect(after.standingApprovals).toHaveLength(0);
    expect(after.recoveryPoint).not.toBeNull();
    expect(status.instances.find((w) => w.id === 'mw-01')?.attachedToProjectId).toBeNull();
  });

  it('cancelling a switch changes nothing', async () => {
    const guard = fresh();
    const { user } = await mount('/projects/veranza/chat?max=attach', guard);
    const sheet = await attachSheet();
    await user.click(await within(sheet).findByRole('button', { name: 'Switch to Cedar_Row_Massing_v02.max' }));
    const confirm = await screen.findByRole('dialog', { name: 'Switch to Cedar_Row_Massing_v02.max?' });
    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Switch to/ })).toBeNull());
    expect((await guard.max.status('veranza')).attachedScene?.fileName).toBe('Veranza_Tower_A_v14.max');
  });

  it('Detach asks, then leaves the Project with no Attached Scene', async () => {
    const guard = fresh();
    const { user } = await mount('/projects/veranza/chat?max=attach', guard);
    const sheet = await attachSheet();
    await user.click(await within(sheet).findByRole('button', { name: 'Detach' }));
    const confirm = await screen.findByRole('dialog', { name: 'Detach Veranza_Tower_A_v14.max?' });
    expect(confirm).toHaveTextContent('The session ends.');
    await user.click(within(confirm).getByRole('button', { name: 'Detach' }));
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Attach an open scene' })).toBeInTheDocument());
    expect((await guard.max.status('veranza')).attachedScene).toBeNull();
  });

  it('no 3ds Max window: an empty state', async () => {
    const guard = fresh();
    await guard.demo.setMaxRunning(false);
    await mount('/projects/cedar/chat?max=attach', guard);
    const sheet = await attachSheet();
    expect(await within(sheet).findByText('No 3ds Max window is open')).toBeInTheDocument();
  });

  it('error: the Guard not answering shows its message in the sheet', async () => {
    await mount('/projects/cedar/chat?max=attach', fresh({ failAreas: ['max'] }));
    const sheet = await attachSheet();
    expect(await within(sheet).findByText('This could not be loaded')).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('loading: a skeleton in the sheet', async () => {
    const guard = fresh();
    await mount('/projects/cedar/chat', guard);
    guard.max = { ...guard.max, status: () => new Promise(() => {}) };
    window.location.hash = '#/projects/cedar/chat?max=attach';
    const sheet = await attachSheet();
    expect(within(sheet).getByText('Loading the 3ds Max windows').closest('[aria-busy="true"]')).not.toBeNull();
  });

  it('an unknown max parameter removes itself', async () => {
    await mount('/projects/veranza/chat?max=elsewhere');
    await waitFor(() => expect(window.location.hash).not.toContain('max='));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('Session', () => {
  it('End session asks, then clears the Standing Approvals list', async () => {
    const guard = fresh();
    await guard.decisions.approve('chg-0147', { standingApproval: true });
    await guard.decisions.keep('chg-0147');
    const { user } = await mount('/projects/veranza/chat', guard);
    const standing = await within(column()).findByRole('list', { name: 'Standing Approvals' });
    expect(within(standing).getAllByRole('listitem')).toHaveLength(1);

    await user.click(within(column()).getByRole('button', { name: 'End session' }));
    const confirm = await screen.findByRole('dialog', { name: 'End the session?' });
    expect(confirm).toHaveTextContent('1 Standing Approval is dropped.');
    await user.click(within(confirm).getByRole('button', { name: 'End session' }));
    await waitFor(() => expect(within(column()).queryByRole('list', { name: 'Standing Approvals' })).toBeNull());
    expect(within(column()).getByText('None this session.')).toBeInTheDocument();
    expect((await guard.session.get('veranza')).standingApprovals).toHaveLength(0);
  });
});

describe('Tasks panel', () => {
  it('a Task that follows a Change opens it in this tab', async () => {
    const { user } = await mount('/projects/veranza/chat');
    const link = within(column()).getByRole('link', { name: 'Assign Travertine_Veranza_01' });
    expect(link).toHaveAttribute('href', '#/projects/veranza/chat?change=chg-0147');
    await user.click(link);
    expect(await screen.findByRole('dialog', { name: 'Your decision' })).toBeInTheDocument();
    expect(window.location.hash).toContain('change=chg-0147');
  });

  it('a Task without a link is plain text', async () => {
    await mount('/projects/veranza/chat');
    expect(within(column()).queryByRole('link', { name: 'Index new references' })).toBeNull();
    expect(within(column()).getByText('Index new references')).toBeInTheDocument();
  });

  it('render jobs, scene checks and Workflow runs lead to their own places', () => {
    expect(taskAddress('veranza', { kind: 'render-job', id: 'job-7' })).toBe('/projects/veranza/render?job=job-7');
    expect(taskAddress('veranza', { kind: 'workflow-run', id: 'run-2' })).toBe('/workflows?run=run-2');
    expect(taskAddress('veranza', { kind: 'scene-check', id: 'chk-12-pre-render' })).toBe('/projects/veranza/scene?check=pre-render');
    expect(taskAddress('veranza', { kind: 'scene-check', id: 'chk-12' })).toBe('/projects/veranza/scene');
  });

  it('empty: a new Project says what will appear', async () => {
    const guard = fresh();
    const project = await guard.projects.create({ name: 'Quiet Lane', setting: 'cloud-allowed', capCents: 5000, folder: 'P:\\Projects\\2026\\Quiet Lane' });
    await mount(`/projects/${project.id}/chat`, guard);
    expect(await within(column()).findByText('No tasks yet in this Project')).toBeInTheDocument();
  });

  it('loading and error', async () => {
    const slow = fresh();
    slow.tasks = { list: () => new Promise(() => {}) };
    await mount('/projects/veranza/chat', slow);
    expect(within(column()).getByText('Loading Tasks').closest('[aria-busy="true"]')).not.toBeNull();
  });

  it('error: the Guard not answering', async () => {
    await mount('/projects/veranza/chat', fresh({ failAreas: ['tasks'] }));
    await waitFor(() => expect(within(column()).getByText('This could not be loaded')).toBeInTheDocument());
    expect(within(column()).getByText('The Guard did not answer.')).toBeInTheDocument();
  });
});

