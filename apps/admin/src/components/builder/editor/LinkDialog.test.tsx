import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LinkDialog } from './LinkDialog';

afterEach(cleanup);

const urlInput = () => screen.getByRole<HTMLInputElement>('textbox');

describe('LinkDialog', () => {
  it('shows the given URL and follows when it changes', () => {
    const props = { onSubmit: vi.fn(), onCancel: vi.fn() };
    const { rerender } = render(<LinkDialog {...props} initialUrl="https://one.test" />);
    expect(urlInput().value).toBe('https://one.test');

    rerender(<LinkDialog {...props} initialUrl="https://two.test" />);
    expect(urlInput().value).toBe('https://two.test');
  });

  it('keeps what the user typed when it renders again with the same URL', () => {
    const props = { onSubmit: vi.fn(), onCancel: vi.fn(), initialUrl: 'https://one.test' };
    const { rerender } = render(<LinkDialog {...props} />);

    fireEvent.change(urlInput(), { target: { value: 'https://typed.test' } });
    rerender(<LinkDialog {...props} />);

    expect(urlInput().value).toBe('https://typed.test');
  });
});
