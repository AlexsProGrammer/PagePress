// PagePress v0.0.24 - 2026-12-30
// Placeholder for a block this builder does not have. Its data stays in the page.

import type { ReactNode } from 'react';
import { useNode, type UserComponent } from '@craftjs/core';
import type { MissingBlockData } from '../utils/missingBlocks';
import { t } from '@/i18n';

export const MissingBlock: UserComponent<{ children?: ReactNode }> = ({ children }) => {
  const {
    connectors: { connect, drag },
    name,
  } = useNode((node) => {
    const missing = node.data.custom?.missingBlock as MissingBlockData | undefined;
    const type = missing?.type;
    return {
      name: typeof type === 'object' && 'resolvedName' in type ? type.resolvedName : 'unknown',
    };
  });

  return (
    <div
      ref={(ref) => {
        if (ref) connect(drag(ref));
      }}
      className="my-1 rounded border border-dashed border-amber-500 bg-amber-50 p-3 text-sm text-amber-900"
    >
      <p>{t('Block \'{{name}}\' is not available', { name })}</p>
      {children}
    </div>
  );
};

MissingBlock.craft = {
  displayName: 'Unavailable block',
  rules: {
    canDrag: () => true,
    canMoveIn: () => false,
  },
};
