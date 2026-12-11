import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../../App';
import { createSampleGuard, type SampleGuard } from '../../../guard/sample';
import { GuardError } from '../../../guard/types';

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

async function open(address: string, guard: SampleGuard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 })) {
  window.location.hash = `#${address}`;
  const view = render(<App guard={guard} />);
  await waitFor(() => expect(view.container.querySelector('[data-screen="render"]')).not.toBeNull(), { timeout: 3000 });
  await settle();
  return { guard, ...view };
}

/** Runs the pre-render check on veranza through the Guard and ignores its one problem, so the check passes. */
async function passPreRender(guard: SampleGuard) {
  const check = await guard.scene.runCheck('veranza', 'pre-render');
  const problem = check.findings.find((f) => f.severity === 'problem');
  await guard.scene.ignore(problem!.id, 'The v13 folder is fine tonight.');
}

async function tickAndCheck(user: ReturnType<typeof userEvent.setup>, sheet: HTMLElement, cameras: string[]) {
  for (const camera of cameras) await user.click(await within(sheet).findByRole('checkbox', { name: `Camera ${camera}` }));
  await user.click(within(sheet).getByRole('button', { name: 'Check' }));
}

describe('Render cameras (?submit=1)', () => {
  it('the button opens the sheet at the first step', async () => {
    await open('/projects/veranza/render');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Render cameras' }));
    const sheet = await screen.findByRole('dialog', { name: 'Render cameras' });
    expect(window.location.hash).toContain('submit=1');
    expect(within(sheet).getByRole('list', { name: 'Render cameras' }).querySelector('[aria-current="step"]')).toHaveTextContent('Cameras');
    expect(await within(sheet).findAllByRole('checkbox')).toHaveLength(10);
    expect(within(sheet).getAllByText(/from Veranza_Tower_A_v14\.max/).length).toBeGreaterThan(0);
  });

  it('no cameras ticked: Check is disabled with the reason', async () => {
    await open('/projects/veranza/render?submit=1');
    const sheet = await screen.findByRole('dialog', { name: 'Render cameras' });
    await within(sheet).findAllByRole('checkbox');
    const check = screen.getByRole('button', { name: 'Check' });
    expect(check).toBeDisabled();
    expect(check).toHaveAccessibleDescription('Tick at least one camera.');
  });

  it('before the pre-render check: Send is disabled with the reason, and the notice links to the check', async () => {
    const { guard } = await open('/projects/veranza/render?submit=1');
    const user = userEvent.setup();
    const sheet = await screen.findByRole('dialog', { name: 'Render cameras' });
    await tickAndCheck(user, sheet, ['C01', 'C02', 'C03']);
    const notice = await within(sheet).findByTestId('pre-render-not-passed');
    expect(notice).toHaveTextContent('The pre-render check has not passed');
    expect(within(notice).getByRole('link', { name: 'Open the pre-render check' })).toHaveAttribute(
      'href',
      '#/projects/veranza/scene?check=pre-render',
    );
    const send = screen.getByRole('button', { name: 'Send 3 cameras to render' });
    expect(send).toBeDisabled();
    expect(send).toHaveAccessibleDescription('The pre-render check has not passed.');
    expect((await guard.render.jobs('veranza')).length).toBe(9);
  });

  it('a workstation that does not qualify is listed with its reason', async () => {
    await open('/projects/veranza/render?submit=1');
    const user = userEvent.setup();
    const sheet = await screen.findByRole('dialog', { name: 'Render cameras' });
    await tickAndCheck(user, sheet, ['C01', 'C02', 'C03']);
    const machines = await within(sheet).findByRole('list', { name: 'Workstations' });
    const ws02 = within(machines).getByText('WS-02').closest('li') as HTMLElement;
    expect(ws02).toHaveAttribute('data-qualifies', 'no');
    expect(ws02).toHaveTextContent('Rendering camera C03: 68 GB free, this render needs 110 GB.');
    const ws05 = within(machines).getByText('WS-05').closest('li') as HTMLElement;
    expect(ws05).toHaveTextContent('Offline. Switched off for a driver update.');
    const ws06 = within(machines).getByText('WS-06').closest('li') as HTMLElement;
    expect(ws06).toHaveAttribute('data-qualifies', 'yes');
    expect(within(sheet).getByText('Renders from a frozen copy of the scene')).toBeInTheDocument();
    expect(within(sheet).getByText('Each job writes into a new folder of its own')).toBeInTheDocument();
    expect(within(sheet).getByText(/Render licence counting waits for Chaos's written answer\./)).toBeInTheDocument();
  });

  it('after the check passes, three cameras are sent and three jobs are queued', async () => {
    const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    await passPreRender(guard);
    await open('/projects/veranza/render?submit=1', guard);
    const user = userEvent.setup();
    const sheet = await screen.findByRole('dialog', { name: 'Render cameras' });
    await tickAndCheck(user, sheet, ['C01', 'C02', 'C03']);
    expect(await within(sheet).findByTestId('pre-render-passed')).toHaveTextContent('Passed');
    const send = screen.getByRole('button', { name: 'Send 3 cameras to render' });
    await waitFor(() => expect(send).toBeEnabled());
    await user.click(send);
    expect(await within(sheet).findByText('3 jobs in the queue')).toBeInTheDocument();
    expect(within(sheet).getByRole('list', { name: 'Render cameras' }).querySelector('[aria-current="step"]')).toHaveTextContent('Sent');
    const jobs = await guard.render.jobs('veranza');
    expect(jobs.filter((j) => j.state === 'queued')).toHaveLength(6);
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const table = screen.getByRole('table', { name: 'Render jobs' });
    await waitFor(() => expect(within(table).getAllByText('Queued')).toHaveLength(6));
  });

  it('a rejection from the Guard is shown in the sheet', async () => {
    const guard = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    await passPreRender(guard);
    // Another Seat takes the last workstation between the check and the send: the Guard refuses it.
    guard.render = {
      ...guard.render,
      submit: () => Promise.reject(new GuardError('no-machine-with-enough-memory', 'No workstation in the Pool has 96 GB free for this render.')),
    };
    await open('/projects/veranza/render?submit=1', guard);
    const user = userEvent.setup();
    const sheet = await screen.findByRole('dialog', { name: 'Render cameras' });
    await tickAndCheck(user, sheet, ['C01']);
    const send = await screen.findByRole('button', { name: 'Send 1 camera to render' });
    await waitFor(() => expect(send).toBeEnabled());
    await user.click(send);
    expect(await within(sheet).findByTestId('submit-error')).toHaveTextContent('No workstation in the Pool has 96 GB free for this render.');
    expect(within(sheet).getByRole('list', { name: 'Render cameras' }).querySelector('[aria-current="step"]')).toHaveTextContent('Check');
  });

  it('empty: cedar has no cameras to render', async () => {
    await open('/projects/cedar/render?submit=1');
    const sheet = await screen.findByRole('dialog', { name: 'Render cameras' });
    expect(await within(sheet).findByText('No cameras to render')).toBeInTheDocument();
    expect(within(sheet).getByRole('link', { name: 'Attach an open scene' })).toHaveAttribute('href', '#/projects/cedar/chat?max=attach');
  });

  it('loading and error inside the sheet', async () => {
    const slow = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    slow.render = { ...slow.render, cameras: () => new Promise(() => {}) };
    const first = await open('/projects/veranza/render?submit=1', slow);
    const sheet = await screen.findByRole('dialog', { name: 'Render cameras' });
    expect(within(sheet).getByText('Loading the cameras').closest('[aria-busy="true"]')).not.toBeNull();
    first.unmount();

    await open('/projects/veranza/render?submit=1', createSampleGuard({ latencyMs: 0, applyStepMs: 0, failAreas: ['render'] }));
    const failed = await screen.findByRole('dialog', { name: 'Render cameras' });
    expect(await within(failed).findByText('This could not be loaded')).toBeInTheDocument();
    expect(within(failed).getByText('The Guard did not answer.')).toBeInTheDocument();
  });
});

describe('The job sheet (?job=)', () => {
  it('a failed job: attempts with workstation, outcome and reason, V-Ray messages, folders, Retry', async () => {
    await open('/projects/veranza/render?job=job-0439');
    const sheet = await screen.findByRole('dialog', { name: 'Camera C07' });
    expect(await within(sheet).findByText('The render failed')).toBeInTheDocument();
    const attempts = within(sheet).getByRole('table', { name: 'Attempts' });
    const rows = within(attempts).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('WS-02');
    expect(rows[0]).toHaveTextContent('Taken back by Dev at 12%');
    expect(rows[1]).toHaveTextContent('WS-04');
    expect(rows[1]).toHaveTextContent('Out of memory at 37%');
    expect(within(sheet).getByTestId('vray-messages')).toHaveTextContent('error: Not enough memory to allocate 3.8 GB for the frame buffer');
    expect(within(sheet).getByText(/Renders\\job-0439\\$/)).toBeInTheDocument();
    expect(within(sheet).getByText(/_frozen_0439\.max$/)).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Retry' })).toBeEnabled();
    expect(within(sheet).queryByRole('button', { name: 'Cancel' })).toBeNull();
  });

  it('a queued job can be cancelled from its sheet, after confirming', async () => {
    const { guard } = await open('/projects/veranza/render?job=job-0443');
    const user = userEvent.setup();
    const sheet = await screen.findByRole('dialog', { name: 'Camera C04' });
    expect(await within(sheet).findByText('V-Ray has not started on this job yet.')).toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: 'Cancel' }));
    await user.click(await screen.findByRole('button', { name: 'Cancel the render' }));
    await waitFor(async () => expect((await guard.render.job('job-0443')).state).toBe('cancelled'));
  });

  it('an unknown job, or one of another Project, toasts once and removes the parameter', async () => {
    await open('/projects/veranza/render?job=job-9999');
    expect(await screen.findByText('That render job is not in this Project.')).toBeInTheDocument();
    await waitFor(() => expect(window.location.hash).not.toContain('job='));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a job of another Project is not opened here', async () => {
    await open('/projects/veranza/render?job=job-0212');
    expect(await screen.findByText('That render job is not in this Project.')).toBeInTheDocument();
    await waitFor(() => expect(window.location.hash).not.toContain('job='));
  });

  it('loading and error inside the job sheet', async () => {
    const slow = createSampleGuard({ latencyMs: 0, applyStepMs: 0 });
    slow.render = { ...slow.render, job: () => new Promise(() => {}) };
    const first = await open('/projects/veranza/render?job=job-0439', slow);
    const sheet = await screen.findByRole('dialog', { name: 'Render job' });
    expect(within(sheet).getByText('Loading the render job').closest('[aria-busy="true"]')).not.toBeNull();
    first.unmount();

    await open('/projects/veranza/render?job=job-0439', createSampleGuard({ latencyMs: 0, applyStepMs: 0, failAreas: ['render'] }));
    const failed = await screen.findByRole('dialog', { name: 'Render job' });
    expect(await within(failed).findByText('This could not be loaded')).toBeInTheDocument();
    expect(within(failed).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
