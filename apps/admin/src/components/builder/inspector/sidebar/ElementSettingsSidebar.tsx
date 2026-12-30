
// PagePress v0.0.34 - 2026-12-30
// Element Settings Sidebar - Bricks-style icon navigation with all tabs

import { useState, useCallback, useEffect, useMemo, type ReactNode } from 'react';
import { useEditor, useNode } from '@craftjs/core';
import {
  RotateCcw,
  LayoutGrid,
  Type,
  Paintbrush,
  Square,
  Sparkles,
  Move3d,
  Code,
  Braces,
  FileText,
  Settings,
  Eye,
} from 'lucide-react';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { toast } from 'sonner';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { useStyleClassStore } from '@/stores/styleClasses';
import {
  BREAKPOINT_LABELS,
  editStyle,
  ownPaths,
  overridesLarger,
  resetStyle,
  viewAt,
  type BreakpointName,
  type StyleBag,
} from '@pagepress/types';
import { useBreakpointStore } from '../../responsive/breakpointStore';

import {
  ALL_SETTINGS_TABS,
  type SettingsTabId,
  type ElementMetadata,
  type PseudoClass,
  type PropertySource,
  type StyleSourceResult,
} from './types';
import type { AdvancedStyling, BreakpointStyling } from '../styles/types';
import { InspectorHeader } from './InspectorHeader';

import { GeneralSettingsTab } from './GeneralSettingsTab';
import { CustomCSSTab } from './CustomCSSTab';
import AttributesTab from './AttributesTab';
import { LayoutSettingsTab } from '../styles/LayoutSettingsTab';
import { TypographySettingsTab } from '../styles/TypographySettingsTab';
import { BackgroundSettingsTab } from '../styles/BackgroundSettingsTab';
import { BorderInput, defaultBorderSettings } from '../inputs/BorderInput';
import { BoxShadowInput } from '../inputs/BoxShadowInput';
import { FilterInput, BackdropFilterInput, defaultFilterSettings, defaultBackdropFilterSettings } from '../inputs/FilterInput';
import { TransformInput, defaultTransformSettings } from '../inputs/TransformInput';
import { TransitionInput, defaultTransitionSettings } from '../inputs/TransitionInput';
import { ConditionsPanel } from '../../dynamic/ConditionsPanel';

/**
 * Icon mapping for tabs
 */
const TAB_ICONS: Record<SettingsTabId, React.ElementType> = {
  content: FileText,
  general: Settings,
  layout: LayoutGrid,
  typography: Type,
  background: Paintbrush,
  border: Square,
  effects: Sparkles,
  transform: Move3d,
  attributes: Code,
  css: Braces,
  conditions: Eye,
};

/**
 * Tab labels
 */
const TAB_LABELS: Record<SettingsTabId, string> = {
  content: 'Content',
  general: 'General',
  layout: 'Layout',
  typography: 'Typography',
  background: 'Background',
  border: 'Border',
  effects: 'Effects',
  transform: 'Transform',
  attributes: 'Attributes',
  css: 'CSS',
  conditions: 'Conditions',
};

interface ElementSettingsSidebarProps {
  /** Content-specific settings rendered by each component */
  contentSettings: ReactNode;
  /** Which style sections to show (all available by default) */
  sections?: {
    content?: boolean;
    general?: boolean;
    layout?: boolean;
    typography?: boolean;
    background?: boolean;
    border?: boolean;
    effects?: boolean;
    transform?: boolean;
    attributes?: boolean;
    css?: boolean;
    conditions?: boolean;
  };
  /** Additional class name */
  className?: string;
}

const NARROW_BREAKPOINTS = ['tablet', 'mobile', 'mobilePortrait'] as const;

/** A key of a stored object, or undefined */
function byKey(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined;
}

/** The style categories each tab edits. A tab's values on a narrower screen are reset together */
const TAB_CATEGORIES: Partial<Record<SettingsTabId, Array<keyof AdvancedStyling>>> = {
  layout: ['layout'],
  typography: ['typography'],
  background: ['background'],
  border: ['border', 'boxShadow'],
  effects: ['transition', 'filter', 'backdropFilter'],
  transform: ['transform'],
};

/**
 * Element Settings Sidebar - Bricks-style icon navigation with all style tabs
 */
