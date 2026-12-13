// Proposals in Chat on a sample Guard: the card, the sheet for each kind, choosing (a lighting option hands over
// to its approval; an Add says what it added), dismissing, an unknown id, and loading, error, empty and ready.

import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../../../App';
import { createSampleGuard } from '../../../../guard/sample';
import type { SampleGuard } from '../../../../guard/client';
import type { Proposal } from '../../../../guard/types';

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

/** Sends a sample request through the composer's "More sample requests" sheet and opens the proposal it made. */
async function askAndOpen(user: ReturnType<typeof userEvent.setup>, container: HTMLElement, label: string): Promise<HTMLElement> {
  await user.click(screen.getByRole('button', { name: 'More sample requests' }));
  const sheet = await findSheet('requests');
  await user.click(await within(sheet).findByRole('button', { name: label }));
  await waitFor(() => expect(document.querySelector('[data-sheet="requests"]')).toBeNull());
  let card: HTMLElement | null = null;
  await waitFor(() => {
    const cards = container.querySelectorAll<HTMLElement>('[data-block="proposal"]');
    card = cards[cards.length - 1] ?? null;
    expect(card).not.toBeNull();
  });
  await user.click(within(card as unknown as HTMLElement).getByRole('button', { name: 'Review the options' }));
  return findSheet('proposal');
}

function option(sheet: HTMLElement, name: string): HTMLElement {
  return within(sheet).getByRole('article', { name });
}

