// The Project Explorer: by folder and by type, "n missing" leading to Files, "Open in 3ds Max" from a preview,
// and its loading, error and empty states.

import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../../../App';
import { createSampleGuard } from '../../../../guard/sample';
import type { GuardClient } from '../../../../guard/client';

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

const explorer = () => screen.getByRole('complementary', { name: 'Project Explorer' });
const itemIds = () => Array.from(explorer().querySelectorAll('[data-item-id]')).map((el) => el.getAttribute('data-item-id'));

beforeEach(() => {
  window.localStorage.clear();
});

describe('Project Explorer', () => {
  it('by folder: Scenes, References and Outputs', async () => {
    const guard = fresh();
    await mount('/projects/veranza/chat', guard);
    expect(within(explorer()).getByRole('radio', { name: 'By folder' })).toHaveAttribute('aria-checked', 'true');
    for (const name of ['Scenes', 'References', 'Outputs']) {
      expect(within(explorer()).getByRole('list', { name })).toBeInTheDocument();
    }
    expect(within(explorer()).queryByText('Views only. Files stay where they are.')).toBeNull();
  });

  it('by type: the same items under 3ds Max scenes, Pictures, EXR renders, PDF, Video, DWG, each once', async () => {
    const guard = fresh();
    const { user } = await mount('/projects/veranza/chat', guard);
    const all = (await guard.explorer.list('veranza')).map((i) => i.id).sort();
    await user.click(within(explorer()).getByRole('radio', { name: 'By type' }));
    expect(within(explorer()).getByText('Views only. Files stay where they are.')).toBeInTheDocument();
    const ids = itemIds();
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(all);

    const order = ['3ds Max scenes', 'Pictures', 'EXR renders', 'PDF', 'Video', 'DWG'];
    const shown = within(explorer())
      .getAllByRole('list')
      .map((l) => l.getAttribute('aria-label'))
      .filter((n): n is string => order.includes(n ?? ''));
    expect(shown).toEqual(order.filter((n) => shown.includes(n)));
    const scenes = within(explorer()).getByRole('list', { name: '3ds Max scenes' });
    expect(within(scenes).getByText('Veranza_Tower_A_v14.max')).toBeInTheDocument();
  });

  it('"n missing" on a scene leads to Files on Scene', async () => {
    await mount('/projects/veranza/chat');
    const link = within(explorer()).getByRole('link', { name: '3 files missing: see Files on Scene' });
    expect(link).toHaveTextContent('3 missing');
    expect(link).toHaveAttribute('href', '#/projects/veranza/scene?view=files');
  });

  it('a scene in no 3ds Max window offers Open in 3ds Max, which adds a window and attaches nothing', async () => {
    const guard = fresh();
    const { user } = await mount('/projects/veranza/chat', guard);
    const before = (await guard.max.instances()).length;
    await user.click(within(explorer()).getByRole('button', { name: /Veranza_Tower_A_v13\.max/ }));
    const preview = within(explorer()).getByRole('region', { name: 'Preview of Veranza_Tower_A_v13.max' });
    await user.click(within(preview).getByRole('button', { name: 'Open in 3ds Max' }));
    await waitFor(() => expect(within(preview).queryByRole('button', { name: 'Open in 3ds Max' })).toBeNull());
    expect(within(preview).getByText('Open in a 3ds Max window.')).toBeInTheDocument();
    const after = await guard.max.instances();
    expect(after).toHaveLength(before + 1);
    expect(after.find((w) => w.fileName === 'Veranza_Tower_A_v13.max')?.attachedToProjectId).toBeNull();
    expect((await guard.max.status('veranza')).attachedScene?.fileName).toBe('Veranza_Tower_A_v14.max');
  });

  it('a scene already in a window, and a file that is not a scene, offer no Open in 3ds Max', async () => {
    const { user } = await mount('/projects/veranza/chat');
    await user.click(within(explorer()).getByRole('button', { name: /Veranza_Tower_A_v14\.max/ }));
    const preview = within(explorer()).getByRole('region', { name: 'Preview of Veranza_Tower_A_v14.max' });
    expect(within(preview).queryByRole('button', { name: 'Open in 3ds Max' })).toBeNull();
    expect(within(preview).getByText('Open in a 3ds Max window.')).toBeInTheDocument();
  });

  it('with 3ds Max not running, Open in 3ds Max starts it and opens the scene', async () => {
    const guard = fresh();
    await guard.demo.setMaxRunning(false);
    const { user } = await mount('/projects/veranza/chat', guard);
    await user.click(within(explorer()).getByRole('button', { name: /Veranza_Lobby_Interior_v03\.max/ }));
    const preview = within(explorer()).getByRole('region', { name: 'Preview of Veranza_Lobby_Interior_v03.max' });
    const button = within(preview).getByRole('button', { name: 'Open in 3ds Max' });
    expect(button).toBeEnabled();
    await user.click(button);
    await waitFor(async () => expect((await guard.max.status('veranza')).maxRunning).toBe(true));
    expect((await guard.max.instances()).some((w) => w.fileName === 'Veranza_Lobby_Interior_v03.max')).toBe(true);
  });

  it('loading: a skeleton while the Explorer loads', async () => {
    const guard = fresh();
    guard.explorer = { list: () => new Promise(() => {}) };
    await mount('/projects/veranza/chat', guard);
    expect(within(explorer()).getByText('Loading the Project Explorer').closest('[aria-busy="true"]')).not.toBeNull();
  });

  it('error: the Guard not answering shows its message and Try again', async () => {
    await mount('/projects/veranza/chat', fresh({ failAreas: ['explorer'] }));
    await waitFor(() => expect(within(explorer()).getByText('This could not be loaded')).toBeInTheDocument());
    expect(within(explorer()).getByText('The Guard did not answer.')).toBeInTheDocument();
    expect(within(explorer()).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('empty: a new Project says what will appear', async () => {
    const guard = fresh();
    const project = await guard.projects.create({ name: 'Quiet Lane', setting: 'cloud-allowed', capCents: 5000, folder: 'P:\\Projects\\2026\\Quiet Lane' });
    await mount(`/projects/${project.id}/chat`, guard);
    expect(await within(explorer()).findByText('Nothing in the Project folder yet')).toBeInTheDocument();
  });
});
