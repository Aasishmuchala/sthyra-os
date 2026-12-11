// Settings: the Role sheet, studio standards, renaming this Seat, About and "Run set-up again", loading and error.

import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../App';
import { createSampleGuard, type SampleGuard } from '../../guard/sample';

async function open(hash: string, guard: SampleGuard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 })) {
  window.location.hash = hash;
  const view = render(<App guard={guard} />);
  await waitFor(() => expect(view.container.querySelector('[data-screen="settings"][data-state="ready"]')).not.toBeNull(), { timeout: 3000 });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  return { view, guard };
}

describe('Settings: Roles', () => {
  it('the Role sheet for Material: what it does, ceiling, scope, model, calls with levels, instructions and the ceiling line', async () => {
    await open('#/settings?role=material');
    const sheet = await screen.findByRole('dialog', { name: 'Material' });
    expect(sheet).toHaveTextContent('Builds and assigns materials, and finds the closest one in the Library.');
    expect(sheet).toHaveTextContent('Change, materials only');
    expect(sheet).toHaveTextContent('Materials only');
    expect(sheet).toHaveTextContent('Sonnet');
    expect(sheet).toHaveTextContent('The ceiling is checked by the Guard on every call.');
    const calls = within(sheet).getByRole('region', { name: 'What it may call' });
    const rows = within(calls).getAllByRole('listitem');
    expect(rows).toHaveLength(6);
    const assign = rows.find((row) => within(row).queryByText('Assign a material'))!;
    expect(within(assign).getByText('Change')).toBeInTheDocument();
    expect(within(assign).getByText('material.assign')).toBeInTheDocument();
    const instructions = within(sheet).getByRole('region', { name: 'Instructions' });
    expect(instructions).toHaveTextContent('Look in the Library before building anything new.');
    expect(within(instructions).getByText('Read-only')).toBeInTheDocument();
    expect(sheet.querySelector('textarea, input')).toBeNull();
  });

  it('a Role row opens its sheet, and Close removes the parameter', async () => {
    await open('#/settings');
    const user = userEvent.setup();
    const roles = screen.getByRole('table', { name: 'Roles' });
    await user.click(within(roles).getByRole('button', { name: 'Lighting' }));
    const sheet = await screen.findByRole('dialog', { name: 'Lighting' });
    expect(window.location.hash).toContain('role=lighting');
    await user.click(within(sheet).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(window.location.hash).not.toContain('role=');
  });

  it('an unknown Role says so once and removes the parameter', async () => {
    await open('#/settings?role=nobody');
    expect(await screen.findByText('There is no such Role.')).toBeInTheDocument();
    await waitFor(() => expect(window.location.hash).not.toContain('role='));
  });
});

describe('Settings: studio standards', () => {
  it('lists eight standards by group, and one is added, switched off and removed', async () => {
    const { guard } = await open('#/settings');
    const user = userEvent.setup();
    const section = screen.getByRole('region', { name: 'Studio standards' });
    expect(within(section).getAllByRole('switch')).toHaveLength(8);
    for (const group of ['Naming', 'Layers', 'Units', 'Gamma', 'Locations']) {
      expect(within(section).getByRole('group', { name: group })).toBeInTheDocument();
    }

    await user.type(within(section).getByLabelText('New standard'), 'Scene files are saved in 3ds Max 2026 format.');
    await user.selectOptions(within(section).getByLabelText('Group'), 'units');
    await user.click(within(section).getByRole('button', { name: 'Add the standard' }));
    const units = await within(section).findByRole('group', { name: 'Units' });
    const added = await within(units).findByRole('switch', { name: 'Scene files are saved in 3ds Max 2026 format.' });
    expect(added).toHaveAttribute('aria-checked', 'true');
    expect((within(section).getByLabelText('New standard') as HTMLInputElement).value).toBe('');

    await user.click(added);
    await waitFor(() => expect(within(units).getByRole('switch', { name: 'Scene files are saved in 3ds Max 2026 format.' })).toHaveAttribute('aria-checked', 'false'));
    expect((await guard.settings.standards()).find((s) => s.text.startsWith('Scene files'))?.enabled).toBe(false);

    await user.click(within(units).getByRole('button', { name: 'Remove: Scene files are saved in 3ds Max 2026 format.' }));
    await waitFor(() => expect(within(section).queryByText('Scene files are saved in 3ds Max 2026 format.')).toBeNull());
    expect(within(section).getAllByRole('switch')).toHaveLength(8);
  });

  it('an empty standard shows the Guard\'s message', async () => {
    await open('#/settings');
    const user = userEvent.setup();
    const section = screen.getByRole('region', { name: 'Studio standards' });
    await user.click(within(section).getByRole('button', { name: 'Add the standard' }));
    expect(await within(section).findByText('A studio standard needs some text.')).toBeInTheDocument();
  });

  it('empty: with no standards it says what will appear and how', async () => {
    const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    for (const standard of await guard.settings.standards()) await guard.settings.removeStandard(standard.id);
    await open('#/settings', guard);
    const section = screen.getByRole('region', { name: 'Studio standards' });
    expect(within(section).getByText('No studio standards yet.')).toBeInTheDocument();
    expect(within(section).getByRole('button', { name: 'Add the standard' })).toBeInTheDocument();
  });
});

describe('Settings: this Seat and About', () => {
  it('renames this Seat and the top bar follows', async () => {
    await open('#/settings');
    const user = userEvent.setup();
    expect(screen.getByText('Meera · WS-01')).toBeInTheDocument();
    const person = screen.getByLabelText("This Seat's person");
    const workstation = screen.getByLabelText("This Seat's workstation");
    await user.clear(person);
    await user.type(person, 'Meera Rao');
    await user.clear(workstation);
    await user.type(workstation, 'WS-11');
    await user.click(screen.getByRole('button', { name: 'Rename' }));
    expect(await screen.findByText('Meera Rao · WS-11')).toBeInTheDocument();
    const seats = screen.getByRole('table', { name: 'Seats' });
    expect(within(seats).getByText('WS-11')).toBeInTheDocument();
    expect(await screen.findByText('This Seat is renamed.')).toBeInTheDocument();
  });

  it('a rename with an empty name shows the Guard\'s message', async () => {
    await open('#/settings');
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText("This Seat's person"));
    await user.click(screen.getByRole('button', { name: 'Rename' }));
    expect(await screen.findByText('Type the name of the person and of the workstation.')).toBeInTheDocument();
    expect(screen.getByText('Meera · WS-01')).toBeInTheDocument();
  });

  it('About shows the versions and folders with the Sample tag, and "Run set-up again" opens set-up', async () => {
    await open('#/settings');
    const user = userEvent.setup();
    const about = screen.getByRole('region', { name: 'About' });
    expect(within(about).getByText('Sample')).toBeInTheDocument();
    expect(about).toHaveTextContent('Guard');
    expect(about).toHaveTextContent('0.4.0');
    expect(about).toHaveTextContent('C:\\ProgramData\\Sthyra OS');
    await user.click(within(about).getByRole('button', { name: 'Run set-up again' }));
    await waitFor(() => expect(document.querySelector('[data-screen="welcome"][data-state="ready"]')).not.toBeNull());
    expect(window.location.hash).toBe('#/welcome');
  });
});

