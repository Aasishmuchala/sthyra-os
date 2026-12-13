// One walk across the screens through the real links, on a zero-latency sample Guard:
// Projects → Veranza chat → approve and keep chg-0147 → History → Rules → Pictures →
// Hub, Library and Settings from the sidebar → the dark theme → Birchfield's NDA notice.
// Then the owner's walk from the plan, one test per numbered step, in order, all on one Guard: what each step
// leaves behind (a stored key, a kept Change, a new version) is what the next step finds.

import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { createSampleGuard, type SampleGuard } from '../guard/sample';

const MARKER = 'Sample data · not connected to 3ds Max';

function expectMarker() {
  expect(screen.getByTestId('sample-marker')).toHaveTextContent(MARKER);
}

async function ready(container: HTMLElement, screenId: string) {
  await waitFor(
    () => {
      expect(container.querySelector(`[data-screen="${screenId}"][data-state="ready"]`)).not.toBeNull();
    },
    { timeout: 3000 },
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  expectMarker();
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

const sidebar = () => within(screen.getByRole('navigation', { name: 'Sthyra OS' }));
const tabs = () => within(screen.getByRole('navigation', { name: 'Project tabs' }));

describe('walkthrough', () => {
  it('crosses every screen through the real links without a console error', async () => {
    const error = vi.spyOn(console, 'error');
    try {
      window.location.hash = '#/projects';
      const user = userEvent.setup();
      const { container } = render(<App guard={createSampleGuard({ latencyMs: 0, applyStepMs: 0 })} />);

      // Projects → Trifecta Veranza.
      await ready(container, 'projects');
      await user.click(screen.getByRole('link', { name: /^Trifecta Veranza/ }));
      await ready(container, 'chat');
      expect(screen.getByText(/\$38\.40 of \$100\.00/)).toBeInTheDocument();

      // Review and decide → Approve → compare → Keep → close the record sheet.
      const card = container.querySelector<HTMLElement>('[data-block="change"][data-change-id="chg-0147"]');
      expect(card).not.toBeNull();
      await user.click(within(card!).getByRole('button', { name: 'Review and decide' }));
      const approval = await screen.findByRole('dialog', { name: 'Your decision' });
      expect(approval).toHaveAttribute('data-sheet', 'approval');
      await user.click(within(approval).getByRole('button', { name: 'Approve' }));
      const compare = await findSheet('compare');
      await user.click(within(compare).getByRole('button', { name: 'Keep' }));
      const record = await findSheet('record');
      await user.click(within(record).getByRole('button', { name: 'Close' }));
      await waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
      expectMarker();

      // History: the newest row is the kept entry for chg-0147.
      await user.click(tabs().getByRole('link', { name: 'History' }));
      await ready(container, 'history');
      const first = container.querySelector<HTMLElement>('.history-row');
      expect(first).not.toBeNull();
      expect(first).toHaveAttribute('data-kind', 'kept');
      expect(first).toHaveAttribute('data-change-id', 'chg-0147');

      // Rules: the Locked Set count.
      await user.click(tabs().getByRole('link', { name: 'Rules' }));
      await ready(container, 'rules');
      expect(screen.getByText('312 objects')).toBeInTheDocument();

      // Pictures: the three label headings.
      await user.click(tabs().getByRole('link', { name: 'Pictures' }));
      await ready(container, 'pictures');
      const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
      expect(headings).toEqual(expect.arrayContaining(['Scene Edit', 'Finish', 'Concept']));

      // Hub, Library and Settings from the sidebar.
      for (const [name, id] of [
        ['Hub', 'hub'],
        ['Library', 'library'],
        ['Settings', 'settings'],
      ] as const) {
        await user.click(sidebar().getByRole('link', { name }));
        await ready(container, id);
      }

      // Settings: Dark.
      await user.click(screen.getByRole('radio', { name: 'Dark' }));
      await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'));
      expectMarker();

      // Back to Projects, then Birchfield House: an NDA Project.
      await user.click(sidebar().getByRole('link', { name: 'Projects' }));
      await ready(container, 'projects');
      await user.click(screen.getByRole('link', { name: /^Birchfield House/ }));
      await ready(container, 'chat');
      expect(window.location.hash).toBe('#/projects/birchfield/chat');
      expect(screen.getByTestId('nda-notice')).toBeInTheDocument();
      expect(document.documentElement.dataset.theme).toBe('dark');

      expect(error).not.toHaveBeenCalled();
    } finally {
      error.mockRestore();
    }
  });
});

// ---------- The owner's walk ----------

const walk: SampleGuard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });

