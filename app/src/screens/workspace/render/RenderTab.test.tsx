import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../../App';
import { createSampleGuard, type SampleGuard } from '../../../guard/sample';

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

async function open(address = '/projects/veranza/render', guard: SampleGuard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 })) {
  window.location.hash = `#${address}`;
  const view = render(<App guard={guard} />);
  await waitFor(() => expect(view.container.querySelector('[data-screen="render"][data-state="ready"]')).not.toBeNull(), { timeout: 3000 });
  await settle();
  return { guard, ...view };
}

describe('Render tab', () => {
  it('shows the notice, at least nine jobs and six Pool cards', async () => {
    await open();
    expect(screen.getByText(/Render manager: not connected\./)).toBeInTheDocument();
    const jobs = screen.getByRole('table', { name: 'Render jobs' });
    expect(within(jobs).getAllByRole('row').length - 1).toBeGreaterThanOrEqual(9);
    const cards = screen.getAllByTestId('pool-card');
    expect(cards).toHaveLength(6);
    expect(cards.filter((card) => within(card).queryByText('Taken back by its artist'))).toHaveLength(1);
  });

  it('the failed row opens its job sheet, and Retry there queues it', async () => {
    await open();
    const user = userEvent.setup();
    const jobs = screen.getByRole('table', { name: 'Render jobs' });
    const failed = within(jobs).getByText('Failed').closest('tr') as HTMLElement;
    await user.click(failed);
    const sheet = await screen.findByRole('dialog', { name: 'Camera C07' });
    expect(window.location.hash).toContain('job=job-0439');
    expect(await within(sheet).findByText(/Out of memory on WS-04/)).toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(within(jobs).queryByText('Failed')).toBeNull());
    expect(within(jobs).getAllByText('Queued').length).toBe(4);
  });

  it('loading: the screen shows its skeleton while the Guard is slow', async () => {
    window.location.hash = '#/projects/veranza/render';
    const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    guard.render = { ...guard.render, jobs: () => new Promise(() => {}) };
    const view = render(<App guard={guard} />);
    await waitFor(() => expect(view.container.querySelector('[data-screen="render"][data-state="loading"]')).not.toBeNull());
    expect(view.container.querySelector('[data-screen="render"]')).toHaveAttribute('aria-busy', 'true');
  });

  it('error: with the render area not answering, the screen shows the Guard\'s message', async () => {
    window.location.hash = '#/projects/veranza/render';
    const view = render(<App guard={createSampleGuard({ latencyMs: 0, applyStepMs: 0, failAreas: ['render'] })} />);
    await waitFor(() => expect(view.container.querySelector('[data-screen="render"][data-state="error"]')).not.toBeNull());
    expect(screen.getByText('The Guard did not answer.')).toBeInTheDocument();
  });

  it('empty: cedar has no render jobs and no outputs, and says how they appear', async () => {
    await open('/projects/cedar/render');
    expect(screen.getByText('No render jobs for this Project.')).toBeInTheDocument();
    expect(screen.getByText(/Jobs appear here once cameras are sent with Render cameras/)).toBeInTheDocument();
    expect(await screen.findByText('No renders yet')).toBeInTheDocument();
    // Advice and Vantage need an Attached Scene.
    const advice = screen.getByTestId('settings-advice');
    expect(within(advice).getByRole('button', { name: 'Ask the Rendering Role for settings advice' })).toHaveAccessibleDescription(
      'This Project has no Attached Scene.',
    );
  });
});

