import { z } from 'zod';
import { defineBlock } from '../define.js';
import { DivView } from './containers.js';

/** Inside a query loop: what is shown when it finds nothing */
export const NoResults = defineBlock({
  name: 'NoResults',
  version: 1,
  label: 'No Results',
  icon: 'SearchX',
  category: 'advanced',
  palette: { id: 'no-results', description: 'In a loop: shown when nothing is found' },
  defaults: { className: '', advancedStyling: {}, pseudoStateStyling: {}, metadata: undefined },
  schema: z.object({}),
  controls: {},
  accepts: true,
  css: () => ({ root: { 'min-height': '30px' } }),
  View: DivView,
});
