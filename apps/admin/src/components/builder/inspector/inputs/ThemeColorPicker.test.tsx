import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeColorPicker } from './ThemeColorPicker';

afterEach(cleanup);

describe('ThemeColorPicker', () => {
  it('stores a reference to a theme colour, not its value', () => {
    const onChange = vi.fn();
    render(<ThemeColorPicker color="#000000" onChange={onChange} />);

    fireEvent.click(screen.getByLabelText('Theme color Primary'));
    expect(onChange).toHaveBeenCalledWith('var(--pp-color-primary)');
  });

  it('marks a linked colour', () => {
    render(<ThemeColorPicker color="var(--pp-color-accent)" onChange={() => {}} />);
    expect(screen.getByText('Linked to Accent')).toBeTruthy();
    expect(screen.getByLabelText('Theme color Accent').getAttribute('aria-pressed')).toBe('true');
  });
});
