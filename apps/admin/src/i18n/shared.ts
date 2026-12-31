// The English texts that the shared packages define and the admin shows: blocks, permissions and
// labels. The check of the translations asks for them too

import { allBlocks } from '@pagepress/blocks';
import { BREAKPOINT_LABELS, EMAIL_TEMPLATE_LABELS, PERMISSION_GROUPS, STARTER_VARIABLE_LABELS, SYSTEM_ROLES } from '@pagepress/types';

export function sharedTexts(): string[] {
  const texts = [
    'Super Admin',
    ...SYSTEM_ROLES.map((role) => role.name),
    ...Object.values(BREAKPOINT_LABELS),
    ...Object.values(EMAIL_TEMPLATE_LABELS),
    ...Object.values(STARTER_VARIABLE_LABELS),
    ...PERMISSION_GROUPS.flatMap((group) => [group.label, ...group.permissions.map((one) => one.label)]),
    ...allBlocks().flatMap((block) => [
      block.label,
      block.palette.description,
      ...Object.values(block.controls).flatMap((control) => [
        control.label,
        control.group,
        ...(control.type === 'select' && Array.isArray(control.options) ? control.options.map((option) => option.label) : []),
      ]),
    ]),
  ];
  return [...new Set(texts.filter((text): text is string => typeof text === 'string' && /\p{L}{2,}/u.test(text)))];
}
