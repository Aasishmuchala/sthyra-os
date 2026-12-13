import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../App';
import { createSampleGuard } from '../../guard/sample';
import type { SampleGuardOptions } from '../../guard/client';
import { GuardError } from '../../guard/types';

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

async function mount(hash: string, options: SampleGuardOptions = {}, prepare?: (g: ReturnType<typeof createSampleGuard>) => Promise<void> | void) {
  window.location.hash = `#${hash}`;
  const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0, ...options });
  await prepare?.(guard);
  const user = userEvent.setup();
  const view = render(<App guard={guard} />);
  return { guard, user, ...view };
}

async function ready(container: HTMLElement, id: string) {
  await waitFor(() => expect(container.querySelector(`[data-screen="${id}"][data-state="ready"]`)).not.toBeNull(), { timeout: 3000 });
  await settle();
}

const header = () => document.querySelector<HTMLElement>('.workspace__header')!;
const section = (sheet: HTMLElement, name: string) => sheet.querySelector<HTMLElement>(`[data-section="${name}"]`)!;

async function openSettings(user: ReturnType<typeof userEvent.setup>) {
  await user.click(within(header()).getByRole('button', { name: 'Project settings' }));
  const sheet = await screen.findByRole('dialog', { name: 'Project settings' });
  await within(sheet).findByRole('list', { name: 'Linked folders' });
  return sheet;
}

