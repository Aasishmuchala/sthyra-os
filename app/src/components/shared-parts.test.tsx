import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { GuardError } from '../guard/types';
import type { GuardQuery } from '../guard/react';
import { QueryBoundary, Steps } from './index';

function query<T>(part: Partial<GuardQuery<T>>): GuardQuery<T> {
  return { data: undefined, state: 'loading', error: null, reload: () => undefined, ...part };
}

describe('QueryBoundary', () => {
  it('shows the skeleton and marks itself busy while loading', () => {
    const { container } = render(
      <QueryBoundary query={query<string>({})} skeleton={<p>placeholder lines</p>} label="Loading the list">
        {(text) => <p>{text}</p>}
      </QueryBoundary>,
    );
    expect(screen.getByText('placeholder lines')).toBeInTheDocument();
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it('shows the Guard message and Try again, which calls reload', async () => {
    const reload = vi.fn();
    const user = userEvent.setup();
    render(
      <QueryBoundary query={query<string>({ state: 'error', error: new GuardError('invalid-state', 'The sample failed.'), reload })}>
        {(text) => <p>{text}</p>}
      </QueryBoundary>,
    );
    expect(screen.getByText('This could not be loaded')).toBeInTheDocument();
    expect(screen.getByText('The sample failed.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('gives the data to its children when ready', () => {
    render(<QueryBoundary query={query<string>({ state: 'ready', data: 'hello' })}>{(text) => <p>{text} there</p>}</QueryBoundary>);
    expect(screen.getByText('hello there')).toBeInTheDocument();
  });
});

describe('Steps', () => {
  it('marks the current step and the earlier ones done', () => {
    render(
      <Steps
        label="Set-up"
        steps={[
          { id: 'a', label: 'One' },
          { id: 'b', label: 'Two' },
          { id: 'c', label: 'Three' },
        ]}
        current="b"
      />,
    );
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[1]).toHaveAttribute('aria-current', 'step');
    expect(items[0]).not.toHaveAttribute('aria-current');
    expect(items[0]).toHaveAttribute('data-done', 'true');
    expect(items[2]).not.toHaveAttribute('data-done');
    expect(screen.getByRole('list', { name: 'Set-up' })).toBeInTheDocument();
  });
});
