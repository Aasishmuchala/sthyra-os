import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../App';
import { createSampleGuard, type SampleGuard, type SampleGuardOptions } from '../../guard/sample';

const fresh = (options: SampleGuardOptions = {}) => createSampleGuard({ latencyMs: 0, applyStepMs: 0, ...options });

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

async function open(route = '/hub', guard: SampleGuard = fresh()) {
  window.location.hash = `#${route}`;
  const view = render(<App guard={guard} />);
  await waitFor(() => expect(view.container.querySelector('[data-screen="hub"][data-state="ready"]')).not.toBeNull(), { timeout: 3000 });
  await settle();
  return { ...view, guard, user: userEvent.setup() };
}

async function sheet(name: string): Promise<HTMLElement> {
  let found: HTMLElement | null = null;
  await waitFor(() => {
    found = document.querySelector<HTMLElement>(`[data-sheet="${name}"]`);
    expect(found).not.toBeNull();
  });
  return found!;
}

/** A sheet whose content has loaded (no skeleton left). */
async function loadedSheet(name: string): Promise<HTMLElement> {
  const el = await sheet(name);
  await waitFor(() => expect(el.querySelector('[aria-busy="true"]')).toBeNull());
  return el;
}

async function slimChange(guard: SampleGuard): Promise<string> {
  const outcome = await guard.tools.submit({ projectId: 'veranza', role: 'technical', requestKind: 'extension-command', action: 'maxslim.slim-scene' });
  if (outcome.status !== 'awaiting-decision') throw new Error('expected a waiting Change');
  return outcome.changeId;
}

