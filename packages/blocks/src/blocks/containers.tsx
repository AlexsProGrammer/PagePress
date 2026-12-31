// Shared by the blocks that hold other blocks

import type { ViewProps } from '../define.js';
import { safeTag } from '../safety.js';
import { BackgroundLayers } from '../background.js';

/** Container and Div: an element of the chosen tag */
export function BoxView({ props, attrs, children, overlay }: ViewProps) {
  const Tag = safeTag(props.htmlTag) as 'div';
  return <Tag {...attrs}>{overlay}<BackgroundLayers props={props} />{children}</Tag>;
}

/** Row and Column */
export function DivView({ attrs, children, overlay }: ViewProps) {
  return <div {...attrs}>{overlay}{children}</div>;
}
