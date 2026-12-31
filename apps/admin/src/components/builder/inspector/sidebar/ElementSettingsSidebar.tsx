
// PagePress v0.0.34 - 2026-12-30
// Element settings: three tabs with groups that fold, and a search for settings

import { useState, useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useEditor, useNode } from '@craftjs/core';
import { RotateCcw, Search } from 'lucide-react';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from 'sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { useStyleClassStore } from '@/stores/styleClasses';
import { useCodePanelStore } from '../../code/codePanelStore';
import { useBuilderStore } from '@/stores/builder';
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
  type ElementMetadata,
  type PropertySource,
  type StyleSourceResult,
} from './types';
import type { AdvancedStyling, BreakpointStyling, PseudoClass } from '../styles/types';
import { InspectorHeader } from './InspectorHeader';
import { SettingsGroup } from './SettingsGroup';
import { STYLE_GROUPS, hasChanges, matches, ownLayer, setValues, type StyleGroupId } from './styleGroups';

import { GeneralSettingsTab } from './GeneralSettingsTab';
import { CustomCSSTab } from './CustomCSSTab';
import AttributesTab from './AttributesTab';
import { AnimationSettings } from './AnimationSettings';
import { EffectsInput } from '../inputs/EffectsInput';
import { LayoutSettingsTab } from '../styles/LayoutSettingsTab';
import { TypographySettingsTab } from '../styles/TypographySettingsTab';
import { BackgroundSettingsTab } from '../styles/BackgroundSettingsTab';
import { BorderInput, defaultBorderSettings } from '../inputs/BorderInput';
import { BoxShadowInput } from '../inputs/BoxShadowInput';
import { FilterInput, BackdropFilterInput, defaultFilterSettings, defaultBackdropFilterSettings } from '../inputs/FilterInput';
import { TransformInput, defaultTransformSettings } from '../inputs/TransformInput';
import { TransitionInput, defaultTransitionSettings } from '../inputs/TransitionInput';
import { ConditionsPanel } from '../../dynamic/ConditionsPanel';
import { t } from '@/i18n';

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

