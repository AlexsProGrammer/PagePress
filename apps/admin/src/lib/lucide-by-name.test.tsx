// Icons by name: stored names keep working, and each icon loads when it is shown (plan 19)

import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { hasLucideIcon, LucideByName, lucideKey } from './lucide-by-name';
import { ICON_LIST } from '@/components/builder/inspector/inputs/IconPicker';

describe('lucideKey', () => {
  it.each([
    ['ArrowLeft', 'arrow-left'],
    ['Share2', 'share-2'],
    ['Volume2', 'volume-2'],
    ['CloudRain', 'cloud-rain'],
    ['Home', 'home'],
    ['XCircle', 'x-circle'],
    ['AlertCircle', 'alert-circle'],
  ])('turns %s into %s', (name, key) => {
    expect(lucideKey(name)).toBe(key);
  });
});

describe('icon names', () => {
  it('finds every icon the picker offers', () => {
    const missing = ICON_LIST.filter((name) => !hasLucideIcon(name));
    expect(missing).toEqual([]);
  });

  it('does not find a name that does not exist, or an empty one', () => {
    expect(hasLucideIcon('NotAnIcon')).toBe(false);
    expect(hasLucideIcon('')).toBe(false);
    expect(hasLucideIcon(undefined)).toBe(false);
  });
});

describe('LucideByName', () => {
  it('shows the icon once it has loaded', async () => {
    const { container } = render(<LucideByName name="Share2" className="h-4 w-4" />);
    expect(container.querySelector('svg')).toBeNull();
    await waitFor(() => expect(container.querySelector('svg')).not.toBeNull());
    expect(container.querySelector('svg')!.classList.contains('h-4')).toBe(true);
    expect(container.querySelector('svg')!.classList.contains('w-4')).toBe(true);
  });

  it('shows nothing for a name that does not exist', () => {
    const { container } = render(<LucideByName name="NotAnIcon" />);
    expect(container.innerHTML).toBe('');
    expect(screen.queryByRole('img')).toBeNull();
  });
});
