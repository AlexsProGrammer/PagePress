// The line between a panel and the canvas, to drag or move with the arrow keys

import { PANEL_WIDTH, useBuilderLayoutStore } from '@/stores/builderLayout';
import { t } from '@/i18n';

export function ResizeHandle({ side }: { side: 'left' | 'right' }) {
  const width = useBuilderLayoutStore((s) => (side === 'left' ? s.leftWidth : s.rightWidth));
  const setWidth = useBuilderLayoutStore((s) => s.setWidth);
  // The right panel grows when the line moves to the left
  const direction = side === 'left' ? 1 : -1;

  const onPointerDown = (start: React.PointerEvent) => {
    start.preventDefault();
    const move = (e: PointerEvent) => setWidth(side, width + (e.clientX - start.clientX) * direction);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t('Width of the {{side}} panel', { side: side })}
      aria-valuenow={width}
      aria-valuemin={PANEL_WIDTH[side].min}
      aria-valuemax={PANEL_WIDTH[side].max}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        e.stopPropagation();
        setWidth(side, width + (e.key === 'ArrowRight' ? 16 : -16) * direction);
      }}
      className="w-1 shrink-0 cursor-col-resize bg-transparent hover:bg-primary/40 focus-visible:bg-primary"
    />
  );
}
