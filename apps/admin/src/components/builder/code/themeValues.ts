import { themeToCss } from '@pagepress/types';

export type ThemeValues = Parameters<typeof themeToCss>[0];
export { themeToCss };
