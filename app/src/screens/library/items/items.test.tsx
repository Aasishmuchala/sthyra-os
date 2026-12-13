// The Library item (T11): maps and facts, the Licence Note form, use in a scene, Generated Assets,
// search by one's own picture, and the loading, error, empty and unknown-id states.

import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../../App';
import { createSampleGuard } from '../../../guard/sample';
import { GuardError } from '../../../guard/types';

type Guard = ReturnType<typeof createSampleGuard>;

const fresh = () => createSampleGuard({ latencyMs: 0, applyStepMs: 0 });

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

async function mount(path: string, guard: Guard = fresh(), expectState: 'ready' | 'error' = 'ready') {
  const user = userEvent.setup();
  window.location.hash = `#${path}`;
  const view = render(<App guard={guard} />);
  await waitFor(() => expect(view.container.querySelector(`[data-screen="library"][data-state="${expectState}"]`)).not.toBeNull());
  await settle();
  return { user, guard, ...view };
}

const sheet = (name: string) => screen.findByRole('dialog', { name });
const cards = (container: HTMLElement) => Array.from(container.querySelectorAll<HTMLElement>('.library-card'));
const card = (container: HTMLElement, id: string) => container.querySelector<HTMLElement>(`.library-card[data-item="${id}"]`)!;

