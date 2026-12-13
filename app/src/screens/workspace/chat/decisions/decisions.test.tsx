// The decision sheet's strictest case on a sample Guard: a Free Script read before approval, its four steps,
// the Guard's after-check (unchanged, undone, Recovery Point offered), how a Change was reversed, and
// Approve and Reverse waiting while 3ds Max is not free.

import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../../../App';
import { createSampleGuard } from '../../../../guard/sample';
import type { SampleGuard } from '../../../../guard/client';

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

const fresh = (applyStepMs = 0) => createSampleGuard({ latencyMs: 0, applyStepMs });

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
    { timeout: 4000 },
  );
  return found as unknown as HTMLElement;
}

/** Sends a Free Script sample request and answers the id of the Change it made. */
async function freeScript(guard: SampleGuard, requestId: string): Promise<string> {
  await guard.conversation.send('veranza', { text: '', suggestionId: requestId });
  const { messages } = await guard.conversation.get('veranza');
  const block = messages[messages.length - 1].blocks.find((b) => b.type === 'change');
  if (!block || block.type !== 'change') throw new Error('no Change in the reply');
  return block.changeId;
}

describe('Free Script approval', () => {
  it('shows the script, its purpose, the strict facts and no list of changes; the Standing Approval is disabled', async () => {
    const guard = fresh();
    const id = await freeScript(guard, 'veranza-fs-rename');
    await mount(`/projects/veranza/chat?change=${id}`, guard);
    const dialog = await findSheet('approval');
    const d = within(dialog);
    const script = d.getByRole('region', { name: 'What it would run' });
    expect(within(script).getByText('MAXScript · 5 lines')).toBeInTheDocument();
    expect(script.querySelectorAll('.script__line')).toHaveLength(5);
    expect(within(script).getByText('-- Rename the west facade objects by level')).toBeInTheDocument();
    expect(d.getByText('Put the level number in the name of each west facade object.')).toBeInTheDocument();
    expect(d.getByText(/not checked/)).toBeInTheDocument();
    expect(d.getByText('A Free Script cannot say what it will do before it runs. So:')).toBeInTheDocument();
    for (const fact of [
      'you read it',
      'a Recovery Point is taken first',
      'the Locked Set is compared before and after',
      'it is never covered by a Standing Approval',
    ]) {
      expect(d.getByText(fact)).toBeInTheDocument();
    }
    expect(d.getByText('A Free Script cannot list what it will change.')).toBeInTheDocument();
    expect(d.queryByRole('table')).toBeNull();
    const standing = d.getByRole('checkbox', { name: 'Give a Standing Approval for this session' });
    expect(standing).toBeDisabled();
    expect(d.getByText('A Free Script is approved one at a time.')).toBeInTheDocument();
    expect(d.getByRole('button', { name: 'Approve this Free Script' })).toBeEnabled();
    expect(d.queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  it('the progress sheet shows the four strict steps, then the Recovery Point taken before it', async () => {
    const guard = fresh(60);
    const id = await freeScript(guard, 'veranza-fs-rename');
    const { user } = await mount(`/projects/veranza/chat?change=${id}`, guard);
    const dialog = await findSheet('approval');
    await user.click(within(dialog).getByRole('button', { name: 'Approve this Free Script' }));
    const progress = await findSheet('progress');
    const steps = within(progress).getByRole('list', { name: 'Apply steps' });
    expect(within(steps).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Taking a Recovery Point',
      'Applying in 3ds Max as one undo step',
      'Comparing the Locked Set before and after',
      'Rendering the after region',
    ]);
    const compare = await findSheet('compare');
    const c = within(compare);
    expect(await c.findByText('Recovery Point taken before it')).toBeInTheDocument();
    const change = await guard.changes.get(id);
    const point = (await guard.recovery.list('veranza')).find((p) => p.id === change.recoveryPointId)!;
    expect(point.reason).toBe('before-free-script');
    expect(c.getByText(point.fileName)).toBeInTheDocument();
    const check = c.getByRole('region', { name: 'After-check' });
    expect(within(check).getByText('Unchanged')).toBeInTheDocument();
    expect(within(check).getByText('Could not say what it would do')).toBeInTheDocument();
    expect(c.getByRole('button', { name: 'Keep' })).toBeEnabled();
    expect(c.getByRole('button', { name: 'Reverse' })).toBeDisabled();
  });

  it('a script that moves a locked object ends "Undone by the Guard", naming it, with no Keep or Reverse', async () => {
    const guard = fresh();
    const id = await freeScript(guard, 'veranza-fs-pivot');
    const { user } = await mount(`/projects/veranza/chat?change=${id}`, guard);
    await user.click(within(await findSheet('approval')).getByRole('button', { name: 'Approve this Free Script' }));
    const record = await findSheet('record');
    const r = within(record);
    const notice = r.getByText('Undone by the Guard').closest('.notice') as HTMLElement;
    expect(notice).toHaveTextContent('Podium_Wall_East');
    expect(r.getByText('Differs: Podium_Wall_East (Pivot)')).toBeInTheDocument();
    expect(r.getByText('Undone by the Guard after its check')).toBeInTheDocument();
    expect(r.queryByRole('button', { name: 'Keep' })).toBeNull();
    expect(r.queryByRole('button', { name: 'Reverse' })).toBeNull();
  });

  it('a script whose undo fails offers the Recovery Point; Keep is disabled with the reason', async () => {
    const guard = fresh();
    const id = await freeScript(guard, 'veranza-fs-collapse');
    const { user } = await mount(`/projects/veranza/chat?change=${id}`, guard);
    await user.click(within(await findSheet('approval')).getByRole('button', { name: 'Approve this Free Script' }));
    const compare = await findSheet('compare');
    const c = within(compare);
    const keep = c.getByRole('button', { name: 'Keep' });
    expect(keep).toBeDisabled();
    expect(keep).toHaveAccessibleDescription('The Locked Set differs.');
    expect(c.getByText('Undo did not put the Locked Set back')).toBeInTheDocument();
    const change = await guard.changes.get(id);
    const restore = c.getByRole('link', { name: 'Restore the Recovery Point' });
    expect(restore).toHaveAttribute('href', `#/projects/veranza/scene?view=recovery&restore=${change.recoveryPointId}`);
    expect(c.getByRole('link', { name: 'See the Recovery Point' })).toHaveAttribute('href', restore.getAttribute('href'));
  });
});

describe('Records say how a Change was reversed', () => {
  it('chg-0122: undone by the Guard after its check, MaxSlim changed more than it declared', async () => {
    await mount('/projects/veranza/chat?change=chg-0122');
    const record = await findSheet('record');
    const r = within(record);
    expect(r.getByText('Undone by the Guard after its check')).toBeInTheDocument();
    expect(r.getByText('Undone by the Guard')).toBeInTheDocument();
    expect(r.getByText('Changed more than it declared: Canopy_Fascia_02, Balcony_Railing_L07')).toBeInTheDocument();
  });

  it('chg-0128: a kept Free Script shows its script, its Recovery Point and an unchanged after-check', async () => {
    await mount('/projects/veranza/chat?change=chg-0128');
    const record = await findSheet('record');
    const r = within(record);
    expect(r.getByRole('region', { name: 'What it would run' })).toBeInTheDocument();
    expect(await r.findByText('Veranza_Tower_A_v14_recovery_07.max')).toBeInTheDocument();
    expect(r.getByText('Unchanged')).toBeInTheDocument();
    expect(r.queryByText('How it was reversed')).toBeNull();
  });

  it('a Change reversed from its record says so', async () => {
    const guard = fresh();
    await guard.decisions.approve('chg-0147');
    await guard.decisions.reverse('chg-0147');
    await mount('/projects/veranza/chat?change=chg-0147', guard);
    expect(within(await findSheet('record')).getByText('From its Change Record')).toBeInTheDocument();
  });

  it('a Change reversed by restoring a Recovery Point says so', async () => {
    const guard = fresh();
    await guard.decisions.approve('chg-0147');
    await guard.decisions.keep('chg-0147');
    const [today] = await guard.recovery.list('veranza');
    await guard.recovery.restore(today.id, { confirm: true });
    await mount('/projects/veranza/chat?change=chg-0147', guard);
    expect(within(await findSheet('record')).getByText('By a Recovery Point')).toBeInTheDocument();
  });
});

describe('Deciding while 3ds Max is not free', () => {
  const cases: [string, (g: SampleGuard) => Promise<unknown>, string][] = [
    ['busy', (g) => g.demo.setMaxConnection('veranza', 'busy'), '3ds Max is busy. Sthyra OS never interrupts it.'],
    [
      'a dialog waiting',
      (g) => g.demo.setMaxConnection('veranza', 'dialog-waiting'),
      'A dialog is waiting in 3ds Max. Answer it there first.',
    ],
    ['not responding', (g) => g.demo.setMaxConnection('veranza', 'not-responding'), '3ds Max is not responding.'],
    ['not running', (g) => g.demo.setMaxRunning(false), '3ds Max is not connected.'],
  ];

  for (const [name, put, sentence] of cases) {
    it(`Approve waits with the reason when 3ds Max is ${name}; Reject stays`, async () => {
      const guard = fresh();
      await put(guard);
      await mount('/projects/veranza/chat?change=chg-0147', guard);
      const dialog = await findSheet('approval');
      const approve = within(dialog).getByRole('button', { name: 'Approve' });
      await waitFor(() => expect(approve).toBeDisabled());
      expect(approve).toHaveAccessibleDescription(sentence);
      expect(within(dialog).getByRole('button', { name: 'Reject' })).toBeEnabled();
    });
  }

  it('the sheet follows 3ds Max: Approve comes back when it is free again', async () => {
    const guard = fresh();
    await guard.demo.setMaxConnection('veranza', 'busy');
    await mount('/projects/veranza/chat?change=chg-0147', guard);
    const dialog = await findSheet('approval');
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Approve' })).toBeDisabled());
    await act(async () => {
      await guard.demo.setMaxConnection('veranza', 'connected');
    });
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Approve' })).toBeEnabled());
  });

  it('on busy Alder, Reverse waits with the reason and Keep still works', async () => {
    const { user, guard } = await mount('/projects/alder/chat?change=chg-0061');
    const compare = await findSheet('compare');
    const reverse = within(compare).getByRole('button', { name: 'Reverse' });
    await waitFor(() => expect(reverse).toHaveAccessibleDescription('3ds Max is busy. Sthyra OS never interrupts it.'));
    expect(reverse).toBeDisabled();
    await user.click(within(compare).getByRole('button', { name: 'Keep' }));
    await findSheet('record');
    expect((await guard.changes.get('chg-0061')).state).toBe('kept');
  });
});

describe('An approval put back', () => {
  it('3ds Max went busy while it was applied: the sheet says why, the card and History read as waiting again', async () => {
    const guard = fresh(80);
    const { user, container } = await mount('/projects/veranza/chat?change=chg-0147', guard);
    await user.click(within(await findSheet('approval')).getByRole('button', { name: 'Approve' }));
    await act(async () => {
      await guard.demo.setMaxConnection('veranza', 'busy');
    });
    const sheet = await findSheet('approval');
    const notice = await within(sheet).findByTestId('approval-error', {}, { timeout: 4000 });
    // Either the approve call itself or History's put-back line carries the reason; the sheet shows it.
    expect(notice).toHaveTextContent(/^Not applied.*3ds Max is busy/);
    expect((await guard.changes.get('chg-0147')).state).toBe('awaiting-approval');
    const card = container.querySelector<HTMLElement>('[data-block="change"][data-change-id="chg-0147"]')!;
    expect(card).toHaveTextContent('Waiting for a decision');
    const history = await guard.history.list('veranza', { kinds: ['refusal'] });
    expect(history[0].summary).toMatch(/^chg-0147 was not applied:/);
  });
});
