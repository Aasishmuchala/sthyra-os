import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { createSampleGuard } from '../../../guard/sample';
import { GuardProvider } from '../../../guard/react';
import { ToastProvider } from '../../../components';
import { WorkspaceLayout } from '../../../shell/WorkspaceLayout';
import { PicturesTab } from './PicturesTab';

// Mounts only this tab inside the real WorkspaceLayout, so the test does not depend on other screens.
async function mountPictures(projectId = 'veranza') {
  const user = userEvent.setup();
  const view = render(
    <GuardProvider guard={createSampleGuard({ latencyMs: 0, applyStepMs: 0 })}>
      <ToastProvider>
        <MemoryRouter initialEntries={[`/projects/${projectId}/pictures`]}>
          <Routes>
            <Route path="projects/:projectId" element={<WorkspaceLayout />}>
              <Route path="pictures" element={<PicturesTab />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </GuardProvider>,
  );
  await waitFor(() => expect(view.container.querySelector('[data-screen="pictures"][data-state="ready"]')).not.toBeNull());
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  return { user, ...view };
}

const CONCEPT_REASON = 'A Concept can never be delivered to a client.';

describe('Pictures tab', () => {
  it('has three sections in order: Scene Edit, Finish, Concept', async () => {
    await mountPictures();
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(['Scene Edit', 'Finish', 'Concept']);
    expect(screen.getByText('A real change in the 3ds Max scene, rendered.')).toBeInTheDocument();
    expect(screen.getByText('AI applied on top of a real render. The architecture is kept.')).toBeInTheDocument();
    expect(screen.getByText('An AI-invented picture. Watermarked, and never delivered to a client.')).toBeInTheDocument();
  });

  it('every Concept card has a disabled Send to client and the reason', async () => {
    const { container } = await mountPictures();
    const concept = screen.getByRole('region', { name: 'Concept' });
    const cards = concept.querySelectorAll('.picture-card');
    expect(cards).toHaveLength(3);
    for (const card of Array.from(cards) as HTMLElement[]) {
      expect(within(card).getByRole('button', { name: 'Send to client' })).toBeDisabled();
      expect(within(card).getByText(CONCEPT_REASON)).toBeInTheDocument();
      expect(within(card).getByText('Watermarked')).toBeInTheDocument();
      expect(card.querySelector('.picture__watermark')).toHaveTextContent('Concept');
    }
    // No other section carries the reason.
    expect(container.querySelectorAll('.btn-wrap__reason')).toHaveLength(3);
  });

  it('Send to client on a Finish replaces the button with Sent and shows the toast', async () => {
    const { user } = await mountPictures();
    const finish = screen.getByRole('region', { name: 'Finish' });
    const card = finish.querySelector<HTMLElement>('[data-picture="pic-vz-06"]')!;
    await user.click(within(card).getByRole('button', { name: 'Send to client' }));
    await waitFor(() => expect(within(card).queryByRole('button', { name: 'Send to client' })).toBeNull());
    expect(within(card).getByText(/^Sent/)).toBeInTheDocument();
    expect(screen.getByText('Marked as sent. This is sample data: nothing left the studio.')).toBeInTheDocument();
  });

  it('a Finish with a preservation flag shows it as a warning', async () => {
    await mountPictures();
    const finish = screen.getByRole('region', { name: 'Finish' });
    expect(within(finish).getByText(/The mist softened the top six floors of tower B/)).toBeInTheDocument();
  });

  it('selecting a picture opens its sheet with the full note', async () => {
    const { user } = await mountPictures();
    await user.click(screen.getByRole('button', { name: 'Entrance canopy as a sketch' }));
    const sheet = await screen.findByRole('dialog', { name: 'Entrance canopy as a sketch' });
    expect(within(sheet).getByText('Instruction')).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Send to client' })).toBeDisabled();
    expect(within(sheet).getByText(CONCEPT_REASON)).toBeInTheDocument();
  });

  it('on birchfield the NDA notice stands in for Finish and Concept', async () => {
    const { container } = await mountPictures('birchfield');
    expect(
      screen.getAllByText(
        'Finish and Concept pictures are off on an NDA Project. They need an outside Connector, and no picture leaves the studio.',
      ),
    ).toHaveLength(2);
    expect(within(screen.getByRole('region', { name: 'Concept' })).queryAllByRole('listitem')).toHaveLength(0);
    expect(container.querySelectorAll('.picture-card--concept')).toHaveLength(0);
    expect(within(screen.getByRole('region', { name: 'Scene Edit' })).getAllByRole('listitem')).toHaveLength(3);
  });
});