describe('Settings: loading and error', () => {
  it('loading: the screen shows its skeleton', async () => {
    window.location.hash = '#/settings';
    const view = render(<App guard={createSampleGuard({ latencyMs: 600000, applyStepMs: 0 })} />);
    await waitFor(() => expect(view.container.querySelector('[data-screen="settings"][data-state="loading"]')).not.toBeNull());
    expect(view.container.querySelector('[data-screen="settings"] [aria-busy="true"], [data-screen="settings"][aria-busy="true"]')).not.toBeNull();
  });

  it("error: with settings not answering the screen shows the Guard's message", async () => {
    window.location.hash = '#/settings';
    const view = render(<App guard={createSampleGuard({ latencyMs: 0, applyStepMs: 0, failAreas: ['settings'] })} />);
    await waitFor(() => expect(view.container.querySelector('[data-screen="settings"][data-state="error"]')).not.toBeNull());
    expect(screen.getByText('The Guard did not answer.')).toBeInTheDocument();
  });

  it('error: with set-up not answering, Settings still opens and rename and "Run set-up again" say why they failed', async () => {
    await open('#/settings', createSampleGuard({ latencyMs: 0, applyStepMs: 0, failAreas: ['setup'] }));
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Rename' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The Guard did not answer.');
    const about = screen.getByRole('region', { name: 'About' });
    await user.click(within(about).getByRole('button', { name: 'Run set-up again' }));
    expect(await within(about).findByText('Set-up could not be started')).toBeInTheDocument();
    expect(window.location.hash).toBe('#/settings');
  });

  it('error: the Role sheet shows the Guard\'s message when settings do not answer', async () => {
    window.location.hash = '#/settings?role=material';
    render(<App guard={createSampleGuard({ latencyMs: 0, applyStepMs: 0, failAreas: ['settings'] })} />);
    const sheet = await screen.findByRole('dialog', { name: 'Role' });
    expect(await within(sheet).findByText('This could not be loaded')).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
