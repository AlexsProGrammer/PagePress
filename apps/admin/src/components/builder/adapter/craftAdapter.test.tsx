// A block that fails must not take the canvas down

import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { Editor, Element, Frame } from '@craftjs/core';
import { z } from 'zod';
import { defineBlock } from '@pagepress/blocks';
import { componentResolver } from '../resolver';
import { craftAdapter } from './craftAdapter';

const Broken = craftAdapter(defineBlock({
  name: 'test/broken', version: 1, label: 'Broken', icon: 'Box', category: 'basic',
  palette: { id: 'broken', description: '' }, defaults: {}, schema: z.object({}), controls: {}, accepts: false,
  css: () => ({ root: {} }),
  View: () => { throw new Error('boom'); },
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('shows a message in place of the failing block and keeps the others', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const view = render(
    <Editor resolver={{ ...componentResolver, 'test/broken': Broken }}>
      <Frame>
        <Element is={componentResolver.Container} canvas>
          <Broken />
          <componentResolver.Heading text="Still here" htmlContent="Still here" />
        </Element>
      </Frame>
    </Editor>,
  );

  await waitFor(() => expect(view.getByText('The block "Broken" could not be shown.')).toBeDefined());
  expect(view.getByText('Still here')).toBeDefined();
});
