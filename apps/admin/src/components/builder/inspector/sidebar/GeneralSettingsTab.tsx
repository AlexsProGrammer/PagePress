// PagePress v0.0.34 - 2026-12-30
// General Settings Tab - Classes (applied, created, managed), element name, ID, pseudo-state and "Visible on"

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNode } from '@craftjs/core';
import {
  Copy,
  Plus,
  X,
  Check,
  ChevronDown,
  Info,
  Pencil,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import {
  DEVICES,
  sanitizeClassName,
  type Device,
  type StyleBag,
  type StyleClass,
} from '@pagepress/types';
import {
  useStyleClassStore,
  importLocalStyleClasses,
  readLocalStyleClasses,
} from '@/stores/styleClasses';
import {
  COMPONENT_TYPE_LABELS,
  getComponentBadgeColor,
  generateElementId,
  PSEUDO_CLASS_OPTIONS,
  type ElementMetadata,
  type PseudoClass,
} from './types';

interface GeneralSettingsTabProps {
  /** Current pseudo-state being edited */
  activePseudoState: PseudoClass;
  /** Callback when pseudo-state changes */
  onPseudoStateChange: (state: PseudoClass) => void;
  /** Additional class name */
  className?: string;
}

const DEVICE_LABELS: Record<Device, string> = { desktop: 'Desktop', tablet: 'Tablet', mobile: 'Mobile' };

/** The style properties of an element, which a new class takes over */
const STYLE_PROPS = ['advancedStyling', 'pseudoStateStyling', 'breakpointStyling'] as const;

/**
 * General Settings Tab - classes, element metadata, pseudo-state and visibility per device
 */
export function GeneralSettingsTab({
  activePseudoState,
  onPseudoStateChange,
  className,
}: GeneralSettingsTabProps) {
  const {
    actions: { setProp },
    displayName,
    componentType,
    customName,
    elementId,
    appliedClasses,
    hiddenOn,
    ownStyle,
  } = useNode((node) => {
    const metadata = node.data.props.metadata as ElementMetadata | undefined;
    const style: StyleBag = {
      advancedStyling: node.data.props.advancedStyling as StyleBag['advancedStyling'],
      pseudoStateStyling: node.data.props.pseudoStateStyling as StyleBag['pseudoStateStyling'],
      breakpointStyling: node.data.props.breakpointStyling as StyleBag['breakpointStyling'],
    };
    return {
      nodeId: node.id,
      displayName: node.data.displayName || node.data.name || 'Element',
      componentType: node.data.name || 'Unknown',
      customName: metadata?.customName,
      elementId: metadata?.elementId || `pp-${node.id}`,
      appliedClasses: metadata?.appliedClasses || [],
      hiddenOn: (metadata as { hiddenOn?: Device[] } | undefined)?.hiddenOn || [],
      ownStyle: style,
    };
  });

  const classes = useStyleClassStore((state) => state.classes);
  const editingId = useStyleClassStore((state) => state.editingId);
  const setEditing = useStyleClassStore((state) => state.setEditing);
  const createClass = useStyleClassStore((state) => state.create);

  const [localName, setLocalName] = useState(customName || '');
  const [classSearch, setClassSearch] = useState('');
  const [newClassName, setNewClassName] = useState('');
  const [newClassDialogOpen, setNewClassDialogOpen] = useState(false);
  const [classListOpen, setClassListOpen] = useState(true);
  const [manageOpen, setManageOpen] = useState(false);
  const [importDismissed, setImportDismissed] = useState(false);
  const localCount = useMemo(() => readLocalStyleClasses().length, []);

  // Ensure element has an ID
  useEffect(() => {
    setProp((props: Record<string, unknown>) => {
      const metadata = (props.metadata || {}) as ElementMetadata;
      if (!metadata.elementId) {
        props.metadata = { ...metadata, elementId: generateElementId(), appliedClasses: metadata.appliedClasses || [] };
      }
    });
  }, [setProp]);

  const filteredClasses = classSearch
    ? classes.filter((cls) =>
      cls.name.includes(classSearch.toLowerCase()) || cls.label.toLowerCase().includes(classSearch.toLowerCase()))
    : classes;

  // The name of an applied class. A reference that is not an ID is a name from before the classes were stored
  const chips = appliedClasses.map((ref) => {
    const cls = classes.find((c) => c.id === ref || c.name === ref);
    return { ref, cls, legacy: !cls && !/^[0-9a-f-]{36}$/i.test(ref) ? ref : undefined };
  }).filter((chip) => chip.cls || chip.legacy);

  // Update custom name
  const handleNameChange = useCallback((value: string) => {
    setLocalName(value);
    setProp((props: Record<string, unknown>) => {
      const metadata = (props.metadata || { elementId: elementId, appliedClasses: [] }) as ElementMetadata;
      props.metadata = { ...metadata, customName: value || undefined };
    });
  }, [setProp, elementId]);

  // Copy element ID to clipboard
  const handleCopyId = useCallback(() => {
    navigator.clipboard.writeText(elementId);
    toast.success('Element ID copied');
  }, [elementId]);

  const writeApplied = useCallback((next: string[]) => {
    setProp((props: Record<string, unknown>) => {
      const metadata = (props.metadata || { elementId: elementId, appliedClasses: [] }) as ElementMetadata;
      props.metadata = { ...metadata, appliedClasses: next };
    });
  }, [setProp, elementId]);

  // Apply a class: the element stores its ID
  const handleAddClass = useCallback((cls: StyleClass) => {
    if (appliedClasses.includes(cls.id)) {
      toast.error('Class already applied');
      return;
    }
    writeApplied([...appliedClasses, cls.id]);
    setClassSearch('');
    toast.success(`Class "${cls.name}" added`);
  }, [appliedClasses, writeApplied]);

  const handleRemoveClass = useCallback((ref: string) => {
    writeApplied(appliedClasses.filter((c) => c !== ref));
  }, [appliedClasses, writeApplied]);

  // Create a class from this element's styling. The styling moves to the class and leaves the element
  const handleCreateClass = useCallback(async () => {
    const cleanName = sanitizeClassName(newClassName);
    if (!cleanName) {
      toast.error('Please enter a class name with letters or digits');
      return;
    }
    if (classes.some((c) => c.name === cleanName)) {
      toast.error(`Class "${cleanName}" already exists`);
      return;
    }

    const created = await createClass(cleanName, { label: newClassName.trim(), styling: ownStyle });
    if (!created) return;

    setProp((props: Record<string, unknown>) => {
      for (const key of STYLE_PROPS) delete props[key];
      const metadata = (props.metadata || { elementId: elementId, appliedClasses: [] }) as ElementMetadata;
      props.metadata = { ...metadata, appliedClasses: [...(metadata.appliedClasses ?? []).filter((c) => c !== created.id), created.id] };
    });
    setEditing(created.id);
    setNewClassName('');
    setNewClassDialogOpen(false);
    toast.success(`Class "${created.name}" created. Its styling is now in the class`);
  }, [newClassName, classes, createClass, ownStyle, setProp, elementId, setEditing]);

  // Visible on: a device switched off hides the element on that screen size
  const handleDeviceVisibility = useCallback((device: Device, visible: boolean) => {
    const next = visible ? hiddenOn.filter((d) => d !== device) : [...hiddenOn.filter((d) => d !== device), device];
    setProp((props: Record<string, unknown>) => {
      const metadata = (props.metadata || { elementId: elementId, appliedClasses: [] }) as ElementMetadata & { hiddenOn?: Device[] };
      props.metadata = { ...metadata, hiddenOn: next.length > 0 ? next : undefined };
    });
  }, [hiddenOn, setProp, elementId]);

  const handleImport = useCallback(async () => {
    const result = await importLocalStyleClasses();
    if (!result) return;
    setImportDismissed(true);
    const skipped = result.skipped.length > 0 ? ` ${result.skipped.length} already existed and were skipped.` : '';
    toast.success(`${result.count} ${result.count === 1 ? 'class' : 'classes'} imported.${skipped}`);
  }, []);

  const typeLabel = COMPONENT_TYPE_LABELS[componentType] || componentType;
  const badgeColor = getComponentBadgeColor(componentType);

  return (
    <TooltipProvider>
      <div className={cn('space-y-4', className)}>
        {/* Element Type Badge */}
        <div className="flex items-center gap-2">
          <Badge className={cn('text-xs px-2 py-0.5 border', badgeColor)}>
            {typeLabel}
          </Badge>
          <Tooltip>
            <TooltipTrigger>
              <Info className="h-3.5 w-3.5 text-muted-foreground" />
            </TooltipTrigger>
            <TooltipContent>
              This element is a {typeLabel} component
            </TooltipContent>
          </Tooltip>
        </div>

        {/* CSS Classes Section */}
        <Collapsible open={classListOpen} onOpenChange={setClassListOpen}>
          <div className="flex items-center justify-between gap-2">
            <CollapsibleTrigger className="flex items-center gap-1 text-sm font-medium hover:text-foreground">
              <ChevronDown className={cn('h-4 w-4 transition-transform', !classListOpen && '-rotate-90')} />
              CSS Classes
            </CollapsibleTrigger>
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setManageOpen(true)}>
                Manage
              </Button>
              <Dialog open={newClassDialogOpen} onOpenChange={setNewClassDialogOpen}>
                <DialogTrigger asChild>
                  <Button variant="outline" size="sm" className="h-7 text-xs gap-1">
                    <Plus className="h-3 w-3" />
                    Create Class
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Create class from this element</DialogTitle>
                    <DialogDescription>
                      The styling of this element moves into the new class. The element keeps the class, so it looks the same.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4 py-4">
                    <div className="space-y-2">
                      <Label>Class Name</Label>
                      <Input
                        value={newClassName}
                        onChange={(e) => setNewClassName(e.target.value)}
                        placeholder="e.g., primary-button, hero-section"
                      />
                      {newClassName && (
                        <p className="text-xs text-muted-foreground">
                          Will be saved as: <code className="bg-muted px-1 rounded">{sanitizeClassName(newClassName) || '-'}</code>
                        </p>
                      )}
                    </div>
                    <div className="p-3 bg-muted rounded-md">
                      <p className="text-xs text-muted-foreground">
                        Every page that uses the class changes when the class changes. Renaming it later keeps those pages.
                      </p>
                    </div>
                  </div>
                  <DialogFooter>
                    <Button variant="outline" onClick={() => setNewClassDialogOpen(false)}>
                      Cancel
                    </Button>
                    <Button onClick={handleCreateClass}>
                      <Check className="h-4 w-4 mr-1" />
                      Create & Apply
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </div>
          </div>

          <CollapsibleContent className="mt-3 space-y-3">
            {/* Classes found in the browser by an earlier version */}
            {localCount > 0 && !importDismissed && (
              <div className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
                <p>
                  {localCount} {localCount === 1 ? 'class was' : 'classes were'} found on this computer. Import {localCount === 1 ? 'it' : 'them'} to keep {localCount === 1 ? 'it' : 'them'} with the site?
                </p>
                <div className="mt-2 flex gap-1">
                  <Button size="sm" className="h-6 gap-1 px-2 text-xs" onClick={handleImport}>
                    <Upload className="h-3 w-3" />
                    Import
                  </Button>
                  <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => setImportDismissed(true)}>
                    Not now
                  </Button>
                </div>
              </div>
            )}

            {/* Applied classes. Clicking one edits its styling, in the tabs */}
            {chips.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {chips.map(({ ref, cls, legacy }) => {
                  const name = cls?.name ?? legacy ?? ref;
                  const editing = cls !== undefined && cls.id === editingId;
                  return (
                    <Badge
                      key={ref}
                      variant={editing ? 'default' : 'secondary'}
                      className={cn('text-xs gap-1 pr-1', editing && 'bg-violet-600 text-white hover:bg-violet-600')}
                      title={legacy ? 'Kept from before classes were stored. Apply it again to store it with the class' : undefined}
                    >
                      <button
                        type="button"
                        disabled={!cls}
                        onClick={() => cls && setEditing(editing ? null : cls.id)}
                        className="flex items-center gap-0.5 font-mono disabled:cursor-default"
                        aria-pressed={editing}
                      >
                        <span className={editing ? 'text-violet-100' : 'text-blue-600 dark:text-blue-400'}>.</span>
                        {name}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveClass(ref)}
                        className="ml-0.5 rounded-full p-0.5 hover:bg-destructive/20"
                        aria-label={`Remove class ${name}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </Badge>
                  );
                })}
              </div>
            )}

            {/* Add Class Dropdown */}
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm" className="w-full h-8 justify-start text-xs gap-1">
                  <Plus className="h-3 w-3" />
                  Add existing class...
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-64 p-0" align="start">
                <div className="p-2 border-b">
                  <Input
                    value={classSearch}
                    onChange={(e) => setClassSearch(e.target.value)}
                    placeholder="Search classes..."
                    className="h-8 text-sm"
                  />
                </div>
                <ScrollArea className="h-48">
                  {filteredClasses.length > 0 ? (
                    <div className="p-1">
                      {filteredClasses.map((cls) => {
                        const applied = appliedClasses.includes(cls.id);
                        return (
                          <button
                            key={cls.id}
                            onClick={() => handleAddClass(cls)}
                            disabled={applied}
                            className={cn(
                              'w-full text-left px-2 py-1.5 text-sm rounded-md transition-colors',
                              'hover:bg-muted',
                              applied && 'opacity-50 cursor-not-allowed'
                            )}
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-mono text-xs">
                                <span className="text-blue-600 dark:text-blue-400">.</span>
                                {cls.name}
                              </span>
                              {applied && <Check className="h-3 w-3 text-green-600" />}
                            </div>
                            {cls.label && cls.label !== cls.name && (
                              <p className="text-xs text-muted-foreground truncate">{cls.label}</p>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="p-4 text-center text-sm text-muted-foreground">
                      {classSearch ? 'No classes found' : 'No classes created yet'}
                    </div>
                  )}
                </ScrollArea>
              </PopoverContent>
            </Popover>
          </CollapsibleContent>
        </Collapsible>

        <ClassManager open={manageOpen} onOpenChange={setManageOpen} />

        <Separator />

        {/* Pseudo-State Selector */}
        <div className="space-y-2">
          <Label className="text-xs flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-purple-500" />
            Styling State
          </Label>
          <Select value={activePseudoState} onValueChange={(value) => onPseudoStateChange(value as PseudoClass)}>
            <SelectTrigger className="h-8 text-sm">
              <SelectValue placeholder="Select state..." />
            </SelectTrigger>
            <SelectContent>
              {PSEUDO_CLASS_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  <span className={cn(
                    'font-mono',
                    option.value !== 'default' && 'text-purple-600 dark:text-purple-400'
                  )}>
                    {option.label}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            {activePseudoState === 'default'
              ? 'Editing default styles'
              : `Editing styles for ${PSEUDO_CLASS_OPTIONS.find(o => o.value === activePseudoState)?.label || activePseudoState} state`
            }
          </p>
        </div>

        <Separator />

        {/* Custom Name */}
        <div className="space-y-2">
          <Label className="text-xs">Element Name</Label>
          <Input
            value={localName}
            onChange={(e) => handleNameChange(e.target.value)}
            placeholder={displayName}
            className="h-8 text-sm"
          />
          <p className="text-xs text-muted-foreground">
            Give this element a custom name for easier identification
          </p>
        </div>

        {/* Element ID (readonly) */}
        <div className="space-y-2">
          <Label className="text-xs">Element ID</Label>
          <div className="flex gap-1">
            <Input
              value={elementId}
              readOnly
              className="h-8 text-sm font-mono bg-muted text-muted-foreground"
            />
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8 shrink-0"
              onClick={handleCopyId}
            >
              <Copy className="h-3.5 w-3.5" />
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Unique identifier for this element (read-only)
          </p>
        </div>

        <Separator />

        {/* Visible on */}
        <div className="space-y-2">
          <Label className="text-xs">Visible on</Label>
          <div className="space-y-2">
            {DEVICES.map((device) => (
              <div key={device} className="flex items-center justify-between">
                <span className="text-sm">{DEVICE_LABELS[device]}</span>
                <Switch
                  checked={!hiddenOn.includes(device)}
                  onCheckedChange={(checked) => handleDeviceVisibility(device, checked)}
                  aria-label={`Visible on ${DEVICE_LABELS[device]}`}
                />
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            A switched-off device hides the element on the public site. The editor shows it faded.
          </p>
        </div>
      </div>
    </TooltipProvider>
  );
}

/**
 * The classes of the site, with the number of elements that apply each one. Deleting shows that number first
 */
function ClassManager({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const classes = useStyleClassStore((state) => state.classes);
  const usage = useStyleClassStore((state) => state.usage);
  const refreshUsage = useStyleClassStore((state) => state.refreshUsage);
  const remove = useStyleClassStore((state) => state.remove);
  const rename = useStyleClassStore((state) => state.rename);
  const [pending, setPending] = useState<StyleClass | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);

  const confirmRename = async () => {
    if (!renaming) return;
    const current = classes.find((c) => c.id === renaming.id);
    if (current && renaming.name !== current.name && await rename(renaming.id, renaming.name)) {
      toast.success(`Renamed to .${sanitizeClassName(renaming.name)}`);
    }
    setRenaming(null);
  };

  const confirmDelete = async () => {
    if (!pending) return;
    if (await remove(pending.id)) toast.success(`Class "${pending.name}" deleted`);
    setPending(null);
  };

  const askDelete = async (cls: StyleClass) => {
    setPending(cls);
    await refreshUsage(cls.id);
  };

  const count = pending ? usage[pending.id]?.total : undefined;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>CSS classes</DialogTitle>
            <DialogDescription>Classes are shared by all pages. Changing one changes every page that uses it.</DialogDescription>
          </DialogHeader>
          <ScrollArea className="max-h-80">
            {classes.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">No classes yet</p>
            ) : (
              <ul className="divide-y">
                {classes.map((cls) => (
                  <li key={cls.id} className="flex items-center justify-between gap-2 py-2">
                    {renaming?.id === cls.id ? (
                      <form
                        className="flex flex-1 items-center gap-1"
                        onSubmit={(event) => { event.preventDefault(); void confirmRename(); }}
                      >
                        <Input
                          value={renaming.name}
                          onChange={(event) => setRenaming({ id: cls.id, name: event.target.value })}
                          className="h-7 font-mono text-sm"
                          aria-label={`New name for class ${cls.name}`}
                          autoFocus
                        />
                        <Button type="submit" size="sm" className="h-7 px-2 text-xs">Save</Button>
                        <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setRenaming(null)}>Cancel</Button>
                      </form>
                    ) : (
                      <>
                        <div className="min-w-0">
                          <p className="font-mono text-sm">.{cls.name}</p>
                          {cls.label && cls.label !== cls.name && <p className="truncate text-xs text-muted-foreground">{cls.label}</p>}
                        </div>
                        <div className="flex shrink-0 items-center">
                          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setRenaming({ id: cls.id, name: cls.name })} aria-label={`Rename class ${cls.name}`}>
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => askDelete(cls)} aria-label={`Delete class ${cls.name}`}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </ScrollArea>
        </DialogContent>
      </Dialog>

      <Dialog open={pending !== null} onOpenChange={(value) => !value && setPending(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete class .{pending?.name}?</DialogTitle>
            <DialogDescription>
              {count === undefined
                ? 'Checking where it is used...'
                : count === 0
                  ? 'No element uses this class.'
                  : `${count} ${count === 1 ? 'element uses' : 'elements use'} this class. They keep their place, but the styling stops applying.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPending(null)}>Cancel</Button>
            <Button variant="destructive" onClick={confirmDelete} disabled={count === undefined}>Delete class</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
