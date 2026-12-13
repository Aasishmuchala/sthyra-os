// The Chat tab end to end on a zero-latency sample Guard: the worked example, the approval sheet,
// the compare view, Keep, Reverse, Reject, Standing Approval, refusals, the composer and the side panels.

import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../../App';
import { createSampleGuard } from '../../../guard/sample';
import type { SampleGuard } from '../../../guard/client';

let errorSpy: ReturnType<typeof vi.spyOn>;
let warnSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  errorSpy = vi.spyOn(console, 'error');
  warnSpy = vi.spyOn(console, 'warn');
});

afterEach(async () => {
  // Let late loads settle inside act, then fail on anything React or the app reported.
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

async function mount(path: string, guard: SampleGuard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 })) {
  window.location.hash = `#${path}`;
  const user = userEvent.setup();
  const view = render(<App guard={guard} />);
  await waitFor(
    () => {
      expect(view.container.querySelector('[data-screen="chat"][data-state="ready"]')).not.toBeNull();
    },
    { timeout: 3000 },
  );
  return { user, guard, container: view.container };
}

function sheet(name: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[role="dialog"][data-sheet="${name}"]`);
}

async function findSheet(name: string): Promise<HTMLElement> {
  let found: HTMLElement | null = null;
  await waitFor(
    () => {
      found = sheet(name);
      expect(found).not.toBeNull();
    },
    { timeout: 3000 },
  );
  return found as unknown as HTMLElement;
}

function changeCard(container: HTMLElement, id: string): HTMLElement {
  const card = container.querySelector<HTMLElement>(`[data-block="change"][data-change-id="${id}"]`);
  if (!card) throw new Error(`No card for ${id}`);
  return card;
}

function suggestion(name: string) {
  return within(screen.getByTestId('suggestions')).findByRole('button', { name });
}

async function openApproval(user: ReturnType<typeof userEvent.setup>, container: HTMLElement) {
  await user.click(within(changeCard(container, 'chg-0147')).getByRole('button', { name: 'Review and decide' }));
  return screen.findByRole('dialog', { name: 'Your decision' });
}

describe('Chat tab', () => {
  it('1 shows the worked example: four messages, the plan, the quote and the Change card', async () => {
    const { container } = await mount('/projects/veranza/chat');
    expect(container.querySelectorAll('[data-message-id]')).toHaveLength(4);
    const plan = container.querySelector<HTMLElement>('[data-block="plan"]');
    expect(plan).not.toBeNull();
    expect(plan!.querySelectorAll('.plan-step')).toHaveLength(3);
    const quote = container.querySelector<HTMLElement>('[data-block="quote"]');
    expect(within(quote!).getAllByText('$0.35').length).toBeGreaterThan(0);
    expect(within(changeCard(container, 'chg-0147')).getByRole('button', { name: 'Review and decide' })).toBeInTheDocument();
  });

  it('2 opens the approval sheet with the objects, values and Attached Scene, and sets the address', async () => {
    const { user, container } = await mount('/projects/veranza/chat');
    const dialog = await openApproval(user, container);
    expect(dialog).toHaveAttribute('data-sheet', 'approval');
    const d = within(dialog);
    for (const name of ['Facade_Cladding_West_T1', 'Facade_Cladding_West_T2', 'Facade_Cladding_West_Return']) {
      expect(d.getByText(name)).toBeInTheDocument();
    }
    expect(d.getAllByText('Terracotta_Ribbed_Red')).toHaveLength(2);
    expect(d.getByText('Terracotta_Ribbed_Dark')).toBeInTheDocument();
    expect(d.getAllByText('Travertine_Veranza_01').length).toBeGreaterThanOrEqual(3);
    expect(d.getAllByText(/Veranza_Tower_A_v14\.max/).length).toBeGreaterThan(0);
    expect(d.getByText('Only a person can approve a Change. The AI asked for this; it cannot approve it.')).toBeInTheDocument();
    expect(window.location.hash).toContain('change=chg-0147');
  });

  it('3 Approve flows into compare; the divider moves by keyboard; Keep writes the record and History', async () => {
    const { user, guard, container } = await mount('/projects/veranza/chat');
    const dialog = await openApproval(user, container);
    await user.click(within(dialog).getByRole('button', { name: 'Approve' }));
    const compare = await findSheet('compare');
    const slider = within(compare).getByRole('slider', { name: 'Before and after divider' });
    expect(slider).toHaveAttribute('aria-valuenow', '50');
    act(() => slider.focus());
    await user.keyboard('{ArrowRight}');
    expect(slider).toHaveAttribute('aria-valuenow', '55');
    await user.keyboard('{End}');
    expect(slider).toHaveAttribute('aria-valuenow', '100');
    await user.keyboard('{Home}');
    expect(slider).toHaveAttribute('aria-valuenow', '0');

    await user.click(within(compare).getByRole('button', { name: 'Keep' }));
    await findSheet('record');
    await waitFor(() => expect(container.querySelector('[data-block="outcome"][data-verdict="kept"]')).not.toBeNull());
    const history = await guard.history.list('veranza');
    expect(history[0].kind).toBe('kept');
  });

  it('4 Approve then Reverse shows the reversed outcome and the card offers the record', async () => {
    const { user, container } = await mount('/projects/veranza/chat');
    const dialog = await openApproval(user, container);
    await user.click(within(dialog).getByRole('button', { name: 'Approve' }));
    const compare = await findSheet('compare');
    await user.click(within(compare).getByRole('button', { name: 'Reverse' }));
    await findSheet('record');
    await waitFor(() => expect(container.querySelector('[data-block="outcome"][data-verdict="reversed"]')).not.toBeNull());
    expect(within(changeCard(container, 'chg-0147')).getByRole('button', { name: 'View Change Record' })).toBeInTheDocument();
  });

  it('5 Reject closes the sheet, tags the card Rejected and changes nothing in the scene', async () => {
    const { user, guard, container } = await mount('/projects/veranza/chat');
    const dialog = await openApproval(user, container);
    await user.click(within(dialog).getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(within(changeCard(container, 'chg-0147')).getByText('Rejected')).toBeInTheDocument());
    expect(await screen.findByText('Rejected. Nothing changed in the scene.')).toBeInTheDocument();
    expect(window.location.hash).not.toContain('change=');
    expect(await guard.changes.record('chg-0147')).toBeNull();
    const look = await guard.tools.submit({ projectId: 'veranza', role: 'coordinator', requestKind: 'typed-action', action: 'selection.read' });
    expect(look.status).toBe('done');
    if (look.status === 'done') {
      expect(look.rows.map((r) => r.value)).toEqual(['Terracotta_Ribbed_Red', 'Terracotta_Ribbed_Red', 'Terracotta_Ribbed_Dark']);
    }
  });

  it('6 a Standing Approval lets the next matching Change apply without the approval sheet', async () => {
    const { user, container } = await mount('/projects/veranza/chat');
    const dialog = await openApproval(user, container);
    await user.click(within(dialog).getByRole('checkbox', { name: 'Give a Standing Approval for this session' }));
    await user.click(within(dialog).getByRole('button', { name: 'Approve' }));
    const compare = await findSheet('compare');
    await user.click(within(compare).getByRole('button', { name: 'Keep' }));
    const record = await findSheet('record');
    await user.click(within(record).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await user.click(await suggestion('Try a warmer travertine on the same wall'));
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Open comparison' })).toHaveLength(1));
    expect(screen.queryByRole('dialog')).toBeNull();
    const standing = await screen.findByRole('list', { name: 'Standing Approvals' });
    expect(within(standing).getAllByRole('listitem')).toHaveLength(1);
    expect(within(standing).getByText(/West facade cladding/)).toBeInTheDocument();
  });

  it('7 a request on the Locked Set is refused by the Guard', async () => {
    const { user, container } = await mount('/projects/veranza/chat');
    await user.click(await suggestion('Move the podium wall 300 mm east'));
    await waitFor(() => expect(container.querySelector('.msg-refusal')).not.toBeNull());
    const refusal = container.querySelector<HTMLElement>('.msg-refusal')!;
    expect(refusal).toHaveTextContent('Refused by the Guard');
    expect(refusal).toHaveTextContent('Podium_Wall_East');
    expect(within(refusal).getByRole('link', { name: 'Open Rules' })).toHaveAttribute('href', '#/projects/veranza/rules');
  });

  it('8 an address with a Change waiting for a verdict opens the compare view directly', async () => {
    await mount('/projects/alder/chat?change=chg-0061');
    const compare = await findSheet('compare');
    expect(within(compare).getByRole('slider', { name: 'Before and after divider' })).toBeInTheDocument();
    expect(within(compare).getByRole('button', { name: 'Keep' })).toBeInTheDocument();
    expect(within(compare).getByRole('button', { name: 'Reverse' })).toBeInTheDocument();
  });

  it('9 on an NDA Project: a Set Aside has no Standing Approval, and a Finish is refused', async () => {
    const { user, container } = await mount('/projects/birchfield/chat');
    await user.click(await suggestion('Set the site hoarding aside'));
    const button = await screen.findByRole('button', { name: 'Review and decide' });
    await user.click(button);
    const dialog = await screen.findByRole('dialog', { name: 'Your decision' });
    expect(within(dialog).getByRole('checkbox', { name: 'Give a Standing Approval for this session' })).toBeDisabled();
    expect(within(dialog).getByText('Removing objects is approved one at a time.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await user.click(await suggestion('Make a Finish from the latest render'));
    await waitFor(() => expect(container.querySelector('.msg-refusal')).not.toBeNull());
    expect(container.querySelector('.msg-refusal')).toHaveTextContent('NDA Project');
  });

  it('10 sending a typed message adds it and the sample reply', async () => {
    const { user } = await mount('/projects/veranza/chat');
    const box = screen.getByRole('textbox', { name: 'Message the Coordinator' });
    const send = screen.getByRole('button', { name: 'Send' });
    expect(send).toBeDisabled();
    await user.type(box, 'add a bench by the podium');
    expect(send).toBeEnabled();
    await user.click(send);
    expect(await screen.findByText('add a bench by the podium')).toBeInTheDocument();
    expect(await screen.findByText(/This is sample data/)).toBeInTheDocument();
    expect(box).toHaveValue('');
  });

  it('12 locking a facade object while the sheet is open marks it and disables the Standing Approval', async () => {
    const { user, guard, container } = await mount('/projects/veranza/chat');
    const dialog = await openApproval(user, container);
    const checkbox = within(dialog).getByRole('checkbox', { name: 'Give a Standing Approval for this session' });
    expect(checkbox).toBeEnabled();
    expect(within(dialog).queryByText('In the Locked Set')).toBeNull();
    await act(async () => {
      await guard.lockedSet.lock('veranza', ['obj-vz-2041']);
    });
    await waitFor(() => {
      const open = screen.getByRole('dialog', { name: 'Your decision' });
      expect(within(open).getAllByText('In the Locked Set')).toHaveLength(1);
      expect(within(open).getByRole('checkbox', { name: 'Give a Standing Approval for this session' })).toBeDisabled();
      expect(within(open).getByText('1 of these objects are in the Locked Set.')).toBeInTheDocument();
    });
  });

  it('13 approve refused on the Locked Set shows the reason in the sheet, which stays on the approval view', async () => {
    const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    await guard.lockedSet.unlock('veranza', ['obj-vz-0007']);
    const out = await guard.tools.submit({
      projectId: 'veranza',
      role: 'modelling',
      requestKind: 'typed-action',
      action: 'object.transform',
      objectIds: ['obj-vz-0007'],
      values: { position: '41500, 8650, 0' },
    });
    if (out.status !== 'awaiting-decision') throw new Error(`expected awaiting-decision, got ${out.status}`);
    await guard.lockedSet.lock('veranza', ['obj-vz-0007']);
    const { user } = await mount(`/projects/veranza/chat?change=${out.changeId}`, guard);
    const dialog = await findSheet('approval');
    await user.click(within(dialog).getByRole('button', { name: 'Approve' }));
    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent('Podium_Wall_East is in the Locked Set.');
    expect(alert.querySelector('.tone-danger')).not.toBeNull();
    expect(sheet('approval')).not.toBeNull();
    expect((await guard.changes.get(out.changeId)).state).toBe('awaiting-approval');
  });

  it('16 approve refused because the Extension was switched off shows the reason in the sheet, which stays on the approval view', async () => {
    // No seeded Change comes from an Extension Command, so the AI's side asks for one first.
    const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    const out = await guard.tools.submit({
      projectId: 'veranza',
      role: 'technical',
      requestKind: 'extension-command',
      action: 'maxslim.slim-scene',
      objectIds: ['obj-vz-2041', 'obj-vz-2042', 'obj-vz-2043'],
    });
    if (out.status !== 'awaiting-decision') throw new Error(`expected awaiting-decision, got ${out.status}`);
    const { user } = await mount(`/projects/veranza/chat?change=${out.changeId}`, guard);
    const dialog = await findSheet('approval');
    await act(async () => {
      await guard.hub.setExtensionEnabled('maxslim', false);
    });
    await user.click(within(dialog).getByRole('button', { name: 'Approve' }));
    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent('MaxSlim is switched off in the Hub.');
    expect(alert.querySelector('.tone-danger')).not.toBeNull();
    expect(sheet('approval')).not.toBeNull();
    expect((await guard.changes.get(out.changeId)).state).toBe('awaiting-approval');
  });

  it('17 an empty composer says why Send is disabled, to screen readers too', async () => {
    const { user } = await mount('/projects/veranza/chat');
    const send = screen.getByRole('button', { name: 'Send' });
    expect(send).toBeDisabled();
    expect(send).toHaveAccessibleDescription('Write a message or attach a file first.');
    await user.type(screen.getByRole('textbox', { name: 'Message the Coordinator' }), 'Hello');
    expect(send).toBeEnabled();
    expect(send).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByText('Write a message or attach a file first.')).toBeNull();
  });

  it('14 visiting an unknown Change twice says so twice and clears the address twice', async () => {
    await mount('/projects/veranza/chat?change=chg-9999');
    await waitFor(() => expect(screen.getAllByText('That Change is not in this Project.')).toHaveLength(1));
    await waitFor(() => expect(window.location.hash).not.toContain('change='));
    await act(async () => {
      window.location.hash = '#/projects/veranza/chat?change=chg-9999';
    });
    await waitFor(() => expect(screen.getAllByText('That Change is not in this Project.')).toHaveLength(2));
    await waitFor(() => expect(window.location.hash).not.toContain('change='));
  });

  it('15 previews of unsent attachments are revoked on leaving the Project; sent ones stay', async () => {
    let n = 0;
    const created = vi.fn(() => `blob:sample/${++n}`);
    const revoked = vi.fn();
    const urlApi = URL as unknown as { createObjectURL?: unknown; revokeObjectURL?: unknown };
    const saved = { create: urlApi.createObjectURL, revoke: urlApi.revokeObjectURL };
    urlApi.createObjectURL = created;
    urlApi.revokeObjectURL = revoked;
    try {
      const { user, container } = await mount('/projects/veranza/chat');
      const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
      await user.upload(input, new File(['a'], 'sent.png', { type: 'image/png' }));
      await user.click(screen.getByRole('button', { name: 'Send' }));
      await screen.findByText(/This is sample data/);
      await user.upload(input, new File(['b'], 'draft.png', { type: 'image/png' }));
      expect(created).toHaveBeenCalledTimes(2);
      expect(revoked).not.toHaveBeenCalled();
      await act(async () => {
        window.location.hash = '#/projects/alder/chat';
      });
      await waitFor(() => expect(revoked).toHaveBeenCalledWith('blob:sample/2'));
      expect(revoked).not.toHaveBeenCalledWith('blob:sample/1');
    } finally {
      urlApi.createObjectURL = saved.create;
      urlApi.revokeObjectURL = saved.revoke;
    }
  });

  it('18 "More sample requests" sits with the suggestions; a Free Script sent from it is approved and kept end to end', async () => {
    const { user, guard, container } = await mount('/projects/veranza/chat');
    const more = within(screen.getByTestId('suggestions')).getByRole('button', { name: 'More sample requests' });
    await user.click(more);
    const requests = await findSheet('requests');
    await user.click(await within(requests).findByRole('button', { name: 'Rename the facade objects by level' }));
    await waitFor(() => expect(sheet('requests')).toBeNull());
    await waitFor(() => expect(container.querySelectorAll('[data-block="change"]').length).toBeGreaterThan(1));
    const cards = container.querySelectorAll<HTMLElement>('[data-block="change"]');
    await user.click(within(cards[cards.length - 1]).getByRole('button', { name: 'Review and decide' }));
    const approval = await findSheet('approval');
    await user.click(within(approval).getByRole('button', { name: 'Approve this Free Script' }));
    const compare = await findSheet('compare');
    await user.click(within(compare).getByRole('button', { name: 'Keep' }));
    await findSheet('record');
    const id = cards[cards.length - 1].getAttribute('data-change-id')!;
    const change = await guard.changes.get(id);
    expect(change.state).toBe('kept');
    expect(change.afterCheck?.lockedSet).toBe('unchanged');
  });

  it('19 a proposal chosen from its card hands over to the approval sheet, and the address follows', async () => {
    const { user, container } = await mount('/projects/veranza/chat?requests=1');
    const requests = await findSheet('requests');
    await user.click(await within(requests).findByRole('button', { name: 'Match the light in this reference for camera C03' }));
    await waitFor(() => expect(container.querySelector('[data-block="proposal"]')).not.toBeNull());
    await user.click(within(container.querySelector<HTMLElement>('[data-block="proposal"]')!).getByRole('button', { name: 'Review the options' }));
    expect(window.location.hash).toContain('proposal=');
    const proposal = await findSheet('proposal');
    await user.click(within(within(proposal).getByRole('article', { name: 'Blue hour' })).getByRole('button', { name: 'Choose this option' }));
    const approval = await findSheet('approval');
    expect(within(approval).getByText('Match the reference light for C03: Blue hour')).toBeInTheDocument();
    expect(window.location.hash).toContain('change=');
    expect(window.location.hash).not.toContain('proposal=');
    await waitFor(() =>
      expect(container.querySelector('[data-block="proposal"]')).toHaveAttribute('data-proposal-state', 'chosen'),
    );
  });

  it('11 both side panels collapse to a rail and expand again', async () => {
    const { user } = await mount('/projects/veranza/chat');
    await user.click(screen.getByRole('button', { name: 'Collapse Project Explorer' }));
    expect(screen.queryByRole('complementary', { name: 'Project Explorer' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Expand Project Explorer' }));
    expect(screen.getByRole('complementary', { name: 'Project Explorer' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Collapse Max and Tasks' }));
    expect(screen.queryByRole('complementary', { name: '3ds Max and Tasks' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Expand Max and Tasks' }));
    expect(screen.getByRole('complementary', { name: '3ds Max and Tasks' })).toBeInTheDocument();
  });
});