export function ElementSettingsSidebar({
  contentSettings,
  sections = {
    content: true,
    general: true,
    layout: true,
    typography: true,
    background: true,
    border: true,
    effects: true,
    transform: true,
    attributes: true,
    css: true,
    conditions: true,
  },
  className,
}: ElementSettingsSidebarProps) {
  const [activeTab, setActiveTab] = useState<SettingsTabId>('content');
  const [pseudoState, setPseudoState] = useState<PseudoClass>('default');

  const activeBreakpoint = useBreakpointStore((state) => state.currentBreakpoint);
  const { actions: editorActions } = useEditor();

  // A class being edited takes the place of the element's own styling
  const editingClass = useStyleClassStore((state) => (state.editingId ? state.classes.find((c) => c.id === state.editingId) : undefined));
  const setClassStyling = useStyleClassStore((state) => state.setStyling);
  const setEditingClass = useStyleClassStore((state) => state.setEditing);
  const classUsage = useStyleClassStore((state) => (editingClass ? state.usage[editingClass.id] : undefined));

  const {
    actions: { setProp },
    displayName,
    componentType,
    customName,
    styling,
    pseudoStateStyling,
    breakpointStyling,
    nodeId,
  } = useNode((node) => ({
    nodeId: node.id,
    displayName: node.data.displayName || node.data.name || 'Element',
    componentType: node.data.name || 'Unknown',
    customName: (node.data.props.metadata as ElementMetadata | undefined)?.customName,
    styling: node.data.props.advancedStyling as AdvancedStyling | undefined,
    pseudoStateStyling: node.data.props.pseudoStateStyling as Partial<Record<PseudoClass, Partial<AdvancedStyling>>> | undefined,
    breakpointStyling: node.data.props.breakpointStyling as BreakpointStyling | undefined,
  }));

  // Leaving the element, the class being edited is no longer edited
  useEffect(() => () => setEditingClass(null), [nodeId, setEditingClass]);

  // Save the name
  const handleRename = useCallback((newName: string) => {
    setProp((props: Record<string, unknown>) => {
      const metadata = (props.metadata || { elementId: `pp-${nodeId}` }) as ElementMetadata;
      props.metadata = { ...metadata, customName: newName.trim() || undefined };
    });
    if (newName.trim()) {
      toast.success('Element renamed');
    }
  }, [setProp, nodeId]);

  /** The styling of the element, or of the class being edited */
  const target = useMemo<StyleBag>(() => (editingClass
    ? editingClass.styling
    : {
      advancedStyling: styling,
      pseudoStateStyling,
      breakpointStyling,
    }), [editingClass, styling, pseudoStateStyling, breakpointStyling]);
  const breakpoint = activeBreakpoint as BreakpointName;

  // Writes the whole styling of the target. The element gets it through its props, a class through the store
  const writeTarget = useCallback((next: StyleBag) => {
    if (editingClass) {
      setClassStyling(editingClass.id, next);
      return;
    }
    setProp((props: Record<string, unknown>) => {
      for (const key of ['advancedStyling', 'pseudoStateStyling', 'breakpointStyling'] as const) {
        if (next[key] === undefined) delete props[key];
        else props[key] = next[key];
      }
    });
  }, [editingClass, setClassStyling, setProp]);

  // What the screen shows: the base, the narrower screens above it, and the state on top
  const getEffectiveStyling = useCallback((): AdvancedStyling => {
    return viewAt(target, breakpoint, pseudoState) as AdvancedStyling;
  }, [target, breakpoint, pseudoState]);

  const activeStyling = getEffectiveStyling();

  // Update a specific style category. A narrower screen stores only what it changes
  const handleStyleChange = useCallback(
    <K extends keyof AdvancedStyling>(category: K, value: AdvancedStyling[K]) => {
      writeTarget(editStyle(target, { breakpoint, pseudoState, category, value }));
    },
    [target, breakpoint, pseudoState, writeTarget]
  );

  // Get available tabs based on sections
  const availableTabs = (Object.keys(sections) as SettingsTabId[]).filter(
    (tab) => sections[tab as keyof typeof sections]
  );

  // Determine which tabs to show based on component type
  const getVisibleTabs = useCallback(() => {
    // All tabs available for all components - user can style any element
    return availableTabs;
  }, [availableTabs]);

  const visibleTabs = getVisibleTabs();



  // Helper to check if a value exists at path
  const hasValue = (obj: unknown, path: string): boolean => {
    if (!obj) return false;
    const parts = path.split('.');
    let current: unknown = obj;
    for (const part of parts) {
      if (current === undefined || current === null) return false;
      current = (current as Record<string, unknown>)[part];
    }
    return current !== undefined && current !== null;
  };

  // Determine source of a style property
  const getStyleSource = useCallback((path: string): StyleSourceResult => {
    const parts = path.split('.');
    const bag = target;

    // 1. The value of this screen and state (user). A narrower screen has its own layer
    const current: unknown = breakpoint === 'desktop'
      ? (pseudoState === 'default' ? bag.advancedStyling : byKey(bag.pseudoStateStyling, pseudoState))
      : (pseudoState === 'default'
        ? byKey(bag.breakpointStyling, breakpoint)
        : byKey(byKey(byKey(bag.breakpointStyling, breakpoint), 'pseudoStates'), pseudoState));
    const source: PropertySource = hasValue(current, path) ? 'user' : 'default';

    // 2. Classes and the theme are shown by the editor's own indicators (Future)

    // 3. Whether it differs from the larger screen (yellow dot). Desktop has nothing above it,
    // so there it shows whether a narrower screen or another state sets the value
    let isResponsive = false;
    if (breakpoint !== 'desktop') {
      isResponsive = overridesLarger(bag, breakpoint, pseudoState, parts);
    } else {
      for (const name of NARROW_BREAKPOINTS) {
        if (hasValue(byKey(bag.breakpointStyling, name), path)) {
          isResponsive = true;
          break;
        }
      }
      if (!isResponsive) {
        for (const state of Object.keys(bag.pseudoStateStyling ?? {})) {
          if (pseudoState === state) continue;
          if (hasValue(byKey(bag.pseudoStateStyling, state), path)) {
            isResponsive = true;
            break;
          }
        }
      }
    }

    return { source, isResponsive };
  }, [target, breakpoint, pseudoState]);

  // Deselect element
  const handleDeselect = useCallback(() => {
    editorActions.selectNode();
  }, [editorActions]);

  // Values of this tab that the current narrower screen sets itself
  const tabCategories = TAB_CATEGORIES[activeTab] ?? [];
  const resettable = breakpoint === 'desktop'
    ? []
    : tabCategories.flatMap((category) => ownPaths(target, breakpoint, pseudoState, category));

  const resetTab = () => {
    let next = target;
    for (const path of resettable) next = resetStyle(next, breakpoint, pseudoState, path);
    writeTarget(next);
    toast.success(`Reset ${resettable.length} ${resettable.length === 1 ? 'value' : 'values'} to the larger screen`);
  };

  // Render tab content
  const renderTabContent = () => {
    switch (activeTab) {
      case 'content':
        return contentSettings;

      case 'general':
        return (
          <GeneralSettingsTab
            key={nodeId}
            activePseudoState={pseudoState}
            onPseudoStateChange={setPseudoState}
          />
        );

      case 'layout':
        return (
          <LayoutSettingsTab
            value={activeStyling.layout || {}}
            onChange={(layout) => handleStyleChange('layout', layout)}
            getStyleSource={getStyleSource}
          />
        );

      case 'typography':
        return (
          <TypographySettingsTab
            value={activeStyling.typography || {}}
            onChange={(typography) => handleStyleChange('typography', typography)}
            getStyleSource={getStyleSource}
          />
        );

      case 'background':
        return (
          <BackgroundSettingsTab
            value={activeStyling.background || {}}
            onChange={(background) => handleStyleChange('background', background)}
            getStyleSource={getStyleSource}
          />
        );

      case 'border':
        return (
          <div className="space-y-6">
            <BorderInput
              value={{ ...defaultBorderSettings, ...(activeStyling.border || {}) }}
              onChange={(border) => handleStyleChange('border', border)}
              getStyleSource={(path) => getStyleSource(`border.${path}`)}
            />
            <Separator />
            <div className="space-y-3">
              <h4 className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                Box Shadow
              </h4>
              <BoxShadowInput
                value={activeStyling.boxShadow || []}
                onChange={(boxShadow) => handleStyleChange('boxShadow', boxShadow)}
                getStyleSource={getStyleSource}
                path="boxShadow"
              />
            </div>
          </div>
        );

      case 'effects':
        return (
          <div className="space-y-6">
            {/* Transitions / Animations */}
            <div className="space-y-3">
              <h4 className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                Transitions & Animations
              </h4>
              <TransitionInput
                value={{ ...defaultTransitionSettings, ...(activeStyling.transition || {}) }}
                onChange={(transition) => handleStyleChange('transition', transition)}
                getStyleSource={getStyleSource}
                path="transition"
              />
            </div>

            <Separator />

            {/* Filters */}
            <div className="space-y-3">
              <h4 className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                Filters
              </h4>
              <FilterInput
                value={{ ...defaultFilterSettings, ...(activeStyling.filter || {}) }}
                onChange={(filter) => handleStyleChange('filter', filter)}
                getStyleSource={getStyleSource}
                path="filter"
              />
            </div>

            <Separator />

            {/* Backdrop Filter */}
            <BackdropFilterInput
              value={{ ...defaultBackdropFilterSettings, ...(activeStyling.backdropFilter || {}) }}
              onChange={(backdropFilter) => handleStyleChange('backdropFilter', backdropFilter)}
              getStyleSource={getStyleSource}
              path="backdropFilter"
            />
          </div>
        );

      case 'transform':
        return (
          <div className="space-y-6">
            {/* Transform */}
            <TransformInput
              value={{ ...defaultTransformSettings, ...(activeStyling.transform || {}) }}
              onChange={(transform) => handleStyleChange('transform', transform)}
              getStyleSource={getStyleSource}
              path="transform"
            />
          </div>
        );

      case 'attributes':
        return <AttributesTab />;

      case 'css':
        return <CustomCSSTab />;

      case 'conditions':
        return <ConditionsPanel />;

      default:
        return null;
    }
  };

  // Get tab description
  const getTabDescription = (tabId: SettingsTabId): string => {
    const tab = ALL_SETTINGS_TABS.find(t => t.id === tabId);
    return tab?.description || '';
  };

  return (
    <TooltipProvider>
      <div className={cn('flex h-full bg-background', className)}>
        {/* Icon Sidebar */}
        <div className="w-12 border-r bg-muted/20 flex flex-col items-center py-2 gap-0.5 shrink-0">
          {visibleTabs.map((tabId) => {
            const Icon = TAB_ICONS[tabId];
            const isActive = activeTab === tabId;

            return (
              <Tooltip key={tabId}>
                <TooltipTrigger asChild>
                  <button
                    onClick={() => setActiveTab(tabId)}
                    aria-label={TAB_LABELS[tabId]}
                    className={cn(
                      'w-9 h-9 rounded-md flex items-center justify-center transition-all duration-150',
                      isActive
                        ? 'bg-primary text-primary-foreground shadow-sm'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                    )}
                  >
                    <Icon className="h-4 w-4" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="right" className="flex flex-col gap-0.5">
                  <span className="font-medium">{TAB_LABELS[tabId]}</span>
                  <span className="text-xs text-muted-foreground">{getTabDescription(tabId)}</span>
                </TooltipContent>
              </Tooltip>
            );
          })}
        </div>

        {/* Content Area */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          {/* Header */}
          <InspectorHeader
            elementName={displayName}
            componentType={componentType}
            customName={customName}
            onRename={handleRename}
            pseudoState={pseudoState}
            onPseudoStateChange={setPseudoState}
            onDeselect={handleDeselect}
          />

          {/* Editing a class: the bar says so, and the values are the class's */}
          {editingClass && (
            <div className="flex items-center justify-between gap-2 border-b border-violet-300 bg-violet-100 px-3 py-2 text-xs text-violet-900 dark:border-violet-800 dark:bg-violet-950 dark:text-violet-100">
              <span>
                You are editing <code className="font-mono font-semibold">.{editingClass.name}</code>
                {classUsage ? `, used ${classUsage.total} ${classUsage.total === 1 ? 'time' : 'times'}` : ''}
              </span>
              <Button size="sm" variant="secondary" className="h-6 px-2 text-xs" onClick={() => setEditingClass(null)}>
                Done
              </Button>
            </div>
          )}

          {/* Tab Content */}
          <ScrollArea className="flex-1">
            <div className="space-y-4 p-4">
              {resettable.length > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 w-full gap-1 text-xs"
                  onClick={resetTab}
                  title={`Removes the values this screen sets itself, so that ${BREAKPOINT_LABELS[breakpoint] ?? 'this screen'} follows the larger screen again`}
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset {resettable.length} {resettable.length === 1 ? 'value' : 'values'} of {BREAKPOINT_LABELS[breakpoint]} in this tab
                </Button>
              )}
              {renderTabContent()}
            </div>
          </ScrollArea>
        </div>
      </div>
    </TooltipProvider>
  );
}

/**
 * Wrapper to easily create settings for any component
 */
export function createElementSettings<P extends object>(
  ContentSettingsComponent: React.ComponentType<{
    props: P;
    setProp: (cb: (props: P) => void) => void;
  }>,
  options: {
    sections?: ElementSettingsSidebarProps['sections'];
  } = {}
) {
  return function ElementSettings() {
    const {
      actions: { setProp },
      props,
    } = useNode((node) => ({
      props: node.data.props as P,
    }));

    return (
      <ElementSettingsSidebar
        contentSettings={<ContentSettingsComponent props={props} setProp={setProp} />}
        sections={options.sections}
      />
    );
  };
}