describe('Proposals', () => {
  it('a lighting proposal: card, reference, three options; choosing hands over to the approval of its Change', async () => {
    const { user, container, guard } = await mount('/projects/veranza/chat');
    const sheet = await askAndOpen(user, container, 'Match the light in this reference for camera C03');
    const card = container.querySelectorAll<HTMLElement>('[data-block="proposal"]');
    const last = card[card.length - 1];
    expect(last).toHaveTextContent('Proposal · Lighting match');
    expect(last).toHaveTextContent('3 options. Nothing runs until you choose.');

    const s = within(sheet);
    expect(s.getByText('A proposal never runs by itself. Choose one option, or dismiss it.')).toBeInTheDocument();
    expect(s.getByText('Reference: the podium entrance at dusk')).toBeInTheDocument();
    expect(s.getAllByRole('article')).toHaveLength(3);
    const warm = option(sheet, 'Warm dusk');
    expect(within(warm).getByRole('table', { name: 'What it changes' })).toHaveTextContent('Sun_Main');
    expect(within(warm).getByText('No cost')).toBeInTheDocument();

    await user.click(within(warm).getByRole('button', { name: 'Choose this option' }));
    const approval = await findSheet('approval');
    expect(document.querySelector('[data-sheet="proposal"]')).toBeNull();
    expect(window.location.hash).not.toContain('proposal=');
    const changeId = /change=([^&]+)/.exec(window.location.hash)?.[1];
    const change = await guard.changes.get(changeId!);
    expect(change.action).toBe('maxgaffer.match-camera');
    for (const name of ['Sun_Main', 'Light_Facade_Wash_01', 'Light_Facade_Wash_02', 'Light_Lobby_Cove_01']) {
      expect(within(approval).getByText(name)).toBeInTheDocument();
    }
  });

  it('a camera proposal: refused while MaxDirector is off and still open; once on, an Add that says what it added', async () => {
    const { user, container, guard } = await mount('/projects/veranza/chat');
    const sheet = await askAndOpen(user, container, 'Propose three cameras for the arrival court');
    await user.click(within(option(sheet, 'Low corner')).getByRole('button', { name: 'Choose this option' }));
    const alert = await within(sheet).findByRole('alert');
    expect(alert).toHaveTextContent('MaxDirector is switched off in the Hub.');
    expect(within(alert).getByRole('link', { name: 'Open the Hub' })).toHaveAttribute('href', '#/hub');
    expect(within(sheet).getAllByRole('button', { name: 'Choose this option' })).toHaveLength(3);

    await act(async () => {
      await guard.hub.setExtensionEnabled('maxdirector', true);
    });
    await user.click(within(option(sheet, 'Low corner')).getByRole('button', { name: 'Choose this option' }));
    expect(await within(sheet).findByText('Added. Nothing that existed was altered.')).toBeInTheDocument();
    expect(within(within(sheet).getByRole('list', { name: 'Added' })).getByText('Sthyra_Cam_Court_B')).toBeInTheDocument();
    expect(within(sheet).getByText('To remove them, ask in Chat to set them aside.')).toBeInTheDocument();
    expect(within(sheet).queryByRole('button', { name: 'Choose this option' })).toBeNull();
    expect(within(sheet).queryByRole('button', { name: 'Dismiss' })).toBeNull();
    expect(within(option(sheet, 'Low corner')).getByText('Chosen')).toBeInTheDocument();
    expect(sheet).toHaveAccessibleName('Three cameras for the arrival court');
  });

  it('a planting proposal shows its gate sentence as a warning and adds proxies', async () => {
    const { user, container } = await mount('/projects/veranza/chat');
    const sheet = await askAndOpen(user, container, 'Plant the podium garden like this reference');
    expect(
      within(sheet).getByText(
        'Forest Pack has no official scripting reference. Until a one-day test on the workstation passes, planting is placed as proxies.',
      ),
    ).toBeInTheDocument();
    await user.click(within(option(sheet, 'Olive grove')).getByRole('button', { name: 'Choose this option' }));
    const added = await within(sheet).findByRole('list', { name: 'Added' });
    expect(within(added).getAllByRole('listitem')).toHaveLength(8);
  });

  it('a component proposal shows its gate; Dismiss makes it read-only and the card says so', async () => {
    const { user, container } = await mount('/projects/veranza/chat');
    const sheet = await askAndOpen(user, container, 'Add a louvre screen to the plant room');
    expect(
      within(sheet).getByText('Simple repeating components only. Reshaping the building by instruction is not offered.'),
    ).toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: 'Dismiss' }));
    expect(await within(sheet).findByText('Dismissed. Nothing was added or changed.')).toBeInTheDocument();
    expect(within(sheet).queryByRole('button', { name: 'Choose this option' })).toBeNull();
    const cards = container.querySelectorAll<HTMLElement>('[data-block="proposal"]');
    await waitFor(() => expect(cards[cards.length - 1]).toHaveAttribute('data-proposal-state', 'dismissed'));
    expect(within(cards[cards.length - 1]).getByRole('button', { name: 'View the proposal' })).toBeInTheDocument();
  });

  it('the seeded proposal opens by its address', async () => {
    await mount('/projects/veranza/chat?proposal=prop-veranza-c03');
    const sheet = await findSheet('proposal');
    expect(await within(sheet).findByRole('heading', { name: 'Match the reference light for C03' })).toBeInTheDocument();
    expect(within(sheet).getAllByRole('article')).toHaveLength(3);
  });

  it('an unknown proposal says so once and clears the address', async () => {
    await mount('/projects/veranza/chat?proposal=prop-none');
    expect(await screen.findByText('That proposal is not in this Project.')).toBeInTheDocument();
    await waitFor(() => expect(window.location.hash).not.toContain('proposal='));
    expect(document.querySelector('[data-sheet="proposal"]')).toBeNull();
  });

  it('a proposal of another Project is not shown here', async () => {
    await mount('/projects/alder/chat?proposal=prop-veranza-c03');
    expect(await screen.findByText('That proposal is not in this Project.')).toBeInTheDocument();
    await waitFor(() => expect(window.location.hash).not.toContain('proposal='));
  });

  it('loading: a skeleton, marked busy', async () => {
    const guard = fresh();
    guard.proposals.get = () => new Promise<Proposal>(() => {});
    await mount('/projects/veranza/chat?proposal=prop-veranza-c03', guard);
    const sheet = await findSheet('proposal');
    expect(sheet.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(within(sheet).getByText('Loading the proposal')).toBeInTheDocument();
  });

  it('error: the Guard did not answer, with Try again', async () => {
    const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0, failAreas: ['proposals'] });
    const { user } = await mount('/projects/veranza/chat?proposal=prop-veranza-c03', guard);
    const sheet = await findSheet('proposal');
    expect(await within(sheet).findByText('This could not be loaded')).toBeInTheDocument();
    expect(within(sheet).getByText('The Guard did not answer.')).toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: 'Try again' }));
    expect(within(sheet).getByText('This could not be loaded')).toBeInTheDocument();
  });

  it('empty: a proposal with no options says what will appear', async () => {
    const guard = fresh();
    const real = guard.proposals.get;
    guard.proposals.get = async (id) => ({ ...(await real(id)), options: [] });
    await mount('/projects/veranza/chat?proposal=prop-veranza-c03', guard);
    const sheet = await findSheet('proposal');
    expect(await within(sheet).findByText('No options')).toBeInTheDocument();
    expect(within(sheet).getByText('The options appear here once the Role has prepared them.')).toBeInTheDocument();
  });
});
