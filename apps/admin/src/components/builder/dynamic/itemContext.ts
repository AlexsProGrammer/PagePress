// The entry whose values the blocks inside a loop show on the canvas

import { createContext } from 'react';
import type { ContentItem } from '@pagepress/plugin-sdk';

export const ItemContext = createContext<ContentItem | null>(null);
