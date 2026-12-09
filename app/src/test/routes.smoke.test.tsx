// Mounts every route in SMOKE_ROUTES on a zero-latency sample Guard and fails on any console error or warning.

import { act, render, screen, waitFor } from '@testing-library/react';
import { App } from '../App';
import { SMOKE_ROUTES } from '../routes';
import { createSampleGuard } from '../guard/sample';

describe('smoke', () => {
  for (const { path, screen: screenId } of SMOKE_ROUTES) {
    it(`renders ${path}`, async () => {
      const error = vi.spyOn(console, 'error');
      const warn = vi.spyOn(console, 'warn');
      try {
        window.location.hash = `#${path}`;
        const { container } = render(<App guard={createSampleGuard({ latencyMs: 0, applyStepMs: 0 })} />);
        await waitFor(
          () => {
            expect(container.querySelector(`[data-screen="${screenId}"][data-state="ready"]`)).not.toBeNull();
          },
          { timeout: 3000 },
        );
        // Let the remaining loads settle inside act, so late updates are not reported as errors.
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 30));
        });
        expect(screen.getByTestId('sample-marker')).toHaveTextContent('Sample data · not connected to 3ds Max');
        expect(error).not.toHaveBeenCalled();
        expect(warn).not.toHaveBeenCalled();
      } finally {
        error.mockRestore();
        warn.mockRestore();
      }
    });
  }
});