describe('Library item', () => {
  it("a material's sheet lists its maps, what is absent, what is incomplete and its folder", async () => {
    await mount('/library?item=lib-m14');
    const dialog = await sheet('Brick, clinker grey');
    const maps = await within(dialog).findByRole('region', { name: 'Maps' });
    expect(within(maps).getByText('Colour')).toBeInTheDocument();
    expect(within(maps).getAllByText('Absent')).toHaveLength(2);
    const incomplete = within(dialog).getByLabelText('What is incomplete');
    expect(within(incomplete).getByText('No normal map')).toBeInTheDocument();
    expect(within(incomplete).getByText('Largest map is 1K')).toBeInTheDocument();
    expect(within(dialog).getByText('L:\\Library\\Materials\\Masonry\\Brick_Clinker_Grey')).toBeInTheDocument();
  });

  it("an asset's sheet lists its facts with warnings", async () => {
    await mount('/library?item=lib-a03');
    const dialog = await sheet('Pendant light, brass');
    const facts = await within(dialog).findByRole('region', { name: 'Asset checks' });
    for (const label of ['Polygons', 'Largest texture', 'Scale', 'Format', 'Proxy', 'Renderer fit']) {
      expect(within(facts).getByText(label)).toBeInTheDocument();
    }
    expect(within(facts).getAllByLabelText('Warning').length).toBeGreaterThanOrEqual(2);
    expect(within(dialog).getByText('Its materials are Corona, not V-Ray')).toBeInTheDocument();
  });

  it('cards mark an incomplete item and a Generated Asset', async () => {
    const { container } = await mount('/library');
    await waitFor(() => expect(within(card(container, 'lib-m14')).getByText('incomplete')).toBeInTheDocument());
    expect(within(card(container, 'lib-m04')).queryByText('incomplete')).toBeNull();
    expect(within(card(container, 'lib-a08')).getByText('Generated Asset')).toBeInTheDocument();
  });

  it('writing a Licence Note takes the item out of "Source unknown only"', async () => {
    const { user, container } = await mount('/library?item=lib-m14');
    const dialog = await sheet('Brick, clinker grey');
    await user.click(await within(dialog).findByRole('button', { name: 'Write a Licence Note' }));
    const form = within(dialog).getByRole('form', { name: 'Write a Licence Note' });
    expect(within(form).getByRole('button', { name: 'Save the Licence Note' })).toBeDisabled();
    expect(within(form).getByText('Say where it came from first.')).toBeInTheDocument();
    await user.type(within(form).getByLabelText('Source'), 'Studio archive, 2019 tender set');
    await user.type(within(form).getByLabelText('Licence'), 'Studio own');
    await user.click(within(form).getByRole('button', { name: 'Save the Licence Note' }));
    await waitFor(() => expect(within(dialog).queryByRole('form', { name: 'Write a Licence Note' })).toBeNull());
    const note = within(dialog).getByRole('region', { name: 'Licence Note' });
    expect(within(note).getByText('Studio archive, 2019 tender set')).toBeInTheDocument();
    expect(within(note).queryByText('source unknown')).toBeNull();

    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    await user.click(screen.getByRole('checkbox', { name: 'Source unknown only' }));
    await waitFor(() => expect(cards(container).length).toBeLessThan(24));
    expect(card(container, 'lib-m14')).toBeNull();
    expect(cards(container).length).toBeGreaterThan(0);
  });

  it('applies a material to the selection on Trifecta Veranza and follows "Review the Change" to its decision', async () => {
    const { user } = await mount('/library?item=lib-m04');
    const dialog = await sheet('Concrete, board-formed');
    await user.selectOptions(await within(dialog).findByRole('combobox', { name: 'Project' }), 'veranza');
    await within(dialog).findByText(/3 objects selected: Facade_Cladding_West_T1/);
    await user.click(within(dialog).getByRole('button', { name: 'Apply to the selection in Veranza_Tower_A_v14.max' }));
    const link = await within(dialog).findByRole('link', { name: 'Review the Change' });
    const href = link.getAttribute('href') ?? '';
    expect(href).toMatch(/^#\/projects\/veranza\/chat\?change=chg-\d+$/);
    await user.click(link);
    await waitFor(() => expect(window.location.hash).toBe(href));
    const decision = await screen.findByRole('dialog', {}, { timeout: 3000 });
    expect(decision.textContent).toContain('Concrete, board-formed');
  });

  it('Cedar Row cannot be chosen and says why; the Guard refuses it if forced; a busy 3ds Max is refused in its words', async () => {
    const { user, guard } = await mount('/library?item=lib-m04');
    const dialog = await sheet('Concrete, board-formed');
    const select = await within(dialog).findByRole('combobox', { name: 'Project' });
    const cedar = within(select).getByRole('option', { name: 'Cedar Row · no Attached Scene' }) as HTMLOptionElement;
    expect(cedar.disabled).toBe(true);
    expect(within(dialog).getByText('Cedar Row has no Attached Scene. It cannot be chosen.')).toBeInTheDocument();

    const forced = await guard.library.useInScene('lib-m04', 'cedar');
    expect(forced.status).toBe('refused');
    if (forced.status === 'refused') expect(forced.refusal.code).toBe('no-attached-scene');

    await user.selectOptions(select, 'alder');
    await within(dialog).findByText(/2 objects selected/);
    await user.click(within(dialog).getByRole('button', { name: 'Apply to the selection in Alder_Court_Block_B_v07.max' }));
    const refused = await within(dialog).findByTestId('use-in-scene-outcome');
    expect(refused).toHaveTextContent('Refused by the Guard');
    expect(refused).toHaveTextContent('3ds Max is busy');
  });

  it('places an asset on Sthyra_Assets', async () => {
    const { user, guard } = await mount('/library?item=lib-a01');
    const dialog = await sheet('Olive tree, mature');
    await user.selectOptions(await within(dialog).findByRole('combobox', { name: 'Project' }), 'veranza');
    await user.click(within(dialog).getByRole('button', { name: 'Place in Veranza_Tower_A_v14.max' }));
    const outcome = await within(dialog).findByTestId('use-in-scene-outcome');
    expect(outcome).toHaveTextContent('Placed on the layer Sthyra_Assets. Nothing that existed was altered.');
    expect(outcome).toHaveTextContent('A V-Ray proxy');
    expect((await guard.scene.objects('veranza', { layer: 'Sthyra_Assets' })).total).toBe(1);
  });

  it('a Generated Asset in the foreground is refused, then promoted, then placed', async () => {
    const { user } = await mount('/library?item=lib-a08');
    const dialog = await sheet('Background shrub mass');
    await user.selectOptions(await within(dialog).findByRole('combobox', { name: 'Project' }), 'veranza');
    await user.click(within(dialog).getByRole('radio', { name: 'Foreground' }));
    await user.click(within(dialog).getByRole('button', { name: 'Place in Veranza_Tower_A_v14.max' }));
    const refused = await within(dialog).findByTestId('use-in-scene-error');
    expect(refused).toHaveTextContent('placed only in the background until an artist promotes it');

    await user.click(within(dialog).getByRole('button', { name: 'Promote' }));
    const confirm = await screen.findByRole('dialog', { name: 'Promote Background shrub mass?' });
    expect(within(confirm).getByText('It may then be placed in the foreground.')).toBeInTheDocument();
    await user.click(within(confirm).getByRole('button', { name: 'Promote' }));
    await waitFor(() => expect(within(dialog).getByTestId('promoted-by')).toHaveTextContent(/^Promoted by /));
    expect(within(dialog).queryByRole('button', { name: 'Promote' })).toBeNull();

    await user.click(within(dialog).getByRole('button', { name: 'Place in Veranza_Tower_A_v14.max' }));
    const placed = await within(dialog).findByTestId('use-in-scene-outcome');
    expect(placed).toHaveTextContent('Placed on the layer Sthyra_Assets.');
    expect(placed).toHaveTextContent('Foreground');
  });

  it('search by one\'s own picture returns matches, with the line that nothing is sent out', async () => {
    const { user, container } = await mount('/library?picture=1');
    const dialog = await sheet('Search by picture');
    expect(within(dialog).getByText('Matching happens on this workstation. Nothing is sent out, so it works on NDA Projects.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Find alike items' })).toBeDisabled();
    await user.upload(within(dialog).getByLabelText('Your own picture', { selector: 'input' }), new File(['x'], 'photo.jpg', { type: 'image/jpeg' }));
    await user.click(within(dialog).getByRole('button', { name: 'Find alike items' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Search by picture' })).toBeNull());
    expect(window.location.hash).not.toContain('picture=1');
    expect(screen.getByText('Looks like: photo.jpg')).toBeInTheDocument();
    expect(cards(container).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/% alike$/)).toHaveLength(cards(container).length);
  });

  it('loading: the item sheet shows a skeleton while the item loads', async () => {
    const guard = fresh();
    guard.library.itemDetail = () => new Promise(() => {});
    await mount('/library?item=lib-m04', guard);
    const dialog = await sheet('Concrete, board-formed');
    expect(within(dialog).getByText('Loading the item')).toBeInTheDocument();
    expect(dialog.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it("error: the item sheet shows the Guard's message and Try again", async () => {
    const guard = fresh();
    const real = guard.library.itemDetail;
    let failing = true;
    guard.library.itemDetail = (id) => (failing ? Promise.reject(new GuardError('invalid-state', 'The Guard did not answer.')) : real(id));
    const { user } = await mount('/library?item=lib-m04', guard);
    const dialog = await sheet('Concrete, board-formed');
    expect(await within(dialog).findByText('This could not be loaded')).toBeInTheDocument();
    expect(within(dialog).getByText('The Guard did not answer.')).toBeInTheDocument();
    failing = false;
    await user.click(within(dialog).getByRole('button', { name: 'Try again' }));
    expect(await within(dialog).findByRole('region', { name: 'Maps' })).toBeInTheDocument();
  });

  it('error: with the library not answering, the screen shows the error', async () => {
    const { container } = await mount('/library?item=lib-m04', createSampleGuard({ latencyMs: 0, applyStepMs: 0, failAreas: ['library'] }), 'error');
    expect(container.querySelector('[data-screen="library"][data-state="error"]')).not.toBeNull();
    expect(screen.getAllByText('The Guard did not answer.').length).toBeGreaterThan(0);
  });

  it('an unknown item id says so once and removes itself from the address', async () => {
    await mount('/library?item=lib-nothing');
    expect(await screen.findByText('That item is not in the Library.')).toBeInTheDocument();
    await waitFor(() => expect(window.location.hash).not.toContain('item='));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('empty: with no Project holding an Attached Scene, "Use in a scene" says what will appear', async () => {
    const guard = fresh();
    const list = guard.projects.list;
    guard.projects.list = async () => (await list()).filter((p) => p.id === 'cedar');
    await mount('/library?item=lib-m04', guard);
    const dialog = await sheet('Concrete, board-formed');
    expect(await within(dialog).findByText('No Project has an Attached Scene')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Apply to the selection/ })).toBeNull();
  });
});
