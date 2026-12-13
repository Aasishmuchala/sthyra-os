import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../../../App';
import { createSampleGuard, type SampleGuard } from '../../../../guard/sample';

async function renderFiles(projectId = 'veranza', guard: SampleGuard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 })) {
  window.location.hash = `#/projects/${projectId}/scene?view=files`;
  const view = render(<App guard={guard} />);
  await waitFor(() => expect(view.container.querySelector('[data-screen="scene"][data-state="ready"]')).not.toBeNull());
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  return { guard, ...view };
}

const rowOf = (fileName: string) => screen.getByText(fileName).closest('tr')!;
const bodyRows = () => screen.getAllByRole('row').filter((r) => r.hasAttribute('data-row-key'));

describe('Scene, Files', () => {
  it('loading: a skeleton while the list loads', async () => {
    const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    guard.scene = { ...guard.scene, dependencies: () => new Promise(() => {}) };
    await renderFiles('veranza', guard);
    expect(screen.getByText('Loading the files the scene depends on').closest('[aria-busy="true"]')).not.toBeNull();
  });

  it('error: the Guard not answering shows its message and Try again', async () => {
    await renderFiles('veranza', createSampleGuard({ latencyMs: 0, applyStepMs: 0, failAreas: ['scene'] }));
    await waitFor(() => expect(screen.getByText('This could not be loaded')).toBeInTheDocument());
    expect(screen.getByText('The Guard did not answer.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('no Attached Scene: cedar says so', async () => {
    await renderFiles('cedar');
    expect(await screen.findByText('No Attached Scene yet')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('empty: a scene with no file list says what will appear', async () => {
    await renderFiles('birchfield');
    expect(await screen.findByText('No files listed for this scene yet')).toBeInTheDocument();
  });

  it('ready: fourteen files with type, state, use and path; Missing only narrows to the two missing', async () => {
    const user = userEvent.setup();
    await renderFiles();
    expect(await screen.findByText('Relinking is a Change and can be reversed.')).toBeInTheDocument();
    expect(screen.getByTestId('files-summary')).toHaveTextContent('14 files · 2 missing · 1 on a drive that is offline');
    expect(bodyRows()).toHaveLength(14);
    const offline = rowOf('Veranza_Entourage_Trees.vrmesh');
    expect(within(offline).getByText('Drive offline')).toBeInTheDocument();
    expect(within(offline).getByText('Proxy')).toBeInTheDocument();
    expect(within(rowOf('Terracotta_Ribbed_Red_bump.png')).getByText('D:\\Downloads\\Terracotta_Ribbed_Red_bump.png')).toBeInTheDocument();

    await user.click(screen.getByRole('switch', { name: 'Missing only' }));
    expect(bodyRows()).toHaveLength(2);
    expect(bodyRows().every((r) => within(r).queryByText('Missing'))).toBe(true);
  });

  it('relink two missing files: the sheet fills the suggestions, the Change waits, and approve finds them', async () => {
    const user = userEvent.setup();
    const { guard } = await renderFiles();
    const relinkButton = await screen.findByRole('button', { name: 'Relink' });
    expect(relinkButton).toHaveAccessibleDescription('Tick the missing files to relink.');

    await user.click(within(rowOf('Terracotta_Ribbed_Red_bump.png')).getByRole('checkbox'));
    await user.click(within(rowOf('Bronze_Anodised_Dark_rough.jpg')).getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Relink 2 files' }));

    const sheet = await screen.findByRole('dialog', { name: 'Relink 2 files' });
    expect(within(sheet).getByText('E:\\Temp\\Textures\\Bronze_Anodised_Dark_rough.jpg')).toBeInTheDocument();
    const field = within(sheet).getByLabelText('New path for Terracotta_Ribbed_Red_bump.png');
    expect(field).toHaveValue('P:\\Projects\\2026\\Trifecta Veranza\\Maps\\Facade\\Terracotta_Ribbed_Red_bump.png');
    await user.click(within(sheet).getByRole('button', { name: 'Relink' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Relink 2 files' })).toBeNull());
    expect(screen.getByText('The relink of 2 files is waiting for your approval')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Review the Change' });
    const changeId = link.getAttribute('href')!.split('change=')[1];
    const change = await guard.changes.get(changeId);
    expect(change.kind).toBe('relink-paths');
    expect(change.items).toHaveLength(2);

    await act(async () => {
      await guard.decisions.approve(changeId);
    });
    await waitFor(() => expect(screen.getByTestId('files-summary')).toHaveTextContent('14 files · 0 missing'));
    expect(within(rowOf('Terracotta_Ribbed_Red_bump.png')).getByText('Found')).toBeInTheDocument();
  });

  it('an emptied new path keeps Relink disabled with the reason', async () => {
    const user = userEvent.setup();
    await renderFiles();
    await user.click(within(await screen.findByText('Bronze_Anodised_Dark_rough.jpg').then((el) => el.closest('tr')!)).getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Relink' }));
    const sheet = await screen.findByRole('dialog', { name: 'Relink Bronze_Anodised_Dark_rough.jpg' });
    await user.clear(within(sheet).getByLabelText('New path for Bronze_Anodised_Dark_rough.jpg'));
    const relink = within(sheet).getByRole('button', { name: 'Relink' });
    expect(relink).toBeDisabled();
    expect(relink).toHaveAccessibleDescription('Type the new path for Bronze_Anodised_Dark_rough.jpg.');
  });
});