describe('Hub', () => {
  it('has the three headings in order and no controls in Max Plugins', async () => {
    await open();
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(['Extensions', 'Connectors', 'Max Plugins']);
    const section = screen.getByRole('list', { name: 'Max Plugins' }).closest('section') as HTMLElement;
    expect(within(section).getAllByRole('listitem')).toHaveLength(7);
    expect(within(section).queryAllByRole('button')).toHaveLength(0);
    expect(within(section).queryAllByRole('switch')).toHaveLength(0);
    expect(within(section).queryAllByRole('link')).toHaveLength(0);
    expect(section.querySelectorAll('input, select, textarea, [tabindex]')).toHaveLength(0);
    expect(screen.queryByTestId('max-not-running')).toBeNull();
  });

  it('lists the six Extensions, toggles one and opens MatForge in its sheet', async () => {
    const { user } = await open();
    for (const name of ['MatForge', 'MaxSlim', 'MaxOptimizer', 'MaxRescue', 'MaxGaffer', 'MaxDirector']) {
      expect(screen.getByRole('switch', { name: `${name} on` })).toBeInTheDocument();
    }
    const rescue = screen.getByRole('switch', { name: 'MaxRescue on' });
    expect(rescue).toHaveAttribute('aria-checked', 'false');
    await user.click(rescue);
    await waitFor(() => expect(screen.getByRole('switch', { name: 'MaxRescue on' })).toHaveAttribute('aria-checked', 'true'));

    const list = screen.getByRole('list', { name: 'Extensions' });
    await user.click(within(list).getByRole('button', { name: 'MatForge' }));
    expect(window.location.hash).toContain('extension=matforge');
    await waitFor(() => expect(within(list).getByRole('button', { name: 'MatForge' })).toHaveAttribute('aria-current', 'true'));
    const el = await loadedSheet('extension');
    const command = el.querySelector<HTMLElement>('[data-command="build-from-photo"]')!;
    expect(within(command).getByText('Add')).toBeInTheDocument();
    expect(within(command).getByText('Paid step')).toBeInTheDocument();
    expect(within(el).getByText('Who may call it')).toBeInTheDocument();
    expect(within(el).getByText('Material')).toBeInTheDocument();
    expect(within(el).getByText('Documentation')).toBeInTheDocument();
  });

  it('MaxSlim: its failed run opens to the error, the after-check and a link to chg-0122', async () => {
    const { user } = await open('/hub?extension=maxslim');
    const el = await loadedSheet('extension');
    expect(within(el).getByText('Wants 9.0 or later. Found 8.2.1')).toBeInTheDocument();
    const run = el.querySelector<HTMLElement>('[data-run="run-0884"]')!;
    expect(run).not.toBeNull();
    await user.click(within(run).getByRole('button', { name: /What happened/ }));
    expect(within(run).getByText('It changed more than it declared.')).toBeInTheDocument();
    expect(within(run).getByText('The Guard undid the step. Nothing is different in the scene.')).toBeInTheDocument();
    const link = await within(run).findByRole('link', { name: 'Open chg-0122 in Chat' });
    expect(link.getAttribute('href')).toBe('#/projects/veranza/chat?change=chg-0122');
    await user.click(link);
    await waitFor(() => expect(window.location.hash).toBe('#/projects/veranza/chat?change=chg-0122'));
  });

  it('changes a setting through the Guard', async () => {
    const { user, guard } = await open('/hub?extension=maxslim');
    const el = await loadedSheet('extension');
    await user.selectOptions(within(el).getByRole('combobox', { name: 'Resize maps larger than' }), '8K');
    await waitFor(async () => {
      const detail = await guard.hub.extension('maxslim');
      expect(detail.settings.find((s) => s.id === 'map-limit')!.value).toBe('8K');
    });
    await waitFor(() => expect(within(el).getByRole('combobox', { name: 'Resize maps larger than' })).toHaveValue('8K'));

    const folder = within(el).getByRole('textbox', { name: 'Report folder' });
    await user.clear(folder);
    await user.type(folder, '_reports');
    await user.click(within(el).getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect((await guard.hub.extension('maxslim')).settings.find((s) => s.id === 'report-folder')!.value).toBe('_reports'));
  });

  it('switching off with Changes waiting asks first, in the sheet and in the list', async () => {
    const guard = fresh();
    const first = await slimChange(guard);
    const second = await slimChange(guard);
    const { user } = await open('/hub?extension=maxslim', guard);
    const el = await loadedSheet('extension');
    expect(within(el).getByText('2 Changes are waiting on this Extension. They will be refused if it is switched off.')).toBeInTheDocument();

    await user.click(within(el).getByRole('switch', { name: 'MaxSlim on' }));
    const confirm = await sheet('confirm');
    expect(within(confirm).getByText('2 Changes are waiting on this Extension. They will be refused if it is switched off.')).toBeInTheDocument();
    expect(within(confirm).getByText(first)).toBeInTheDocument();
    expect(within(confirm).getByText(second)).toBeInTheDocument();
    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(document.querySelector('[data-sheet="confirm"]')).toBeNull());
    expect((await guard.hub.extension('maxslim')).enabled).toBe(true);

    await user.click(within(el).getByRole('switch', { name: 'MaxSlim on' }));
    await user.click(within(await sheet('confirm')).getByRole('button', { name: 'Switch it off' }));
    await waitFor(() => expect(within(el).getByRole('switch', { name: 'MaxSlim on' })).toHaveAttribute('aria-checked', 'false'));
    await expect(guard.decisions.approve(first)).rejects.toMatchObject({ code: 'extension-off' });

    // From the list: switched back on at once, and off again only after asking.
    await user.click(within(el).getByRole('button', { name: 'Close' }));
    const row = within(screen.getByRole('list', { name: 'Extensions' })).getByRole('switch', { name: 'MaxSlim on' });
    await user.click(row);
    await waitFor(() => expect(row).toHaveAttribute('aria-checked', 'true'));
    await user.click(row);
    expect(within(await sheet('confirm')).getByRole('button', { name: 'Switch it off' })).toBeInTheDocument();
  });

  it('the Higgsfield sheet shows its key and spend; Poliigon says why it waits', async () => {
    const { user } = await open('/hub?connector=higgsfield');
    let el = await loadedSheet('connector');
    expect(within(el).getByText('Stored')).toBeInTheDocument();
    const keyLink = within(el).getByRole('link', { name: 'Replace it in Settings' });
    expect(keyLink.getAttribute('href')).toBe('#/settings?key=key-higgsfield');
    expect(within(el).getByText('Trifecta Veranza')).toBeInTheDocument();
    expect(within(el).getByText('Alder Court')).toBeInTheDocument();
    expect(within(el).getByRole('button', { name: 'Sign out' })).toBeInTheDocument();

    await user.click(within(el).getByRole('button', { name: 'Close' }));
    const sources = screen.getByRole('list', { name: 'Sources' });
    await user.click(within(sources).getByRole('button', { name: 'Poliigon' }));
    expect(window.location.hash).toContain('connector=poliigon');
    el = await loadedSheet('connector');
    expect(
      within(el).getByText("Waiting for the vendor's written answer. Until it arrives this Source is By Hand: you download, Sthyra OS files."),
    ).toBeInTheDocument();
    expect(within(el).getByText('The email is drafted and not yet sent.')).toBeInTheDocument();
    expect(within(el).getByText('Needs no key.')).toBeInTheDocument();
  });

  it('opens the SDK document', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'The SDK document' }));
    expect(window.location.hash).toContain('sdk=1');
    const el = await loadedSheet('sdk');
    for (const heading of ['Commands and levels', 'The common result', 'Reaching the scene only through the Guard']) {
      expect(within(el).getByRole('heading', { name: new RegExp(heading) })).toBeInTheDocument();
    }
  });

  it('says when 3ds Max is not running', async () => {
    const guard = fresh();
    await guard.demo.setMaxRunning(false);
    await open('/hub', guard);
    expect(screen.getByTestId('max-not-running')).toHaveTextContent('3ds Max is not running. This is what was detected last time.');
  });

  it('loading: the screen and a sheet show their skeletons', async () => {
    window.location.hash = '#/hub?extension=maxslim';
    const { container } = render(<App guard={fresh({ latencyMs: 60_000 })} />);
    expect(container.querySelector('[data-screen="hub"][data-state="loading"]')).not.toBeNull();
    const el = await sheet('extension');
    expect(el.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it('error: the screen and each sheet say the Guard did not answer, with Try again', async () => {
    window.location.hash = '#/hub?connector=higgsfield';
    const { container } = render(<App guard={fresh({ failAreas: ['hub'] })} />);
    await waitFor(() => expect(container.querySelector('[data-screen="hub"][data-state="error"]')).not.toBeNull());
    expect(within(container.querySelector('[data-screen="hub"]') as HTMLElement).getByText('The Guard did not answer.')).toBeInTheDocument();
    const el = await sheet('connector');
    expect(await within(el).findByText('This could not be loaded')).toBeInTheDocument();
    expect(within(el).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    // An error is not an unknown id: the sheet stays.
    expect(window.location.hash).toContain('connector=higgsfield');
  });

  it('an unknown Extension or Connector says so once and removes its parameter', async () => {
    await open('/hub?extension=nope');
    expect(await screen.findByText('That Extension is not in the Hub.')).toBeInTheDocument();
    await waitFor(() => expect(window.location.hash).not.toContain('extension='));
    expect(document.querySelector('[data-sheet="extension"]')).toBeNull();
  });

  it('an unknown Connector says so once and removes its parameter', async () => {
    await open('/hub?connector=nope');
    expect(await screen.findByText('That Connector is not in the Hub.')).toBeInTheDocument();
    await waitFor(() => expect(window.location.hash).not.toContain('connector='));
  });

  it('lists the nine Connectors; Runway has no stored key and shows the way to it; Sketchfab signs out and in', async () => {
    const { user } = await open();
    const sources = screen.getByRole('list', { name: 'Sources' });
    const services = screen.getByRole('list', { name: 'Services' });
    for (const name of ['Poly Haven', 'ambientCG', 'Sketchfab', 'Poliigon', 'Chaos Cosmos']) {
      expect(within(sources).getByRole('button', { name })).toBeInTheDocument();
    }
    for (const name of ['Higgsfield', 'Runway', 'Sthyra Desk', 'Render manager']) {
      expect(within(services).getByRole('button', { name })).toBeInTheDocument();
    }
    const section = sources.closest('section') as HTMLElement;
    expect(within(section).getAllByText('Waiting for a written answer')).toHaveLength(2);
    const runway = within(services).getByRole('button', { name: 'Runway' }).closest('li') as HTMLElement;
    expect(within(runway).queryByRole('button', { name: 'Sign in' })).toBeNull();
    expect(await within(runway).findByRole('link', { name: 'Store the key' })).toHaveAttribute('href', '#/settings?key=key-runway');
    const sketchfab = within(sources).getByRole('button', { name: 'Sketchfab' }).closest('li') as HTMLElement;
    await user.click(within(sketchfab).getByRole('button', { name: 'Sign out' }));
    await user.click(await within(sketchfab).findByRole('button', { name: 'Sign in' }));
    expect(await within(sketchfab).findByRole('button', { name: 'Sign out' })).toBeInTheDocument();
    // Signing in from the card does not open the sheet.
    expect(window.location.hash).not.toContain('connector=');
  });

  it('the overview counts what the Hub holds', async () => {
    await open();
    const overview = screen.getByRole('region', { name: 'Overview' });
    expect(within(overview).getByRole('button', { name: 'Extensions: 4 of 6 on' })).toBeInTheDocument();
    expect(within(overview).getByRole('button', { name: 'Connectors: 5 of 9 ready' })).toBeInTheDocument();
    expect(within(overview).getByRole('button', { name: 'Max Plugins: 6 of 7 detected' })).toBeInTheDocument();
    const spend = overview.querySelector<HTMLElement>('[data-stat="Spend this month"]')!;
    expect(spend.tagName).not.toBe('BUTTON');
    expect(spend).toHaveTextContent('$87.10');
    expect(spend).toHaveTextContent('through Connectors');
    expect(within(spend).queryAllByRole('button')).toHaveLength(0);
  });

  it('an overview figure brings its section into view', async () => {
    const scrolled: Element[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    try {
      const { user } = await open();
      await user.click(screen.getByRole('button', { name: 'Connectors: 5 of 9 ready' }));
      expect(scrolled).toHaveLength(1);
      expect(scrolled[0]).toBe(screen.getByRole('heading', { level: 2, name: 'Connectors' }).closest('section'));
      await user.click(screen.getByRole('button', { name: 'Max Plugins: 6 of 7 detected' }));
      expect(scrolled[1]).toBe(screen.getByRole('list', { name: 'Max Plugins' }).closest('section'));
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it('"Needs you" lists Forest Pack, Runway, Poliigon and Chaos Cosmos, each with at most one action', async () => {
    const { user } = await open();
    const list = screen.getByRole('list', { name: 'Needs you' });
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(4));
    await waitFor(() => expect(list.querySelector('[aria-busy="true"]')).toBeNull());
    const rows = within(list).getAllByRole('listitem');
    expect(rows.map((r) => r.getAttribute('data-needs'))).toEqual(['forest-pack', 'runway', 'poliigon', 'cosmos']);
    expect(screen.queryByText('Nothing here needs you.')).toBeNull();

    expect(rows[0]).toHaveTextContent('MaxSlim needs Forest Pack 9.0 or later. Forest Pack 8.2.1 is installed.');
    expect(within(rows[0]).queryAllByRole('button')).toHaveLength(0);
    expect(within(rows[0]).queryAllByRole('link')).toHaveLength(0);

    expect(rows[1]).toHaveTextContent('Runway: no key is stored.');
    expect(within(rows[1]).getByRole('link', { name: 'Store the key' })).toHaveAttribute('href', '#/settings?key=key-runway');

    expect(rows[3]).toHaveTextContent("Chaos Cosmos is waiting for the vendor's written answer. Until then it is By Hand.");
    await user.click(within(rows[2]).getByRole('button', { name: 'Open Poliigon' }));
    expect(window.location.hash).toContain('connector=poliigon');
    expect(await loadedSheet('connector')).toBeInTheDocument();
  });

  it('using an Extension card\'s switch does not open its sheet', async () => {
    const { user } = await open();
    const list = screen.getByRole('list', { name: 'Extensions' });
    await user.click(within(list).getByRole('switch', { name: 'MaxDirector on' }));
    await waitFor(() => expect(within(list).getByRole('switch', { name: 'MaxDirector on' })).toHaveAttribute('aria-checked', 'true'));
    expect(window.location.hash).not.toContain('extension=');
    expect(document.querySelector('[data-sheet="extension"]')).toBeNull();
  });

  it('a Connector card\'s Sign out does not open its sheet', async () => {
    const { user, guard } = await open();
    const card = within(screen.getByRole('list', { name: 'Services' })).getByRole('button', { name: 'Higgsfield' }).closest('li') as HTMLElement;
    await user.click(within(card).getByRole('button', { name: 'Sign out' }));
    await waitFor(async () => expect((await guard.hub.connectors()).find((c) => c.id === 'higgsfield')!.state).toBe('signed-out'));
    expect(window.location.hash).not.toContain('connector=');
    expect(document.querySelector('[data-sheet="connector"]')).toBeNull();
  });

  it('cards say commands in plain words and NDA availability on its own line; a card with nothing to do has no footer', async () => {
    await open();
    const matforge = screen.getByRole('list', { name: 'MatForge commands' });
    const command = within(matforge).getByText('Build a new material from a reference photo');
    expect(command).toHaveAttribute('title', 'build-from-photo');
    expect(within(matforge).queryByText('build-from-photo')).toBeNull();

    const services = screen.getByRole('list', { name: 'Services' });
    const card = (name: string) => within(services).getByRole('button', { name }).closest('li') as HTMLElement;
    expect(card('Sthyra Desk')).toHaveTextContent('Works on NDA Projects');
    expect(card('Higgsfield')).toHaveTextContent('Not on NDA Projects');
    expect(card('Higgsfield').querySelector('.hub-card__foot')).toHaveTextContent('$87.10 this month');
    expect(card('Render manager').querySelector('.hub-card__foot')).toBeNull();
  });

});