describe('Render tab, outputs', () => {
  it('lists every camera with its versions as a strip, and a camera opens its sheet', async () => {
    await open();
    const user = userEvent.setup();
    const list = await screen.findByRole('list', { name: 'Outputs by camera' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(10);
    await user.click(within(list).getByRole('button', { name: 'Camera C01' }));
    expect(await screen.findByRole('dialog', { name: 'Camera C01' })).toBeInTheDocument();
    expect(window.location.hash).toContain('outputs=C01');
  });

  it('two outputs side by side: the newest two at first, any two by choice', async () => {
    await open('/projects/veranza/render?outputs=C01');
    const user = userEvent.setup();
    const sheet = await screen.findByRole('dialog', { name: 'Camera C01' });
    const versions = within(sheet).getByRole('group', { name: 'Versions' });
    const buttons = within(versions).getAllByRole('button');
    expect(buttons.length).toBeGreaterThanOrEqual(3);
    expect(buttons.filter((b) => b.getAttribute('aria-pressed') === 'true')).toHaveLength(2);
    expect(within(sheet).getByRole('slider', { name: / divider$/ })).toBeInTheDocument();
    const n = buttons.length;
    expect(within(sheet).getByTestId('compare-caption')).toHaveTextContent(`v${n - 1} on the left, v${n} on the right`);
    expect(within(sheet).getByText('job-0436')).toBeInTheDocument();
    // Choosing the oldest replaces the first chosen.
    await user.click(buttons[n - 1]);
    expect(within(sheet).getByTestId('compare-caption')).toHaveTextContent(`v1 on the left, v${n - 1} on the right`);
  });

  it('a camera with no outputs toasts once and removes the parameter', async () => {
    await open('/projects/veranza/render?outputs=C99');
    expect(await screen.findByText('Camera C99 has no outputs in this Project.')).toBeInTheDocument();
    await waitFor(() => expect(window.location.hash).not.toContain('outputs='));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('outputs loading and error have their own states', async () => {
    const slow = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    slow.render = { ...slow.render, outputs: () => new Promise(() => {}) };
    const first = await open('/projects/veranza/render', slow);
    expect(screen.getByText('Loading the outputs').closest('[aria-busy="true"]')).not.toBeNull();
    first.unmount();

    const failing = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    failing.render = { ...failing.render, outputs: () => Promise.reject(new Error('The Guard did not answer.')) };
    await open('/projects/veranza/render', failing);
    expect(await screen.findByText('This could not be loaded')).toBeInTheDocument();
  });
});

describe('Render tab, settings advice and Vantage', () => {
  it('advice leads to a waiting Change, linked to its approval in Chat', async () => {
    const { guard } = await open();
    const user = userEvent.setup();
    const advice = screen.getByTestId('settings-advice');
    expect(within(advice).getByText('Advice arrives as a Change you approve.')).toBeInTheDocument();
    await user.click(within(advice).getByRole('button', { name: 'Ask the Rendering Role for settings advice' }));
    const link = await within(advice).findByRole('link', { name: 'Open the approval in Chat' });
    const changeId = /change=(chg-\d+)/.exec(link.getAttribute('href') ?? '')?.[1];
    expect(changeId).toBeTruthy();
    expect(link).toHaveAttribute('href', `#/projects/veranza/chat?change=${changeId}`);
    const change = await guard.changes.get(changeId!);
    expect(change.state).toBe('awaiting-approval');
    expect(change.kind).toBe('render-settings');
    expect(change.role).toBe('rendering');
  });

  it('while 3ds Max is busy the advice and Vantage buttons say why', async () => {
    await open('/projects/alder/render');
    const advice = screen.getByTestId('settings-advice');
    await waitFor(() =>
      expect(within(advice).getByRole('button', { name: 'Ask the Rendering Role for settings advice' })).toHaveAccessibleDescription(
        '3ds Max is busy. Sthyra OS never interrupts it.',
      ),
    );
    const vantage = screen.getByTestId('vantage');
    expect(within(vantage).getByRole('button', { name: 'Open Vantage for live review' })).toHaveAccessibleDescription(
      '3ds Max is busy. Sthyra OS never interrupts it.',
    );
  });

  it('Vantage opens: the live link is started and the note is sentence v1', async () => {
    await open();
    const user = userEvent.setup();
    const vantage = screen.getByTestId('vantage');
    expect(within(vantage).getByText('Yes, version 3.5')).toBeInTheDocument();
    expect(within(vantage).getByText('Not started')).toBeInTheDocument();
    await user.click(within(vantage).getByRole('button', { name: 'Open Vantage for live review' }));
    await waitFor(() => expect(within(vantage).getByText('Started')).toBeInTheDocument());
    expect(within(vantage).getByTestId('vantage-note')).toHaveTextContent(
      'Live review only. Whether the live link can be started by script is unproven; the fallback is one click in 3ds Max.',
    );
    expect(within(vantage).getByRole('button', { name: 'Open Vantage for live review' })).toHaveAccessibleDescription('The live link is started.');
  });

  it('Vantage loading and error have their own states', async () => {
    const slow = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    slow.render = { ...slow.render, vantage: () => new Promise(() => {}) };
    const first = await open('/projects/veranza/render', slow);
    expect(screen.getByText('Loading Vantage').closest('[aria-busy="true"]')).not.toBeNull();
    first.unmount();

    const failing = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    failing.render = { ...failing.render, vantage: () => Promise.reject(new Error('The Guard did not answer.')) };
    await open('/projects/veranza/render', failing);
    const vantage = screen.getByTestId('vantage');
    expect(await within(vantage).findByText('This could not be loaded')).toBeInTheDocument();
    expect(within(vantage).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
