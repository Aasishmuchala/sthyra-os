import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../../App';
import { createSampleGuard } from '../../../guard/sample';
import type { SampleGuardOptions } from '../../../guard/client';

const CONCEPT_REASON = 'A Concept can never be delivered to a client.';

async function mount(hash: string, options: SampleGuardOptions = {}, prepare?: (g: ReturnType<typeof createSampleGuard>) => void) {
  window.location.hash = `#${hash}`;
  const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0, ...options });
  prepare?.(guard);
  const user = userEvent.setup();
  const view = render(<App guard={guard} />);
  return { guard, user, ...view };
}

async function ready(container: HTMLElement) {
  await waitFor(() => expect(container.querySelector('[data-screen="delivery"][data-state="ready"]')).not.toBeNull(), { timeout: 3000 });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

const section = (name: string) => document.querySelector<HTMLElement>(`[data-section="${name}"]`)!;

describe('Delivery tab', () => {
  it('has four sections in order', async () => {
    const { container } = await mount('/projects/veranza/delivery');
    await ready(container);
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(['From Desk', 'Client review', 'Delivery pack', 'Archive']);
  });

  it('lists Desk deadlines and tasks read-only, saying when Desk was read', async () => {
    const { container } = await mount('/projects/veranza/delivery');
    await ready(container);
    const desk = section('desk');
    expect(within(desk).getByTestId('desk-read')).toHaveTextContent(/^Read from Sthyra Desk .+\. Edit them there\./);
    const deadlines = within(desk).getByRole('list', { name: 'Deadlines' });
    expect(within(deadlines).getByText('Marketing film storyboard')).toBeInTheDocument();
    expect(within(deadlines).getByText('Late')).toBeInTheDocument();
    expect(within(desk).getByText('Cool the travertine on camera C01')).toBeInTheDocument();
    // Read only: nothing in the section can change Desk.
    expect(within(desk).queryByRole('button')).toBeNull();
    expect(within(desk).queryByRole('textbox')).toBeNull();
  });

  it('cedar is not linked to Desk, has no review yet, and its pack has no finals', async () => {
    const { container } = await mount('/projects/cedar/delivery');
    await ready(container);
    expect(within(section('desk')).getByText('Not linked to Sthyra Desk')).toBeInTheDocument();
    expect(within(section('review')).getByText('Nothing sent for review yet')).toBeInTheDocument();
    expect(within(section('pack')).getByText('No pictures to deliver yet')).toBeInTheDocument();
  });

  it('send for review shows the Concepts held back in the Guard’s words, and sends two Finishes', async () => {
    const { container, user, guard } = await mount('/projects/veranza/delivery');
    await ready(container);
    const before = within(section('review')).getAllByRole('row').length;
    await user.click(within(section('review')).getByRole('button', { name: 'Send for review' }));
    const sheet = await screen.findByRole('dialog', { name: 'Send for review' });
    await within(sheet).findByRole('list', { name: 'Pictures' });
    const concept = sheet.querySelector<HTMLElement>('[data-picture="pic-vz-10"]')!;
    expect(within(concept).getByRole('checkbox', { name: 'Entrance canopy as a sketch' })).toBeDisabled();
    expect(within(concept).getByText(CONCEPT_REASON)).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Send for review' })).toBeDisabled();
    expect(within(sheet).getByText('Choose at least one picture.')).toBeInTheDocument();

    await user.click(within(sheet).getByRole('checkbox', { name: 'Dusk relight of camera C01' }));
    await user.click(within(sheet).getByRole('checkbox', { name: 'Night relight of camera C02' }));
    await user.click(within(sheet).getByRole('button', { name: 'Send 2 pictures' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Send for review' })).toBeNull());
    await waitFor(() => expect(within(section('review')).getAllByRole('row')).toHaveLength(before + 1));
    expect(within(section('review')).getByText('Dusk relight of camera C01, Night relight of camera C02')).toBeInTheDocument();
    const pictures = await guard.pictures.list('veranza');
    expect(pictures.find((p) => p.id === 'pic-vz-06')?.sentToClientAt).not.toBeNull();
    expect(pictures.find((p) => p.id === 'pic-vz-10')?.sentToClientAt).toBeNull();
  });

  it('the pack: a Concept cannot be switched in, Build waits for the box, and two builds write two folders', async () => {
    const { container, user, guard } = await mount('/projects/veranza/delivery');
    await ready(container);
    const pack = section('pack');
    expect(within(pack).getByRole('list', { name: 'Delivery pack' })).toBeInTheDocument();

    // Finals: the Concept is listed, off, with the reason.
    const conceptSwitch = within(pack).getByRole('switch', { name: 'Entrance canopy as a sketch in the pack' });
    expect(conceptSwitch).toBeDisabled();
    expect(conceptSwitch).toHaveAttribute('aria-checked', 'false');
    expect(within(pack).getAllByText(CONCEPT_REASON).length).toBeGreaterThanOrEqual(3);
    const finish = within(pack).getByRole('switch', { name: 'Dusk relight of camera C07 in the pack' });
    expect(finish).toHaveAttribute('aria-checked', 'true');
    await user.click(finish);
    await waitFor(() => expect(within(pack).getByRole('switch', { name: 'Dusk relight of camera C07 in the pack' })).toHaveAttribute('aria-checked', 'false'));

    // Licence Note report.
    await user.click(within(pack).getByRole('button', { name: 'Next: Licence Note report' }));
    expect(within(pack).getByText('Terracotta, ribbed red')).toBeInTheDocument();
    expect(within(pack).getAllByText('Source unknown').length).toBe(4);
    expect(within(pack).getByText('Generated Asset')).toBeInTheDocument();
    const box = within(pack).getByRole('checkbox', { name: 'I know 4 items have no Licence Note' });
    expect(box).not.toBeChecked();

    // Scene files, then History and Build, blocked until the box is ticked.
    await user.click(within(pack).getByRole('button', { name: 'Next: Scene files' }));
    expect(within(pack).getByText('Terracotta_Ribbed_Red_bump.png')).toBeInTheDocument();
    expect(within(pack).getAllByText('Missing').length).toBe(2);
    expect(within(pack).getByText('Drive offline')).toBeInTheDocument();
    await user.click(within(pack).getByRole('button', { name: 'Next: History' }));
    expect(within(pack).getByText(/History entries/)).toBeInTheDocument();
    const build = within(pack).getByRole('button', { name: 'Build the pack' });
    expect(build).toBeDisabled();
    expect(within(pack).getByText('Tick the box in the Licence Note report first: 4 items have no Licence Note.')).toBeInTheDocument();

    await user.click(within(pack).getByRole('button', { name: 'Back' }));
    await user.click(within(pack).getByRole('button', { name: 'Back' }));
    await user.click(within(pack).getByRole('checkbox', { name: 'I know 4 items have no Licence Note' }));
    await user.click(within(pack).getByRole('button', { name: 'Next: Scene files' }));
    await user.click(within(pack).getByRole('button', { name: 'Next: History' }));
    await user.click(within(pack).getByRole('button', { name: 'Build the pack' }));
    const built = await within(pack).findByTestId('pack-built');
    expect(built).toHaveTextContent(/\\_delivery\\\d{4}-\d{2}-\d{2}/);
    expect(built).toHaveTextContent('A new folder every time. Nothing is overwritten.');
    const first = (await guard.delivery.pack('veranza')).folder!;
    expect(first).toMatch(/\\_delivery\\\d{4}-\d{2}-\d{2}$/);
    const finals = (await guard.history.list('veranza'))[0];
    expect(finals.kind).toBe('delivery');
    expect(finals.summary).not.toContain('Dusk relight of camera C07');

    // The acknowledgement was for that build only: build again needs the box again.
    await user.click(within(pack).getByRole('button', { name: 'Next: Licence Note report' }));
    expect(within(pack).getByRole('checkbox', { name: 'I know 4 items have no Licence Note' })).not.toBeChecked();
    await user.click(within(pack).getByRole('checkbox', { name: 'I know 4 items have no Licence Note' }));
    await user.click(within(pack).getByRole('button', { name: 'Next: Scene files' }));
    await user.click(within(pack).getByRole('button', { name: 'Next: History' }));
    await user.click(within(pack).getByRole('button', { name: 'Build the pack' }));
    await waitFor(async () => expect((await guard.delivery.pack('veranza')).folder).toBe(`${first}_2`));
    await waitFor(() => expect(within(pack).getByTestId('pack-built')).toHaveTextContent(`${first}_2`));
  });

  it('loading holds the whole screen until every section has answered', async () => {
    const { container } = await mount('/projects/veranza/delivery', {}, (g) => {
      g.delivery.pack = () => new Promise(() => {});
    });
    await waitFor(() => expect(container.querySelector('[data-screen="delivery"]')).not.toBeNull());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(container.querySelector('[data-screen="delivery"]')).toHaveAttribute('data-state', 'loading');
    expect(container.querySelector('[data-section="desk"]')).toBeNull();
  });

  it('the delivery area not answering: its sections show the Guard’s message and Try again; Desk still reads', async () => {
    const { container } = await mount('/projects/veranza/delivery', { failAreas: ['delivery'] });
    await ready(container);
    for (const name of ['review', 'pack']) {
      expect(within(section(name)).getByText('This could not be loaded')).toBeInTheDocument();
      expect(within(section(name)).getByText('The Guard did not answer.')).toBeInTheDocument();
      expect(within(section(name)).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    }
    expect(within(section('desk')).getByText('Marketing film storyboard')).toBeInTheDocument();
  });

  it('the projects area not answering: the workspace says so', async () => {
    const { container } = await mount('/projects/veranza/delivery', { failAreas: ['projects'] });
    await waitFor(() => expect(container.querySelector('[data-screen="workspace"][data-state="error"]')).not.toBeNull());
    expect(screen.getByText('The Guard did not answer.')).toBeInTheDocument();
  });

  it('birchfield, an NDA Project, still delivers its Scene Edits and hands them to review', async () => {
    const { container } = await mount('/projects/birchfield/delivery');
    await ready(container);
    expect(within(section('pack')).getByRole('switch', { name: 'Clubhouse at dusk in the pack' })).toHaveAttribute('aria-checked', 'true');
    expect(within(section('review')).getByText('Clubhouse at dusk')).toBeInTheDocument();
  });
});