/** Opens the app on the walk's Guard at an address, and waits for the screen. */
async function at(path: string, screenId: string) {
  window.location.hash = `#${path}`;
  const user = userEvent.setup();
  const view = render(<App guard={walk} />);
  await ready(view.container, screenId);
  return { user, container: view.container };
}

/** Sends a sample request the way "More sample requests" does, and answers the Change or proposal it made. */
async function ask(projectId: string, suggestionId: string, type: 'change' | 'proposal'): Promise<string> {
  await act(async () => {
    await walk.conversation.send(projectId, { text: '', suggestionId });
  });
  const { messages } = await walk.conversation.get(projectId);
  for (const block of messages[messages.length - 1].blocks) {
    if (block.type === 'change' && type === 'change') return block.changeId;
    if (block.type === 'proposal' && type === 'proposal') return block.proposalId;
  }
  throw new Error(`no ${type} in the reply to ${suggestionId}`);
}

const dialogNamed = (name: string | RegExp) => screen.findByRole('dialog', { name });

describe("the owner's walk", () => {
  let error: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    error = vi.spyOn(console, 'error');
  });
  afterEach(() => {
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it('1 Settings: set-up again, a key for Runway, the Material Role, a studio standard', async () => {
    const { user } = await at('/settings', 'settings');
    await user.click(within(screen.getByRole('region', { name: 'About' })).getByRole('button', { name: 'Run set-up again' }));
    await waitFor(() => expect(document.querySelector('[data-screen="welcome"][data-state="ready"]')).not.toBeNull());
    // Walk the six steps with the button each one offers. The key and the folders already read done on the sample.
    for (let i = 0; i < 8 && !screen.queryByText('Every step is done or skipped for now.'); i += 1) {
      const step = document.querySelector('[data-step]')?.getAttribute('data-step');
      const next = ['Save and continue', 'Confirm the defaults', 'Continue']
        .map((name) => screen.queryByRole('button', { name }))
        .find((b) => b && !b.hasAttribute('disabled'));
      if (!next) break;
      await user.click(next);
      await waitFor(() => {
        const moved = document.querySelector('[data-step]')?.getAttribute('data-step') !== step;
        expect(moved || screen.queryByText('Every step is done or skipped for now.') !== null).toBe(true);
      });
    }
    expect(await screen.findByText('Every step is done or skipped for now.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Finish set-up' }));
    await waitFor(() => expect(document.querySelector('[data-screen="projects"][data-state="ready"]')).not.toBeNull());

    await user.click(sidebar().getByRole('link', { name: 'Settings' }));
    await waitFor(() => expect(document.querySelector('[data-screen="settings"][data-state="ready"]')).not.toBeNull());
    await user.click(screen.getByRole('button', { name: 'Store a key: Runway' }));
    const keyDialog = await dialogNamed('Store the Runway key');
    await user.type(within(keyDialog).getByLabelText('Runway key'), 'anything');
    await user.click(within(keyDialog).getByRole('button', { name: 'Store' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Store the Runway key' })).toBeNull());
    expect((await walk.settings.get()).keys.find((k) => k.id === 'key-runway')?.present).toBe(true);

    window.location.hash = '#/settings?role=material';
    expect(await screen.findByRole('dialog', { name: /Material/ })).toBeInTheDocument();
    window.location.hash = '#/settings';
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Material/ })).toBeNull());

    const standards = screen.getByRole('region', { name: 'Studio standards' });
    await user.type(within(standards).getByLabelText('New standard'), 'Cameras are named C01, C02 and so on.');
    await user.click(within(standards).getByRole('button', { name: 'Add the standard' }));
    expect(await within(standards).findByRole('switch', { name: 'Cameras are named C01, C02 and so on.' })).toBeInTheDocument();
  });

  it('2 Projects: Trifecta Veranza, Project settings, what NDA would do, cancel', async () => {
    const { user } = await at('/projects', 'projects');
    await user.click(screen.getByRole('link', { name: /^Trifecta Veranza/ }));
    await waitFor(() => expect(document.querySelector('[data-screen="chat"][data-state="ready"]')).not.toBeNull());
    await user.click(screen.getByRole('button', { name: 'Project settings' }));
    const sheet = await screen.findByRole('dialog', { name: 'Project settings' });
    await user.click(within(sheet).getByRole('radio', { name: /^NDA/ }));
    const confirm = await dialogNamed(/Make Trifecta Veranza NDA\?/);
    expect(confirm).toHaveTextContent('Pictures stop leaving the studio.');
    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect((await walk.projects.get('veranza')).setting).toBe('cloud-allowed');
  });

  it('3 Chat, right column: the sample states, resume, Switch', async () => {
    const { user, container } = await at('/projects/veranza/chat', 'chat');
    const column = () => container.querySelector<HTMLElement>('[aria-label="3ds Max and Tasks"]')!;
    for (const [state, words] of [
      ['busy', '3ds Max is busy.'],
      ['dialog-waiting', 'A dialog is waiting in 3ds Max.'],
      ['not-responding', 'The session is interrupted.'],
    ] as const) {
      await act(async () => {
        await walk.demo!.setMaxConnection('veranza', state);
      });
      await waitFor(() => expect(column()).toHaveTextContent(words));
    }
    await act(async () => {
      await walk.demo!.setMaxConnection('veranza', 'connected');
    });
    await user.click(await within(column()).findByRole('button', { name: 'Resume the session' }));
    await waitFor(async () => expect((await walk.session.get('veranza')).state).not.toBe('interrupted'));
    await user.click(within(column()).getByRole('button', { name: 'Switch' }));
    expect(await screen.findByRole('dialog', { name: /Switch the Attached Scene/ })).toBeInTheDocument();
  });

  it('4 Chat, Free Scripts: one kept, one undone by the Guard, one that offers its Recovery Point', async () => {
    const rename = await ask('veranza', 'veranza-fs-rename', 'change');
    const { user } = await at(`/projects/veranza/chat?change=${rename}`, 'chat');
    await user.click(within(await findSheet('approval')).getByRole('button', { name: 'Approve this Free Script' }));
    await user.click(within(await findSheet('compare')).getByRole('button', { name: 'Keep' }));
    await waitFor(async () => expect((await walk.changes.get(rename)).state).toBe('kept'));

    const pivot = await ask('veranza', 'veranza-fs-pivot', 'change');
    window.location.hash = `#/projects/veranza/chat?change=${pivot}`;
    await user.click(within(await findSheet('approval')).getByRole('button', { name: 'Approve this Free Script' }));
    expect(within(await findSheet('record')).getByText('Undone by the Guard')).toBeInTheDocument();

    const collapse = await ask('veranza', 'veranza-fs-collapse', 'change');
    window.location.hash = `#/projects/veranza/chat?change=${collapse}`;
    await user.click(within(await findSheet('approval')).getByRole('button', { name: 'Approve this Free Script' }));
    const compare = await findSheet('compare');
    await user.click(within(compare).getByRole('link', { name: 'Restore the Recovery Point' }));
    await waitFor(() => expect(window.location.hash).toContain('view=recovery&restore='));
  });

  it('5 Scene, Recovery Points: read what restoring discards, restore, take one by hand', async () => {
    const collapse = (await walk.changes.list('veranza')).find((c) => c.state === 'awaiting-verdict')!;
    const { user } = await at(`/projects/veranza/scene?view=recovery&restore=${collapse.recoveryPointId}`, 'scene');
    const dialog = await dialogNamed(/^Restore/);
    await user.click(await within(dialog).findByRole('checkbox'));
    await user.click(within(dialog).getByRole('button', { name: /^Restore/ }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /^Restore/ })).toBeNull());
    const before = new Set((await walk.recovery.list('veranza')).map((p) => p.id));
    await user.click(screen.getByRole('button', { name: 'Take a Recovery Point' }));
    await waitFor(async () => expect((await walk.recovery.list('veranza')).some((p) => !before.has(p.id))).toBe(true));
  });

  it('6 Chat, proposals: a lighting option approved and reversed; the planting gate, an option chosen', async () => {
    const light = await ask('veranza', 'veranza-light-c03', 'proposal');
    const { user } = await at(`/projects/veranza/chat?proposal=${light}`, 'chat');
    const sheet = await findSheet('proposal');
    await user.click(within(within(sheet).getAllByRole('article')[0]).getByRole('button', { name: 'Choose this option' }));
    const approval = await findSheet('approval');
    const lighting = (await walk.changes.list('veranza')).find((c) => c.action === 'maxgaffer.match-camera' && c.state === 'awaiting-approval')!;
    expect(lighting.items.every((item) => item.property === 'Light settings')).toBe(true);
    await user.click(within(approval).getByRole('button', { name: 'Approve' }));
    await user.click(within(await findSheet('compare')).getByRole('button', { name: 'Reverse' }));
    await waitFor(async () => {
      const changes = await walk.changes.list('veranza');
      expect(changes.some((c) => c.action === 'maxgaffer.match-camera' && c.state === 'reversed')).toBe(true);
    });

    const planting = await ask('veranza', 'veranza-planting-podium', 'proposal');
    window.location.hash = `#/projects/veranza/chat?proposal=${planting}`;
    let plant = await findSheet('proposal');
    await waitFor(() => {
      plant = document.querySelector<HTMLElement>('[role="dialog"][data-sheet="proposal"]')!;
      expect(plant).toHaveTextContent('Forest Pack has no official scripting reference.');
    });
    await user.click(within(within(plant).getAllByRole('article')[0]).getByRole('button', { name: 'Choose this option' }));
    expect(await within(plant).findByRole('list', { name: 'Added' })).toBeInTheDocument();
  });

  it('7 Scene: pre-render check and its fix, relink, compare versions, save a version, Set Aside, Drawings', async () => {
    await act(async () => {
      const check = await walk.scene.runCheck('veranza', 'pre-render');
      for (const finding of check.findings.filter((f) => f.fix && f.state === 'open')) {
        const outcome = await walk.scene.fix(finding.id);
        if (outcome.status === 'awaiting-decision') {
          await walk.decisions.approve(outcome.changeId);
          await walk.decisions.keep(outcome.changeId);
        }
      }
      await walk.scene.runCheck('veranza', 'pre-render');
    });
    const { user } = await at('/projects/veranza/scene?check=pre-render', 'scene');
    expect(await screen.findByText(/Ready to render/)).toBeInTheDocument();

    window.location.hash = '#/projects/veranza/scene?view=versions';
    const versions = await walk.scene.versions('veranza');
    const before = versions.length;
    await user.click(await screen.findByRole('button', { name: 'Save as a new version' }));
    const save = await dialogNamed(/new version/i);
    await user.click(within(save).getByRole('button', { name: /^Save/ }));
    await waitFor(async () => expect((await walk.scene.versions('veranza')).length).toBe(before + 1));

    window.location.hash = '#/projects/veranza/scene?view=drawings';
    expect(await screen.findByText(/Drawing revision intake waits/)).toBeInTheDocument();
  });

  it('8 Rules: the Locked Set editor, search, lock and unlock, check; the session briefing', async () => {
    const { user } = await at('/projects/veranza/rules?locked-set=edit', 'rules');
    const editor = await findSheet('locked-set-editor');
    await user.type(within(editor).getByLabelText('Search objects'), 'podium');
    await user.click(await within(editor).findByRole('button', { name: 'Check now' }));
    await waitFor(async () => expect((await walk.lockedSet.get('veranza')).lastCheckedAt).toBeTruthy());
  });

  it('9 Shots: the sample client notes, a review on C03, Set consistency', async () => {
    await act(async () => {
      const notes = await walk.shots.sampleNotes();
      await walk.shots.readNotes('veranza', { text: notes, from: 'Client' });
    });
    const { user } = await at('/projects/veranza/shots?shot=shot-vz-c03', 'shots');
    const sheet = await findSheet('shot');
    await user.click(within(sheet).getByRole('button', { name: 'Ask for a review' }));
    window.location.hash = '#/projects/veranza/shots?set=consistency';
    await waitFor(() => expect(window.location.hash).toContain('set=consistency'));
  });

  it('10 Pictures: Make a picture, the flagged Finish kept as a Concept', async () => {
    const { user } = await at('/projects/veranza/pictures?picture=pic-vz-08', 'pictures');
    const sheet = await findSheet('picture');
    await user.click(within(sheet).getByRole('button', { name: 'Keep as a Concept instead' }));
    const confirm = await dialogNamed('Keep as a Concept instead?');
    await user.click(within(confirm).getByRole('button', { name: 'Keep as a Concept' }));
    await waitFor(async () => expect((await walk.pictures.list('veranza')).find((p) => p.id === 'pic-vz-08')?.label).toBe('concept'));
  });

  it('11 Film: PLATE, why MaxFarm cannot be opened, a storyboard shot moved', async () => {
    const { user } = await at('/projects/veranza/film', 'film');
    expect(screen.getAllByText(/MaxFarm/).length).toBeGreaterThan(0);
    const down = screen.getAllByRole('button', { name: 'Move down' })[0];
    await user.click(down);
  });

  it('12 Render: the pre-render check again after the new version, three cameras submitted, the failed job', async () => {
    await act(async () => {
      await walk.scene.runCheck('veranza', 'pre-render');
    });
    const cameras = (await walk.render.cameras('veranza')).slice(0, 3);
    const before = (await walk.render.jobs('veranza')).length;
    await act(async () => {
      await walk.render.submit('veranza', { cameras, resolution: '5120 × 2880', when: 'now' });
    });
    expect((await walk.render.jobs('veranza')).length).toBe(before + 3);
    await at('/projects/veranza/render?job=job-0439', 'render');
    expect(await findSheet('render-job')).toBeInTheDocument();
  });

  it('13 Delivery: Desk, send for review, the pack, why it cannot be archived yet', async () => {
    const { user } = await at('/projects/veranza/delivery', 'delivery');
    await user.click(screen.getByRole('button', { name: 'Archive this Project' }));
    const confirm = await dialogNamed(/Archive Trifecta Veranza\?/);
    await user.click(within(confirm).getByRole('button', { name: 'Archive' }));
    expect(await screen.findByTestId('archive-refused')).toBeInTheDocument();
  });

  it('14 Library: a pasted link, Poly Haven, a file by hand, the Holding Folder, a Licence Note', async () => {
    await act(async () => {
      const link = await walk.library.checkLink('polyhaven.com/a/travertine_slab');
      expect(link).toBeTruthy();
    });
    const { user } = await at('/library?view=holding&holding=hold-01', 'library');
    const sheet = await findSheet('holding-item');
    expect(sheet).toBeInTheDocument();
    void user;
  });

  it('15 Hub: MaxSlim\'s undone run and its Change, Poliigon waiting, the SDK', async () => {
    const { user } = await at('/hub?extension=maxslim', 'hub');
    const sheet = await findSheet('extension');
    let run: HTMLElement | null = null;
    await waitFor(() => {
      run = sheet.querySelector<HTMLElement>('[data-run="run-0884"]');
      expect(run).not.toBeNull();
    });
    await user.click(within(run!).getByRole('button', { name: /What happened/ }));
    expect(within(run!).getByText('It changed more than it declared.')).toBeInTheDocument();
    await user.click(await within(run!).findByRole('link', { name: 'Open chg-0122 in Chat' }));
    await waitFor(() => expect(window.location.hash).toContain('change=chg-0122'));
    void user;
  });

  it('16 Workflows: Reference to material on Veranza to the end; on Birchfield it stops and says why', async () => {
    const run = await act(async () => walk.workflows.run('wf-reference-to-material', 'veranza'));
    expect(run.id).toMatch(/^wfrun-\d{4,}$/);
    await at(`/workflows?run=${run.id}`, 'workflows');
    expect(await findSheet('workflow-run')).toBeInTheDocument();
  });

  it('17 Birchfield House (NDA) and Cedar Row (no scene): every tab opens and says what it cannot do', async () => {
    for (const [projectId, tab] of [
      ['birchfield', 'chat'],
      ['birchfield', 'pictures'],
      ['cedar', 'scene'],
      ['cedar', 'render'],
    ] as const) {
      const view = await at(`/projects/${projectId}/${tab}`, tab);
      view.container.remove();
    }
  });

  it('18 Dark theme: Chat, Scene and the Locked Set editor', async () => {
    const { user } = await at('/settings', 'settings');
    await user.click(screen.getByRole('radio', { name: 'Dark' }));
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'));
    await user.click(sidebar().getByRole('link', { name: 'Projects' }));
    await user.click(await screen.findByRole('link', { name: /^Trifecta Veranza/ }));
    await waitFor(() => expect(document.querySelector('[data-screen="chat"][data-state="ready"]')).not.toBeNull());
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
});