/**
 * The inspector: Content, Style and Advanced, with groups that fold and a search over all of them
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
  const [activeTab, setActiveTab] = useState('content');
  const [search, setSearch] = useState('');
  const pseudoState = useBuilderStore((state) => state.pseudoState);
  const setPseudoState = useBuilderStore((state) => state.setPseudoState);
  // Another element starts in its normal state
  useEffect(() => () => setPseudoState('default'), [setPseudoState]);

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
    appliedClasses,
    nodeId,
  } = useNode((node) => ({
    nodeId: node.id,
    displayName: t(node.data.displayName || node.data.name || 'Element'),
    componentType: node.data.name || t('Unknown'),
    customName: (node.data.props.metadata as ElementMetadata | undefined)?.customName,
    styling: node.data.props.advancedStyling as AdvancedStyling | undefined,
    pseudoStateStyling: node.data.props.pseudoStateStyling as Partial<Record<PseudoClass, Partial<AdvancedStyling>>> | undefined,
    breakpointStyling: node.data.props.breakpointStyling as BreakpointStyling | undefined,
    appliedClasses: (node.data.props.metadata as ElementMetadata | undefined)?.appliedClasses,
  }));

  const allClasses = useStyleClassStore((state) => state.classes);
  const classes = useMemo(
    () => (appliedClasses ?? []).flatMap((ref) => allClasses.filter((c) => c.id === ref || c.name === ref)),
    [appliedClasses, allClasses],
  );

  // Leaving the element, the class being edited is no longer edited
  useEffect(() => () => setEditingClass(null), [nodeId, setEditingClass]);

  // Save the name
  const handleRename = useCallback((newName: string) => {
    setProp((props: Record<string, unknown>) => {
      const metadata = (props.metadata || { elementId: `pp-${nodeId}` }) as ElementMetadata;
      props.metadata = { ...metadata, customName: newName.trim() || undefined };
    });
    if (newName.trim()) {
      toast.success(t('Element renamed'));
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

  // Where a value comes from, and whether another screen or state sets it too
  const getStyleSource = useCallback((path: string): StyleSourceResult => {
    const parts = path.split('.');
    const has = (layer: unknown) => parts.reduce(byKey, layer) !== undefined;

    let source: PropertySource = 'default';
    if (has(ownLayer(target, breakpoint, pseudoState))) source = 'user';
    else if (!editingClass && classes.some((c) => has(viewAt(c.styling, breakpoint, pseudoState)))) source = 'class';

    // Whether it differs from the larger screen (yellow dot). Desktop has nothing above it,
    // so there it shows whether a narrower screen or another state sets the value
    const isResponsive = breakpoint !== 'desktop'
      ? overridesLarger(target, breakpoint, pseudoState, parts)
      : NARROW_BREAKPOINTS.some((name) => has(byKey(target.breakpointStyling, name)))
        || Object.entries(target.pseudoStateStyling ?? {}).some(([state, layer]) => state !== pseudoState && has(layer));

    return { source, isResponsive };
  }, [target, breakpoint, pseudoState, classes, editingClass]);

  // Deselect element
  const handleDeselect = useCallback(() => {
    editorActions.selectNode();
  }, [editorActions]);

  // Values that the current narrower screen sets itself
  const styleCategories = STYLE_GROUPS.flatMap((group) => group.categories);
  const resettable = breakpoint === 'desktop'
    ? []
    : [...new Set(styleCategories)].flatMap((category) => ownPaths(target, breakpoint, pseudoState, category));

  const resetScreen = () => {
    let next = target;
    for (const path of resettable) next = resetStyle(next, breakpoint, pseudoState, path);
    writeTarget(next);
    toast.success(t('Reset {{count}} {{value}} to the larger screen', { count: resettable.length, value: resettable.length === 1 ? 'value' : 'values' }));
  };

  const styleControls = (id: StyleGroupId) => {
    switch (id) {
      case 'layout':
      case 'spacing':
      case 'size':
        return (
          <LayoutSettingsTab
            value={activeStyling.layout || {}}
            onChange={(layout) => handleStyleChange('layout', layout)}
            getStyleSource={getStyleSource}
            sections={id === 'layout' ? ['display', 'position', 'overflow'] : id === 'spacing' ? ['spacing'] : ['dimensions']}
          />
        );

      case 'text':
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
                {t('Box Shadow')}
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
                {t('Transitions & Animations')}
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
                {t('Filters')}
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

            <Separator />

            <TransformInput
              value={{ ...defaultTransformSettings, ...(activeStyling.transform || {}) }}
              onChange={(transform) => handleStyleChange('transform', transform)}
              getStyleSource={getStyleSource}
              path="transform"
            />

            <Separator />

            <EffectsInput value={activeStyling.effects || {}} onChange={(effects) => handleStyleChange('effects', effects)} />
          </div>
        );
    }
  };

  const searching = search.trim() !== '';

  const styleGroups = sections.layout === false ? [] : STYLE_GROUPS
    .filter((group) => matches(search, group.title, group.keywords))
    .map((group) => (
      <SettingsGroup
        key={group.id}
        title={group.title}
        defaultOpen={group.id === 'layout' || group.id === 'spacing'}
        forceOpen={searching}
        changed={hasChanges(target, group)}
        values={setValues(group, { bag: target, classes: editingClass ? [] : classes, breakpoint, pseudoState, write: writeTarget })}
      >
        {styleControls(group.id)}
      </SettingsGroup>
    ));

  const advancedGroups = [
    { title: t('Classes & element'), keywords: 'class css name id element visible device hide', open: true, show: sections.general, node: <GeneralSettingsTab key={nodeId} /> },
    { title: t('Animation'), keywords: 'animation scroll fade slide zoom delay', open: false, show: sections.effects, node: <AnimationSettings key={nodeId} /> },
    { title: t('Attributes'), keywords: 'attributes aria role data title tabindex', open: false, show: sections.attributes, node: <AttributesTab /> },
    { title: t('Custom CSS'), keywords: 'custom css code', open: false, show: sections.css, node: <CustomCSSTab /> },
    { title: t('Conditions'), keywords: 'conditions visibility logged in role device homepage', open: false, show: sections.conditions, node: <ConditionsPanel /> },
  ]
    .filter((group) => group.show !== false && matches(search, group.title, group.keywords))
    .map((group) => (
      <SettingsGroup key={group.title} title={group.title} defaultOpen={group.open} forceOpen={searching}>
        {group.node}
      </SettingsGroup>
    ));

  const resetButton = resettable.length > 0 && (
    <Button
      variant="outline"
      size="sm"
      className="h-auto min-h-7 w-full gap-1 whitespace-normal text-xs"
      onClick={resetScreen}
      title={t('Removes the values this screen sets itself, so that {{value}} follows the larger screen again', { value: t(BREAKPOINT_LABELS[breakpoint] ?? 'this screen') })}
    >
      <RotateCcw className="h-3 w-3" />
      {t('Reset {{count}}', { count: resettable.length })}{' '}{resettable.length === 1 ? t('value') : t('values')}{' '}{t('of')}{' '}{t(BREAKPOINT_LABELS[breakpoint])}
    </Button>
  );

  return (
    <TooltipProvider>
      <div className={cn('flex h-full min-w-0 flex-col bg-background', className)}>
        {/* Name, device and state, always visible */}
        <InspectorHeader
          elementName={displayName}
          componentType={componentType}
          customName={customName}
          classNames={classes.map((c) => c.name)}
          onRename={handleRename}
          pseudoState={pseudoState}
          onPseudoStateChange={setPseudoState}
          onDeselect={handleDeselect}
        />

        {/* Editing a class: the bar says so, and the values are the class's */}
        {editingClass && (
          <div className="flex items-center justify-between gap-2 border-b border-violet-300 bg-violet-100 px-3 py-2 text-xs text-violet-900 dark:border-violet-800 dark:bg-violet-950 dark:text-violet-100">
            <span>
              {t('You are editing')}{' '}<code className="font-mono font-semibold">.{editingClass.name}</code>
              {classUsage ? t(', used {{total}} {{value}}', { total: classUsage.total, value: classUsage.total === 1 ? 'time' : 'times' }) : ''}
            </span>
            <Button size="sm" variant="secondary" className="ml-auto h-6 px-2 text-xs" onClick={() => useCodePanelStore.getState().open({ kind: 'class', classId: editingClass.id })}>
              {t('View CSS')}
            </Button>
            <Button size="sm" variant="secondary" className="h-6 px-2 text-xs" onClick={() => setEditingClass(null)}>
              {t('Done')}
            </Button>
          </div>
        )}

        <div className="relative border-b p-2">
          <Search className="absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('Search settings...')} aria-label={t('Search settings')} className="h-8 pl-8 text-sm" />
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="flex min-h-0 flex-1 flex-col">
          {!searching && (
            <TabsList className="mx-2 mt-2 grid grid-cols-3">
              <TabsTrigger value="content">{t('Content')}</TabsTrigger>
              <TabsTrigger value="style">{t('Style')}</TabsTrigger>
              <TabsTrigger value="advanced">{t('Advanced')}</TabsTrigger>
            </TabsList>
          )}
          <ScrollArea className="min-h-0 flex-1">
            <div className="space-y-2 p-3">
              {searching ? (
                <>
                  <FoundContent search={search}>{contentSettings}</FoundContent>
                  {styleGroups}
                  {advancedGroups}
                </>
              ) : (
                <>
                  <TabsContent value="content" className="m-0 space-y-4">{contentSettings}</TabsContent>
                  <TabsContent value="style" className="m-0 space-y-2">{resetButton}{styleGroups}</TabsContent>
                  <TabsContent value="advanced" className="m-0 space-y-2">{advancedGroups}</TabsContent>
                </>
              )}
            </div>
          </ScrollArea>
        </Tabs>
      </div>
    </TooltipProvider>
  );
}

/** The content settings during a search: shown when one of their texts matches */
function FoundContent({ search, children }: { search: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.hidden = !matches(search, 'content', ref.current.textContent ?? '');
  });
  return <div ref={ref} className="space-y-4">{children}</div>;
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
