// Shared by the blocks that hold other blocks

import type { ViewProps } from '../define.js';
import { safeTag } from '../safety.js';

/** Container and Div: an element of the chosen tag */
export function BoxView({ props, attrs, children, overlay }: ViewProps) {
  const Tag = safeTag(props.htmlTag) as 'div';
  return <Tag {...attrs}>{overlay}{children}</Tag>;
}

/** Row and Column */
export function DivView({ attrs, children, overlay }: ViewProps) {
  return <div {...attrs}>{overlay}{children}</div>;
}