describe('Project header and settings', () => {
  it('the header offers Project settings and names the linked folder whose drive is offline', async () => {
    const { container, user } = await mount('/projects/veranza/chat');
    await ready(container, 'chat');
    expect(await within(header()).findByTestId('folder-offline')).toHaveTextContent('Drive offline: Site photos');
    const sheet = await openSettings(user);
    expect(window.location.hash).toContain('project=settings');
    const folders = section(sheet, 'folders');
    const offline = folders.querySelector<HTMLElement>('[data-folder-state="drive-offline"]')!;
    expect(within(offline).getByText('E:\\Veranza\\Site photos')).toBeInTheDocument();
    expect(within(offline).getByText('Drive offline')).toBeInTheDocument();
    // The Project's own folder cannot be unlinked, and says why.
    expect(within(folders).getByText("The Project's own folder stays linked.")).toBeInTheDocument();
    expect(within(section(sheet, 'desk')).getByText('Trifecta Veranza, towers A and B')).toBeInTheDocument();
    expect(within(section(sheet, 'duplicate')).getByText('Copies settings, Standing Rules and folder links. No file is copied.')).toBeInTheDocument();
    expect(within(section(sheet, 'archive')).getByRole('link', { name: 'Archive in Delivery' })).toHaveAttribute('href', '#/projects/veranza/delivery');
  });

  it('opens straight from ?project=settings on any tab, and cedar is not linked to Desk', async () => {
    const { container } = await mount('/projects/cedar/render?project=settings');
    await ready(container, 'render');
    const sheet = await screen.findByRole('dialog', { name: 'Project settings' });
    expect(await within(section(sheet, 'desk')).findByText('Not linked to Sthyra Desk')).toBeInTheDocument();
  });

  it('an unknown ?project= value shows a toast once and removes itself', async () => {
    const { container } = await mount('/projects/veranza/chat?project=nonsense');
    await ready(container, 'chat');
    await waitFor(() => expect(window.location.hash).not.toContain('project='));
    expect(screen.getByRole('status')).toHaveTextContent('That is not a Project panel.');
    expect(screen.queryByRole('dialog', { name: 'Project settings' })).toBeNull();
  });

  it('becoming NDA asks first with what follows, declines the waiting Quote, and going back says what Cloud Allowed means', async () => {
    let quoteId = '';
    const { container, user, guard } = await mount('/projects/veranza/chat', {}, async (g) => {
      const render = (await g.pictures.sources('veranza')).find((s) => s.kind === 'render')!;
      const out = await g.pictures.make('veranza', { sourceId: render.id, label: 'finish', instruction: 'Dusk light.', connectorId: 'higgsfield' });
      if (out.status === 'quoted') quoteId = out.quoteId;
    });
    expect(quoteId).not.toBe('');
    await ready(container, 'chat');
    const sheet = await openSettings(user);

    // Cancel first: nothing changes.
    await user.click(within(section(sheet, 'setting')).getByRole('radio', { name: /^NDA/ }));
    let dialog = await screen.findByRole('dialog', { name: 'Make Trifecta Veranza NDA?' });
    expect(
      await within(dialog).findByText('Pictures stop leaving the studio. 1 waiting Quote is declined. Connectors that send pictures are refused.'),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect((await guard.projects.get('veranza')).setting).toBe('cloud-allowed');
    expect(within(section(sheet, 'setting')).getByRole('radio', { name: /^Cloud Allowed/ })).toBeChecked();

    // Then confirm.
    await user.click(within(section(sheet, 'setting')).getByRole('radio', { name: /^NDA/ }));
    dialog = await screen.findByRole('dialog', { name: 'Make Trifecta Veranza NDA?' });
    await within(dialog).findByText(/1 waiting Quote is declined/);
    await user.click(within(dialog).getByRole('button', { name: 'Make it NDA' }));
    await waitFor(() => expect(within(header()).getByText('NDA')).toBeInTheDocument());
    expect((await guard.conversation.get('veranza')).quotes[quoteId].state).toBe('declined');
    expect(screen.getByTestId('nda-notice')).toBeInTheDocument();

    // And back.
    await user.click(within(section(sheet, 'setting')).getByRole('radio', { name: /^Cloud Allowed/ }));
    dialog = await screen.findByRole('dialog', { name: 'Make Trifecta Veranza Cloud Allowed?' });
    expect(within(dialog).getByText('Scene data, drawings and renders may be sent to outside AI services.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Make it Cloud Allowed' }));
    await waitFor(() => expect(within(header()).getByText('Cloud Allowed')).toBeInTheDocument());
    expect((await guard.conversation.get('veranza')).quotes[quoteId].state).toBe('declined');
  });

  it('renames the Project and changes its cap; an empty name is refused inline', async () => {
    const { container, user, guard } = await mount('/projects/veranza/chat');
    await ready(container, 'chat');
    const sheet = await openSettings(user);
    const form = section(sheet, 'name');
    const name = within(form).getByLabelText('Name');
    await user.clear(name);
    await user.click(within(form).getByRole('button', { name: 'Save name and cap' }));
    expect(await within(form).findByText('Give the Project a name.')).toBeInTheDocument();
    await user.type(name, 'Veranza Towers');
    const cap = within(form).getByLabelText('Monthly cap');
    await user.clear(cap);
    await user.type(cap, '150');
    await user.click(within(form).getByRole('button', { name: 'Save name and cap' }));
    await waitFor(() => expect(within(header()).getByRole('heading', { name: 'Veranza Towers' })).toBeInTheDocument());
    expect((await guard.projects.get('veranza')).capCents).toBe(15000);
  });

  it('duplicates the Project and opens the copy', async () => {
    const { container, user, guard } = await mount('/projects/veranza/chat');
    await ready(container, 'chat');
    const sheet = await openSettings(user);
    const dup = section(sheet, 'duplicate');
    const name = within(dup).getByLabelText('Name of the copy');
    await user.clear(name);
    await user.type(name, 'Veranza option B');
    await user.click(within(dup).getByRole('button', { name: 'Duplicate this Project' }));
    const made = await within(dup).findByTestId('duplicate-made');
    expect(screen.getByRole('status')).toHaveTextContent('Veranza option B is ready.');
    await user.click(within(made).getByRole('link', { name: 'Open Veranza option B' }));
    await waitFor(() => expect(window.location.hash).toBe('#/projects/veranza-option-b/chat'));
    await ready(container, 'chat');
    expect(within(header()).getByRole('heading', { name: 'Veranza option B' })).toBeInTheDocument();
    expect(within(header()).getByText('No Attached Scene')).toBeInTheDocument();
    expect((await guard.projects.get('veranza-option-b')).spendCents).toBe(0);
  });

  it('unlinks the offline folder: it asks first, says no file is removed, and the header warning goes', async () => {
    const { container, user, guard } = await mount('/projects/veranza/chat');
    await ready(container, 'chat');
    const sheet = await openSettings(user);
    await user.click(within(section(sheet, 'folders')).getByRole('button', { name: 'Unlink Site photos' }));
    const dialog = await screen.findByRole('dialog', { name: 'Unlink Site photos?' });
    expect(within(dialog).getByText(/^No file is removed\./)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Unlink' }));
    await waitFor(() => expect(within(section(sheet, 'folders')).queryByText('E:\\Veranza\\Site photos')).toBeNull());
    await waitFor(() => expect(within(header()).queryByTestId('folder-offline')).toBeNull());
    expect((await guard.projects.folders('veranza')).some((f) => f.state === 'drive-offline')).toBe(false);
  });

  it('links a folder from the sample folders', async () => {
    const { container, user } = await mount('/projects/cedar/chat?project=settings');
    await ready(container, 'chat');
    const sheet = await screen.findByRole('dialog', { name: 'Project settings' });
    const folders = section(sheet, 'folders');
    await within(folders).findByRole('list', { name: 'Linked folders' });
    await user.selectOptions(within(folders).getByLabelText('Folder to link'), '\\\\studio-nas\\library\\assets-2026');
    await user.click(within(folders).getByRole('button', { name: 'Link a folder' }));
    expect(await within(folders).findByText('\\\\studio-nas\\library\\assets-2026')).toBeInTheDocument();
  });

  it('a section that cannot load shows the Guard message and Try again', async () => {
    const { container } = await mount('/projects/veranza/chat?project=settings', {}, (g) => {
      g.projects.folders = () => Promise.reject(new GuardError('invalid-state', 'The Guard did not answer.'));
    });
    await ready(container, 'chat');
    const sheet = await screen.findByRole('dialog', { name: 'Project settings' });
    const folders = section(sheet, 'folders');
    expect(await within(folders).findByText('This could not be loaded')).toBeInTheDocument();
    expect(within(folders).getByText('The Guard did not answer.')).toBeInTheDocument();
    expect(within(folders).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('shows skeletons in the sheet while the Guard is slow', async () => {
    const { container } = await mount('/projects/veranza/chat?project=settings', { latencyMs: 0 }, (g) => {
      g.projects.folders = () => new Promise(() => {});
    });
    await ready(container, 'chat');
    const sheet = await screen.findByRole('dialog', { name: 'Project settings' });
    expect(section(sheet, 'folders').querySelector('[aria-busy="true"]')).not.toBeNull();
  });
});

describe('Projects: Active and Archived', () => {
  it('archiving veranza is refused naming chg-0147; after rejecting it, it archives, sits under Archived, and comes back', async () => {
    const { container, user, guard } = await mount('/projects/veranza/delivery');
    await ready(container, 'delivery');
    const archive = container.querySelector<HTMLElement>('[data-section="archive"]')!;
    expect(within(archive).getByText('Archiving never removes Library files.')).toBeInTheDocument();
    await user.click(within(archive).getByRole('button', { name: 'Archive this Project' }));
    let dialog = await screen.findByRole('dialog', { name: 'Archive Trifecta Veranza?' });
    await user.click(within(dialog).getByRole('button', { name: 'Archive' }));
    const refused = await within(archive).findByTestId('archive-refused');
    expect(refused).toHaveTextContent('chg-0147');
    expect(within(refused).getByRole('link', { name: 'chg-0147' })).toHaveAttribute('href', '#/projects/veranza/chat?change=chg-0147');
    expect((await guard.projects.get('veranza')).archived).toBe(false);

    await act(async () => {
      await guard.decisions.reject('chg-0147');
    });
    await user.click(within(archive).getByRole('button', { name: 'Archive this Project' }));
    dialog = await screen.findByRole('dialog', { name: 'Archive Trifecta Veranza?' });
    await user.click(within(dialog).getByRole('button', { name: 'Archive' }));
    expect(await within(archive).findByRole('button', { name: 'Bring back from archive' })).toBeInTheDocument();
    expect(within(header()).getByTestId('archived-notice')).toHaveTextContent('Bring it back to work in it.');

    // The Projects screen: not under Active, muted under Archived with "Bring back".
    window.location.hash = '#/projects';
    await ready(container, 'projects');
    expect(within(screen.getByRole('list', { name: 'Projects' })).getAllByRole('link')).toHaveLength(3);
    await user.click(screen.getByRole('radio', { name: /^Archived/ }));
    const list = await screen.findByRole('list', { name: 'Archived Projects' });
    const card = list.querySelector<HTMLElement>('[data-project-id="veranza"]')!;
    expect(within(card).getByText('Archived')).toBeInTheDocument();
    expect(card.querySelector('.project-card--archived')).not.toBeNull();
    await user.click(within(card).getByRole('button', { name: 'Bring back' }));
    expect(await screen.findByText('No archived Projects')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Active' }));
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Projects' })).getAllByRole('link')).toHaveLength(4));
  });

  it('a card whose linked folder is offline says so', async () => {
    const { container } = await mount('/projects');
    await ready(container, 'projects');
    const veranza = screen.getByRole('link', { name: /^Trifecta Veranza/ });
    expect(within(veranza).getByText("A linked folder's drive is offline")).toBeInTheDocument();
    const alder = screen.getByRole('link', { name: /^Alder Court/ });
    expect(within(alder).queryByText("A linked folder's drive is offline")).toBeNull();
  });

  it('Archived with nothing archived is an empty state that says how a Project gets there', async () => {
    const { container } = await mount('/projects?show=archived');
    await ready(container, 'projects');
    expect(screen.getByText('No archived Projects')).toBeInTheDocument();
    expect(screen.getByText('A Project archived from its Delivery tab appears here, and can be brought back at any time.')).toBeInTheDocument();
  });

  it('loading and error', async () => {
    const slow = await mount('/projects', { latencyMs: 600000 });
    expect(slow.container.querySelector('[data-screen="projects"][data-state="loading"]')).not.toBeNull();
    slow.unmount();
    const failing = await mount('/projects', { failAreas: ['projects'] });
    await waitFor(() => expect(failing.container.querySelector('[data-screen="projects"][data-state="error"]')).not.toBeNull());
    expect(screen.getByText('The Guard did not answer.')).toBeInTheDocument();
  });
});
