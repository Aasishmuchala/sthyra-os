// The key dialog: what is typed goes one way, into the Guard, and is then held nowhere.

import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../App';
import { createSampleGuard, type SampleGuard } from '../../guard/sample';
import { GuardError } from '../../guard/types';

const TYPED = 'zz-T13-Quill-4471-Wren';

async function open(hash: string, guard: SampleGuard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 })) {
  window.location.hash = hash;
  const view = render(<App guard={guard} />);
  await waitFor(() => expect(view.container.querySelector('[data-screen="settings"][data-state="ready"]')).not.toBeNull(), { timeout: 3000 });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  return { view, guard };
}

/** Every place the typed text could have been left behind. */
function expectNowhere(text: string) {
  expect(document.body.innerHTML).not.toContain(text);
  expect(document.title).not.toContain(text);
  expect(window.location.href).not.toContain(text);
  expect(decodeURIComponent(window.location.href)).not.toContain(text);
  for (const store of [window.localStorage, window.sessionStorage]) {
    for (let i = 0; i < store.length; i += 1) {
      const name = store.key(i)!;
      expect(name).not.toContain(text);
      expect(store.getItem(name) ?? '').not.toContain(text);
    }
  }
  for (const input of Array.from(document.querySelectorAll('input'))) expect(input.value).not.toContain(text);
}

const keyRow = (name: string) => {
  const table = screen.getByRole('table', { name: 'Keys' });
  return within(table).getAllByRole('row').find((row) => within(row).queryByText(name))!;
};

describe('Key dialog', () => {
  it('stores a key: the row turns to stored, and the typed text is nowhere once the dialog closes', async () => {
    const { guard } = await open('#/settings');
    const user = userEvent.setup();
    expect(within(keyRow('Runway')).getByText('Not set')).toBeInTheDocument();

    await user.click(within(keyRow('Runway')).getByRole('button', { name: 'Store a key: Runway' }));
    const dialog = await screen.findByRole('dialog', { name: 'Store the Runway key' });
    expect(window.location.hash).toContain('key=key-runway');
    expect(dialog).toHaveTextContent('Typed here, kept in the Windows credential store, used only inside the Guard. The AI never sees it, and it is never shown again.');
    const field = within(dialog).getByLabelText('Runway key') as HTMLInputElement;
    expect(field.type).toBe('password');
    expect(field.getAttribute('autocomplete')).toBe('new-password');
    expect(dialog.querySelectorAll('input')).toHaveLength(1);

    await user.type(field, TYPED);
    expect(field.value).toBe(TYPED);
    expect(window.location.href).not.toContain(TYPED);
    await user.click(within(dialog).getByRole('button', { name: 'Store' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Runway key/ })).toBeNull());
    expect(await screen.findByText('The Runway key is stored.')).toBeInTheDocument();
    await waitFor(() => expect(within(keyRow('Runway')).getByText('Stored in Windows credential store')).toBeInTheDocument());
    expect(window.location.hash).not.toContain('key=');
    expectNowhere(TYPED);
    expect(JSON.stringify(await guard.settings.get())).not.toContain(TYPED);
  });

  it('an empty entry shows the Guard\'s message, and the dialog stays open', async () => {
    await open('#/settings?key=key-runway');
    const user = userEvent.setup();
    const dialog = await screen.findByRole('dialog', { name: 'Store the Runway key' });
    await user.click(within(dialog).getByRole('button', { name: 'Store' }));
    expect(await within(dialog).findByText('Type the key.')).toBeInTheDocument();
    expect(within(keyRow('Runway')).getByText('Not set')).toBeInTheDocument();
  });

  it('a failed store clears the field, never repeats the text, and Cancel leaves nothing behind', async () => {
    const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    // A Guard whose answer repeats what was typed: the dialog must not show it.
    guard.settings.storeKey = (_keyId, entered) => Promise.reject(new GuardError('invalid-state', `Could not keep ${entered}.`));
    await open('#/settings?key=key-runway', guard);
    const user = userEvent.setup();
    const dialog = await screen.findByRole('dialog', { name: 'Store the Runway key' });
    const field = within(dialog).getByLabelText('Runway key') as HTMLInputElement;
    await user.type(field, TYPED);
    await user.click(within(dialog).getByRole('button', { name: 'Store' }));
    expect(await within(dialog).findByText('The key was not stored. Type it again.')).toBeInTheDocument();
    expect(field.value).toBe('');
    expectNowhere(TYPED);

    await user.type(field, TYPED);
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Runway key/ })).toBeNull());
    expectNowhere(TYPED);
  });

  it('Escape closes it and the text goes with it', async () => {
    await open('#/settings?key=key-higgsfield');
    const user = userEvent.setup();
    const dialog = await screen.findByRole('dialog', { name: 'Replace the Higgsfield key' });
    await user.type(within(dialog).getByLabelText('Higgsfield key'), TYPED);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expectNowhere(TYPED);
    // Opened again, the field starts empty.
    await user.click(within(keyRow('Higgsfield')).getByRole('button', { name: 'Replace: Higgsfield' }));
    const again = await screen.findByRole('dialog', { name: 'Replace the Higgsfield key' });
    expect((within(again).getByLabelText('Higgsfield key') as HTMLInputElement).value).toBe('');
  });

  it('removes a key after a confirmation that names the Connector that stops', async () => {
    const { guard } = await open('#/settings');
    const user = userEvent.setup();
    await user.click(within(keyRow('Higgsfield')).getByRole('button', { name: 'Remove: Higgsfield' }));
    const confirm = await screen.findByRole('dialog', { name: 'Remove the Higgsfield key?' });
    expect(confirm).toHaveTextContent('These stop working until a key is stored again:');
    expect(within(confirm).getByText('The Higgsfield Connector')).toBeInTheDocument();
    await user.click(within(confirm).getByRole('button', { name: 'Remove the key' }));
    await waitFor(() => expect(within(keyRow('Higgsfield')).getByText('Not set')).toBeInTheDocument());
    expect(await screen.findByText('The Higgsfield key is removed.')).toBeInTheDocument();
    expect(within(keyRow('Higgsfield')).getByRole('button', { name: 'Store a key: Higgsfield' })).toBeInTheDocument();
    const higgsfield = (await guard.hub.connectors()).find((c) => c.id === 'higgsfield');
    expect(higgsfield?.state).toBe('signed-out');
  });

  it('an unknown key id says so once and removes the parameter', async () => {
    await open('#/settings?key=key-none');
    expect(await screen.findByText('There is no such key.')).toBeInTheDocument();
    await waitFor(() => expect(window.location.hash).not.toContain('key='));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('loading: the dialog shows a skeleton while the Guard has not answered', async () => {
    window.location.hash = '#/settings?key=key-runway';
    render(<App guard={createSampleGuard({ latencyMs: 600000, applyStepMs: 0 })} />);
    const dialog = await screen.findByRole('dialog', { name: 'Key' });
    expect(dialog.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(dialog.querySelector('input')).toBeNull();
  });

  it('error: with settings not answering the dialog says so and offers Try again', async () => {
    window.location.hash = '#/settings?key=key-runway';
    render(<App guard={createSampleGuard({ latencyMs: 0, applyStepMs: 0, failAreas: ['settings'] })} />);
    const dialog = await screen.findByRole('dialog', { name: 'Key' });
    expect(await within(dialog).findByText('This could not be loaded')).toBeInTheDocument();
    expect(within(dialog).getByText('The Guard did not answer.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(dialog.querySelector('input')).toBeNull();
  });
});
