// PagePress v0.0.10 - 2025-12-04
// Breakpoint switcher component for TopBar

import { Monitor, Tablet, Smartphone, RotateCcw, Frame, RectangleVertical } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { useBreakpointStore } from './breakpointStore';
import { useThemeBreakpoints } from '../global/useTheme';
import type { BreakpointId } from './types';
import { t } from '@/i18n';

/**
 * Icon mapping for breakpoints
 */
const BREAKPOINT_ICONS: Record<BreakpointId, React.ElementType> = {
  desktop: Monitor,
  tablet: Tablet,
  mobile: Smartphone,
  mobilePortrait: RectangleVertical,
};

// ...

export function BreakpointSelector() {
  const {
    currentBreakpoint,
    setBreakpoint,
    previewOrientation,
    toggleOrientation,
    showDeviceFrame,
    toggleDeviceFrame,
  } = useBreakpointStore();

  const breakpoints = useThemeBreakpoints();

  return (
    <div className="flex items-center gap-1">
      {/* Breakpoint buttons */}
      <div className="flex items-center gap-0.5 bg-muted rounded-lg p-1">
        {breakpoints.map((bp) => {
          const Icon = BREAKPOINT_ICONS[bp.id];
          const isActive = currentBreakpoint === bp.id;

          return (
            <Tooltip key={bp.id}>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className={cn(
                    'h-7 w-7 p-0 hover:bg-muted-foreground/20',
                    isActive && 'bg-background shadow-sm hover:bg-background'
                  )}
                  aria-label={t(bp.label)}
                  aria-pressed={isActive}
                  onClick={() => setBreakpoint(bp.id)}
                >
                  <Icon className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                <p className="font-medium">{t(bp.label)}</p>
                <p className="text-xs text-muted-foreground">
                  {bp.maxWidth ? `≤${bp.maxWidth}px` : `≥${bp.minWidth}px`}
                </p>
              </TooltipContent>
            </Tooltip>
          );
        })}
      </div>

      {/* Orientation toggle (only for mobile/tablet) */}
      {(currentBreakpoint === 'mobile' ||
        currentBreakpoint === 'mobilePortrait' ||
        currentBreakpoint === 'tablet') && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 w-7 p-0"
                onClick={toggleOrientation}
              >
                <RotateCcw
                  className={cn(
                    'h-4 w-4 transition-transform',
                    previewOrientation === 'landscape' && 'rotate-90'
                  )}
                />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {previewOrientation === 'portrait' ? t('Landscape') : t('Portrait')}
            </TooltipContent>
          </Tooltip>
        )}

      {/* Device frame toggle */}
      {currentBreakpoint !== 'desktop' && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant={showDeviceFrame ? 'secondary' : 'ghost'}
              size="sm"
              className="h-7 w-7 p-0"
              onClick={toggleDeviceFrame}
            >
              <Frame className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {showDeviceFrame ? t('Hide Device Frame') : t('Show Device Frame')}
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}
