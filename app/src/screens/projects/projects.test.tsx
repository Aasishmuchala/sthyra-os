import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../App';
import { createSampleGuard } from '../../guard/sample';

async function renderProjects() {
  window.location.hash = '#/projects';
  const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
  const view = render(<App guard={guard} />);
  await waitFor(() => expect(view.container.querySelector('[data-screen="projects"][data-state="ready"]')).not.toBeNull());
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  return { guard, ...view };
}

function cards() {
  return within(screen.getByRole('list', { name: 'Projects' })).getAllByRole('link');
}

describe('Projects', () => {
  it('shows the four Projects as cards, each a link named by its Project', async () => {
    await renderProjects();
    const links = cards();
    expect(links).toHaveLength(4);
    const names = links.map((link) => link.getAttribute('href'));
    expect(names).toEqual(expect.arrayContaining(['#/projects/veranza/chat', '#/projects/alder/chat', '#/projects/birchfield/chat', '#/projects/cedar/chat']));
    for (const name of ['Trifecta Veranza', 'Alder Court', 'Birchfield House', 'Cedar Row']) {
      expect(screen.getByRole('link', { name: new RegExp(`^${name}`) })).toBeInTheDocument();
    }
  });

  it('marks Birchfield NDA, Cedar without a scene, and Alder spend as a warning', async () => {
    await renderProjects();
    const birchfield = screen.getByRole('link', { name: /^Birchfield House/ });
    expect(within(birchfield).getByText('NDA')).toBeInTheDocument();
    const cedar = screen.getByRole('link', { name: /^Cedar Row/ });
    expect(within(cedar).getByText('No scene attached')).toBeInTheDocument();
    expect(cedar.querySelector('[data-picture-state="placeholder"]')).not.toBeNull();
    const veranza = screen.getByRole('link', { name: /^Trifecta Veranza/ });
    expect(within(veranza).getByText('Veranza_Tower_A_v14.max')).toBeInTheDocument();
    expect(within(veranza).getByText('$38.40 of $100.00')).toBeInTheDocument();
    const alder = screen.getByRole('link', { name: /^Alder Court/ });
    expect(within(alder).getByText('$82.15 of $100.00')).toHaveClass('tone-warning');
  });

  it('creates a Project named Elm Yard, which appears first', async () => {
    const user = userEvent.setup();
    await renderProjects();
    await user.click(screen.getByRole('button', { name: 'New Project' }));
    const dialog = await screen.findByRole('dialog', { name: 'New Project' });
    await within(dialog).findByLabelText('Name');
    expect(within(dialog).getByText('Scene data, drawings and renders may be sent to outside AI services.')).toBeInTheDocument();
    expect(within(dialog).getByText('Sthyra OS links this folder. It never copies or moves files.')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Name'), 'Elm Yard');
    await user.click(within(dialog).getByRole('button', { name: 'Create Project' }));
    await waitFor(() => expect(cards()).toHaveLength(5));
    expect(screen.queryByRole('dialog', { name: 'New Project' })).toBeNull();
    expect(cards()[0]).toHaveAccessibleName('Elm Yard');
    expect(screen.getByRole('status')).toHaveTextContent('Elm Yard is ready');
  });

  it('shows an inline error for an empty name and creates nothing', async () => {
    const user = userEvent.setup();
    const { guard } = await renderProjects();
    await user.click(screen.getByRole('button', { name: 'New Project' }));
    const dialog = await screen.findByRole('dialog', { name: 'New Project' });
    await within(dialog).findByLabelText('Name');
    await user.click(within(dialog).getByRole('button', { name: 'Create Project' }));
    expect(await within(dialog).findByText('Give the Project a name.')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Name')).toHaveAttribute('aria-invalid', 'true');
    expect(await guard.projects.list()).toHaveLength(4);
  });

  it('brings in an existing folder after a scan', async () => {
    const user = userEvent.setup();
    await renderProjects();
    await user.click(screen.getByRole('button', { name: 'Bring in an existing folder' }));
    const dialog = await screen.findByRole('dialog', { name: 'Bring in an existing folder' });
    await user.click(await within(dialog).findByRole('radio', { name: /Harbour Lofts/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Scan' }));
    await within(dialog).findByText('Nothing is locked until you confirm it in Rules.');
    expect(within(dialog).getByText(/268 objects/)).toBeInTheDocument();
    expect(within(dialog).getByText('52 existing assets will be marked source unknown')).toBeInTheDocument();
    expect(within(dialog).getByText('Harbour_Lofts_v11.max')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Harbour Lofts');
    await user.click(within(dialog).getByRole('radio', { name: /^NDA/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Bring in' }));
    await waitFor(() => expect(cards()).toHaveLength(5));
    const first = cards()[0];
    expect(first).toHaveAccessibleName('Harbour Lofts');
    expect(within(first).getByText('NDA')).toBeInTheDocument();
  });
});
