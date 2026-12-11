import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../../App';
import { createSampleGuard } from '../../../guard/sample';
import type { SampleGuardOptions } from '../../../guard/client';

const FINISH_NEEDS_RENDER = 'A Finish starts from a real render. A picture made from a viewport grab is a Concept.';
const CONCEPT_REASON = 'A Concept can never be delivered to a client.';

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

/** Mounts the app at a hash route and waits for the Pictures screen to be ready. */
async function mount(hash: string, options: SampleGuardOptions = {}) {
  window.location.hash = `#${hash}`;
  const user = userEvent.setup();
  const view = render(<App guard={createSampleGuard({ latencyMs: 0, applyStepMs: 0, ...options })} />);
  await waitFor(() => expect(view.container.querySelector('[data-screen="pictures"][data-state="ready"]')).not.toBeNull(), { timeout: 3000 });
  await settle();
  return { user, ...view };
}

async function openMake(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Make a picture' }));
  const sheet = await screen.findByRole('dialog', { name: 'Make a picture' });
  await within(sheet).findByRole('radio', { name: /Arrival court, viewport/ });
  return sheet;
}

describe('Make a picture', () => {
  it('makes a Concept from a viewport grab through the quote and the run', async () => {
    const { user, container } = await mount('/projects/veranza/pictures');
    const conceptsBefore = container.querySelectorAll('[data-section="concept"] .picture-card').length;
    const sheet = await openMake(user);
    expect(within(sheet).getByText('You will see the cost before anything runs.')).toBeInTheDocument();
    await user.click(within(sheet).getByRole('radio', { name: /Arrival court, viewport/ }));
    await user.click(within(sheet).getByRole('radio', { name: 'Concept' }));
    await user.type(within(sheet).getByRole('textbox', { name: 'Instruction' }), 'A pencil sketch of the arrival court.');
    await user.click(within(sheet).getByRole('button', { name: 'Get the quote' }));
    const quote = await within(sheet).findByRole('region', { name: 'Quote' });
    expect(within(quote).getByText('Through Higgsfield')).toBeInTheDocument();
    expect(within(quote).getByText('Spend afterwards')).toBeInTheDocument();
    expect(within(quote).getByText('Monthly cap')).toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: 'Run for $0.45' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Make a picture' })).toBeNull());
    expect(screen.getByText('Concept made. It is in the Concept section.')).toBeInTheDocument();
    await waitFor(() => expect(container.querySelectorAll('[data-section="concept"] .picture-card')).toHaveLength(conceptsBefore + 1));
    expect(window.location.hash).not.toContain('make=');
  });

  it('Finish cannot be chosen for a viewport grab, and says why in the Guard sentence', async () => {
    const { user } = await mount('/projects/veranza/pictures');
    const sheet = await openMake(user);
    await user.click(within(sheet).getByRole('radio', { name: /Camera C01 render/ }));
    expect(within(sheet).getByRole('radio', { name: 'Finish' })).toBeEnabled();
    await user.click(within(sheet).getByRole('radio', { name: 'Finish' }));
    await user.click(within(sheet).getByRole('radio', { name: /Roof of tower A, viewport/ }));
    const finish = within(sheet).getByRole('radio', { name: 'Finish' });
    expect(finish).toBeDisabled();
    expect(finish).not.toBeChecked();
    expect(finish).toHaveAccessibleDescription(FINISH_NEEDS_RENDER);
    expect(within(sheet).getByText('Viewport grab', { selector: '[data-source="src-vz-g02"] *' })).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Get the quote' })).toBeDisabled();
    expect(within(sheet).getByText('Choose Finish or Concept.')).toBeInTheDocument();
  });

  it('Runway is the fallback and, signed out, cannot be chosen; it links to its Connector', async () => {
    const { user } = await mount('/projects/veranza/pictures');
    const sheet = await openMake(user);
    const runway = await within(sheet).findByRole('radio', { name: /Runway/ });
    expect(runway).toBeDisabled();
    expect(runway).toHaveAccessibleDescription('Runway is not signed in, so it cannot be chosen.');
    expect(within(sheet).getByRole('radio', { name: /Higgsfield/ })).toBeChecked();
    expect(within(sheet).getByRole('link', { name: 'Open its Connector in the Hub' })).toHaveAttribute('href', '#/hub?connector=runway');
  });

  it('declining the Quote runs nothing and returns to the choices', async () => {
    const { user, container } = await mount('/projects/veranza/pictures?make=src-vz-c01');
    const finishesBefore = container.querySelectorAll('[data-section="finish"] .picture-card').length;
    const sheet = await screen.findByRole('dialog', { name: 'Make a picture' });
    // make=<sourceId> starts from that source.
    expect(await within(sheet).findByRole('radio', { name: /Camera C01 render/ })).toBeChecked();
    await user.click(within(sheet).getByRole('radio', { name: 'Finish' }));
    await user.type(within(sheet).getByRole('textbox', { name: 'Instruction' }), 'Dusk relight.');
    await user.click(within(sheet).getByRole('button', { name: 'Get the quote' }));
    await user.click(await within(sheet).findByRole('button', { name: 'Decline' }));
    expect(await screen.findByText('Declined. Nothing ran.')).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Get the quote' })).toBeInTheDocument();
    expect(container.querySelectorAll('[data-section="finish"] .picture-card')).toHaveLength(finishesBefore);
  });

  it('on birchfield the button is disabled with the reason, and the Guard refuses if the sheet is forced open', async () => {
    const { user } = await mount('/projects/birchfield/pictures');
    expect(screen.getByRole('button', { name: 'Make a picture' })).toBeDisabled();
    expect(screen.getByText('Making a picture is off on an NDA Project. No picture leaves the studio.')).toBeInTheDocument();

    window.location.hash = '#/projects/birchfield/pictures?make=new';
    const sheet = await screen.findByRole('dialog', { name: 'Make a picture' });
    await user.click(await within(sheet).findByRole('radio', { name: /Camera C01 render/ }));
    await user.click(within(sheet).getByRole('radio', { name: 'Finish' }));
    await user.type(within(sheet).getByRole('textbox', { name: 'Instruction' }), 'Dusk relight.');
    await user.click(within(sheet).getByRole('button', { name: 'Get the quote' }));
    const refusal = await within(sheet).findByTestId('make-refusal');
    expect(refusal).toHaveTextContent('The Guard refused this');
    expect(refusal).toHaveTextContent(/NDA/);
    expect(within(sheet).queryByRole('region', { name: 'Quote' })).toBeNull();
  });

  it('an unknown source in the address toasts once and removes the parameter', async () => {
    await mount('/projects/veranza/pictures?make=src-none');
    expect(await screen.findByText('That render or viewport grab is not in this Project.')).toBeInTheDocument();
    await waitFor(() => expect(window.location.hash).not.toContain('make='));
    expect(screen.queryByRole('dialog', { name: 'Make a picture' })).toBeNull();
  });

  it('cedar has nothing to make a picture from', async () => {
    await mount('/projects/cedar/pictures?make=new');
    const sheet = await screen.findByRole('dialog', { name: 'Make a picture' });
    expect(await within(sheet).findByText('Nothing to make a picture from yet')).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Get the quote' })).toBeDisabled();
  });

  it('shows a skeleton while the sources load', async () => {
    window.location.hash = '#/projects/veranza/pictures?make=new';
    // The Project loads; the sources never answer.
    const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    guard.pictures.sources = () => new Promise(() => {});
    render(<App guard={guard} />);
    const sheet = await screen.findByRole('dialog', { name: 'Make a picture' }, { timeout: 3000 });
    expect(sheet.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(within(sheet).getByText('Loading the renders and viewport grabs')).toBeInTheDocument();
  });

  it('shows the Guard message and Try again when the pictures area does not answer', async () => {
    window.location.hash = '#/projects/veranza/pictures?make=new';
    render(<App guard={createSampleGuard({ latencyMs: 0, applyStepMs: 0, failAreas: ['pictures'] })} />);
    const sheet = await screen.findByRole('dialog', { name: 'Make a picture' }, { timeout: 3000 });
    expect(await within(sheet).findByText('This could not be loaded')).toBeInTheDocument();
    expect(within(sheet).getByText('The Guard did not answer.')).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});

describe('Picture sheet', () => {
  it('a flagged Finish is shown against its source and can be kept as a Concept, after which it cannot be sent', async () => {
    const { user } = await mount('/projects/veranza/pictures?picture=pic-vz-08');
    const sheet = await screen.findByRole('dialog', { name: 'Dawn mist of camera C04' });
    expect(await within(sheet).findByRole('slider', { name: / divider$/ })).toBeInTheDocument();
    expect(within(sheet).getByText(/Left of the divider: the source render, C04_Day_v14.exr/)).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Send to client' })).toBeEnabled();

    await user.click(within(sheet).getByRole('button', { name: 'Keep as a Concept instead' }));
    const confirm = await screen.findByRole('dialog', { name: 'Keep as a Concept instead?' });
    expect(within(confirm).getByText('It will be watermarked and can never go to a client. It cannot be turned back into a Finish.')).toBeInTheDocument();
    await user.click(within(confirm).getByRole('button', { name: 'Keep as a Concept' }));

    await waitFor(() => expect(within(sheet).getByRole('button', { name: 'Send to client' })).toBeDisabled());
    expect(within(sheet).getByText(CONCEPT_REASON)).toBeInTheDocument();
    expect(within(sheet).getByText('Watermarked')).toBeInTheDocument();
    expect(within(sheet).queryByRole('button', { name: 'Keep as a Concept instead' })).toBeNull();
    expect(screen.getByText('Kept as a Concept. It is watermarked and stays in the studio.')).toBeInTheDocument();
  });

  it('an unflagged Finish does not offer to become a Concept', async () => {
    await mount('/projects/veranza/pictures?picture=pic-vz-06');
    const sheet = await screen.findByRole('dialog', { name: 'Dusk relight of camera C01' });
    expect(within(sheet).queryByRole('button', { name: 'Keep as a Concept instead' })).toBeNull();
  });

  it('an unknown picture in the address toasts and removes the parameter', async () => {
    await mount('/projects/veranza/pictures?picture=pic-none');
    expect(await screen.findByText('That picture is not in this Project.')).toBeInTheDocument();
    await waitFor(() => expect(window.location.hash).not.toContain('picture='));
  });
});
