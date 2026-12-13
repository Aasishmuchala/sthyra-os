// First run: the gate, the six steps with two skips, Finish, the key step and the screen's loading and error.

import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../App';
import { createSampleGuard, type SampleGuard } from '../../guard/sample';

const TYPED = 'zz-T13-Welcome-Ibis-2290';

const firstRun = () => createSampleGuard({ latencyMs: 0, applyStepMs: 0, setupComplete: false });

async function mount(hash: string, guard: SampleGuard) {
  window.location.hash = hash;
  const view = render(<App guard={guard} />);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  return view;
}

const welcomeReady = () => document.querySelector('[data-screen="welcome"][data-state="ready"]');
const currentStep = () => document.querySelector('[data-step]')?.getAttribute('data-step');

describe('First run', () => {
  it.each(['#/projects', '#/settings', '#/library', '#/projects/veranza/chat', '#/hub'])('with set-up not complete %s lands on /welcome', async (hash) => {
    await mount(hash, firstRun());
    await waitFor(() => expect(welcomeReady()).not.toBeNull(), { timeout: 3000 });
    expect(window.location.hash).toBe('#/welcome');
    expect(screen.getByRole('list', { name: 'Set-up steps' })).toBeInTheDocument();
  });

  it('with the default Guard / still opens Projects', async () => {
    await mount('#/', createSampleGuard({ latencyMs: 0, applyStepMs: 0 }));
    await waitFor(() => expect(document.querySelector('[data-screen="projects"][data-state="ready"]')).not.toBeNull(), { timeout: 3000 });
    expect(window.location.hash).toBe('#/projects');
  });

  it('the six steps can be walked with two skips, and Finish reaches /projects', async () => {
    const guard = firstRun();
    await guard.demo!.setMaxRunning(false);
    await mount('#/welcome', guard);
    await waitFor(() => expect(welcomeReady()).not.toBeNull(), { timeout: 3000 });
    const user = userEvent.setup();

    // 1. Seat
    expect(currentStep()).toBe('seat');
    const person = screen.getByLabelText('Person');
    await user.clear(person);
    await user.type(person, 'Ravi');
    await user.clear(screen.getByLabelText('Workstation'));
    await user.type(screen.getByLabelText('Workstation'), 'WS-07');
    await user.click(screen.getByRole('button', { name: 'Save and continue' }));
    await waitFor(() => expect(currentStep()).toBe('guard'));
    expect(screen.getByText('Ravi · WS-07')).toBeInTheDocument();

    // 2. Guard
    expect(await screen.findByText('Running')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(currentStep()).toBe('max'));

    // 3. 3ds Max: not found here, skipped.
    expect(screen.getByText('3ds Max was not found on this workstation.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Skip for now' }));
    await waitFor(() => expect(currentStep()).toBe('key'));

    // 4. Key: skipped, with the sentence.
    expect(screen.getByText('Chat stays on sample replies until a key is stored.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Store the key' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Skip for now' }));
    await waitFor(() => expect(currentStep()).toBe('folders'));

    // 5. Library folders: already linked.
    expect(screen.getByRole('link', { name: "Open the Library's Folders" })).toHaveAttribute('href', '#/library?view=folders');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(currentStep()).toBe('defaults'));

    // 6. Defaults, then Finish.
    await user.click(screen.getByRole('radio', { name: 'NDA' }));
    await user.click(screen.getByRole('button', { name: 'Confirm the defaults' }));
    await waitFor(() => expect(document.querySelector('[data-step-state]')?.getAttribute('data-step-state')).toBe('done'));
    expect(screen.getByText('Every step is done or skipped for now.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Finish set-up' }));

    await waitFor(() => expect(document.querySelector('[data-screen="projects"][data-state="ready"]')).not.toBeNull(), { timeout: 3000 });
    expect(window.location.hash).toBe('#/projects');
    const status = await guard.setup.status();
    expect(status.complete).toBe(true);
    expect(status.steps.find((s) => s.id === 'max')?.state).toBe('skipped');
    expect(status.steps.find((s) => s.id === 'key')?.state).toBe('skipped');
    expect((await guard.settings.get()).defaultSetting).toBe('nda');

    // Complete now: other routes are not sent back.
    window.location.hash = '#/settings';
    await waitFor(() => expect(document.querySelector('[data-screen="settings"][data-state="ready"]')).not.toBeNull(), { timeout: 3000 });
  });

  it("Finish before the steps are done shows the Guard's message naming what is left", async () => {
    await mount('#/welcome?step=defaults', firstRun());
    await waitFor(() => expect(welcomeReady()).not.toBeNull(), { timeout: 3000 });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Finish set-up' }));
    const notice = await screen.findByText(/^Set-up is not finished\. Still to do:/);
    const text = notice.closest('.notice')!.textContent!;
    expect(text).toContain('Name this Seat');
    expect(text).toContain('Add a key');
    expect(window.location.hash).toContain('#/welcome');
  });

  it('the key step stores the key through the Guard dialog, and the typed text is nowhere afterwards', async () => {
    await mount('#/welcome?step=key', firstRun());
    await waitFor(() => expect(welcomeReady()).not.toBeNull(), { timeout: 3000 });
    const user = userEvent.setup();
    expect(document.querySelector('[data-step-state]')?.getAttribute('data-step-state')).toBe('to-do');
    await user.click(screen.getByRole('button', { name: 'Store the key' }));
    const dialog = await screen.findByRole('dialog', { name: 'Store the Anthropic key' });
    const field = within(dialog).getByLabelText('Anthropic key') as HTMLInputElement;
    expect(field.type).toBe('password');
    expect(field.getAttribute('autocomplete')).toBe('new-password');
    await user.type(field, TYPED);
    await user.click(within(dialog).getByRole('button', { name: 'Store' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.querySelector('[data-step-state]')?.getAttribute('data-step-state')).toBe('done'));
    expect(window.location.hash).not.toContain('key=');
    expect(document.body.innerHTML).not.toContain(TYPED);
    expect(window.location.href).not.toContain(TYPED);
    for (const store of [window.localStorage, window.sessionStorage]) {
      for (let i = 0; i < store.length; i += 1) expect(`${store.key(i)}=${store.getItem(store.key(i)!)}`).not.toContain(TYPED);
    }
  });

  it('the Library folders link is let through while set-up is not complete', async () => {
    await mount('#/welcome?step=folders', firstRun());
    await waitFor(() => expect(welcomeReady()).not.toBeNull(), { timeout: 3000 });
    const user = userEvent.setup();
    await user.click(screen.getByRole('link', { name: "Open the Library's Folders" }));
    await waitFor(() => expect(document.querySelector('[data-screen="library"]')).not.toBeNull(), { timeout: 3000 });
    expect(window.location.hash).toBe('#/library?view=folders');
  });

  it('loading: the screen shows its skeleton', async () => {
    window.location.hash = '#/welcome';
    const view = render(<App guard={createSampleGuard({ latencyMs: 600000, applyStepMs: 0 })} />);
    await waitFor(() => expect(view.container.querySelector('[data-screen="welcome"][data-state="loading"]')).not.toBeNull());
  });

  it("error: with set-up not answering the screen shows the Guard's message", async () => {
    window.location.hash = '#/welcome';
    const view = render(<App guard={createSampleGuard({ latencyMs: 0, applyStepMs: 0, failAreas: ['setup'] })} />);
    await waitFor(() => expect(view.container.querySelector('[data-screen="welcome"][data-state="error"]')).not.toBeNull());
    expect(screen.getByText('The Guard did not answer.')).toBeInTheDocument();
  });

  it("error: with settings not answering, the Guard and defaults steps say so inside the step", async () => {
    await mount('#/welcome?step=defaults', createSampleGuard({ latencyMs: 0, applyStepMs: 0, failAreas: ['settings'] }));
    await waitFor(() => expect(welcomeReady()).not.toBeNull(), { timeout: 3000 });
    expect(await screen.findByText('This could not be loaded')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
