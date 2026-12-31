import { BREAKPOINT_LABELS } from '@pagepress/types';
import { useState, useRef, useEffect, useCallback } from 'react';
import {
    Monitor,
    Tablet,
    Smartphone, RectangleVertical,
    Check,
    Pencil,
    X,
    RotateCcw,
    ChevronDown
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from '@/components/ui/tooltip';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
    DropdownMenuSeparator,
    DropdownMenuLabel,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { useBreakpointStore } from '../../responsive/breakpointStore';
import { PSEUDO_CLASS_OPTIONS } from './types';
import type { PseudoClass } from '../styles/types';
import { t } from '@/i18n';

interface InspectorHeaderProps {
    elementName: string;
    componentType: string;
    customName?: string;
    onRename: (name: string) => void;
    pseudoState: PseudoClass;
    onPseudoStateChange: (state: PseudoClass) => void;
    onDeselect: () => void;
    /** The names of the classes of the element */
    classNames?: string[];
    className?: string;
}

const BREAKPOINT_BUTTONS = [
    { id: 'desktop', icon: Monitor },
    { id: 'tablet', icon: Tablet },
    { id: 'mobile', icon: Smartphone },
    { id: 'mobilePortrait', icon: RectangleVertical },
] as const;

export function InspectorHeader({
    elementName,
    componentType,
    customName,
    onRename,
    pseudoState,
    onPseudoStateChange,
    onDeselect,
    classNames = [],
    className,
}: InspectorHeaderProps) {
    const { currentBreakpoint, setBreakpoint } = useBreakpointStore();

    const [isEditingName, setIsEditingName] = useState(false);
    const [editingNameValue, setEditingNameValue] = useState('');
    const nameInputRef = useRef<HTMLInputElement>(null);

    // Focus input when editing starts
    useEffect(() => {
        if (isEditingName && nameInputRef.current) {
            nameInputRef.current.focus();
            nameInputRef.current.select();
        }
    }, [isEditingName]);

    const handleStartEditName = useCallback(() => {
        setEditingNameValue(customName || '');
        setIsEditingName(true);
    }, [customName]);

    const handleSaveName = useCallback(() => {
        onRename(editingNameValue);
        setIsEditingName(false);
    }, [onRename, editingNameValue]);

    const handleCancelEditName = useCallback(() => {
        setIsEditingName(false);
        setEditingNameValue('');
    }, []);

    const handleNameKeyDown = useCallback((e: React.KeyboardEvent) => {
        if (e.key === 'Enter') {
            handleSaveName();
        } else if (e.key === 'Escape') {
            handleCancelEditName();
        }
    }, [handleSaveName, handleCancelEditName]);



    const currentPseudoLabel = PSEUDO_CLASS_OPTIONS.find(p => p.value === pseudoState)?.label || t('Default');

    return (
        <div className={cn("flex flex-col border-b bg-muted/10", className)}>
            {/* Top Row: Element Name & Actions */}
            <div className="flex items-center justify-between px-4 py-2 border-b border-border/50">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                    <Badge variant="outline" className="text-[10px] px-1.5 py-0.5 shrink-0 font-mono">
                        {componentType}
                    </Badge>

                    {isEditingName ? (
                        <div className="flex items-center gap-1 flex-1 min-w-0">
                            <Input
                                ref={nameInputRef}
                                value={editingNameValue}
                                onChange={(e) => setEditingNameValue(e.target.value)}
                                onBlur={handleSaveName}
                                onKeyDown={handleNameKeyDown}
                                placeholder={t(elementName)}
                                className="h-6 text-sm flex-1 min-w-0"
                            />
                            <Button
                                variant="ghost"
                                size="icon"
                                className="h-6 w-6 shrink-0"
                                onClick={handleSaveName}
                            >
                                <Check className="h-3 w-3" />
                            </Button>
                        </div>
                    ) : (
                        <button
                            onClick={handleStartEditName}
                            className="flex items-center gap-1 min-w-0 group hover:text-primary transition-colors text-sm font-medium truncate"
                            title={t('Click to rename element')}
                        >
                            <span className="truncate">{customName || t(elementName)}</span>
                            <Pencil className="h-3 w-3 opacity-0 group-hover:opacity-50 shrink-0" />
                        </button>
                    )}
                    {classNames.map((name) => (
                        <span key={name} className="truncate font-mono text-xs text-muted-foreground">.{name}</span>
                    ))}
                </div>

                <TooltipProvider>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 shrink-0 text-muted-foreground hover:text-foreground ml-2"
                                onClick={onDeselect}
                                aria-label={t('Deselect')}
                            >
                                <X className="h-4 w-4" />
                            </Button>
                        </TooltipTrigger>
                        <TooltipContent side="left">{t('Deselect')}</TooltipContent>
                    </Tooltip>
                </TooltipProvider>
            </div>

            {/* Bottom Row: Breakpoints & Pseudo-states */}
            <div className="flex items-center justify-between px-2 py-1.5 bg-background/50">
                {/* Active Breakpoint Display & Control */}
                <div className={cn('flex items-center gap-0.5 rounded-lg p-1', currentBreakpoint === 'desktop' ? 'bg-muted' : 'bg-amber-200 dark:bg-amber-900')}>
                    <TooltipProvider>
                        {BREAKPOINT_BUTTONS.map(({ id, icon: Icon }) => (
                            <Tooltip key={id}>
                                <TooltipTrigger asChild>
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        className={cn(
                                            "h-7 w-7 p-0 hover:bg-muted-foreground/20",
                                            currentBreakpoint === id && "bg-background shadow-sm hover:bg-background"
                                        )}
                                        onClick={() => setBreakpoint(id)}
                                        aria-label={t('Edit {{value}} styles', { value: t(BREAKPOINT_LABELS[id]) })}
                                        aria-pressed={currentBreakpoint === id}
                                    >
                                        <Icon className="h-4 w-4" />
                                    </Button>
                                </TooltipTrigger>
                                <TooltipContent>{t('Edit')}{' '}{t(BREAKPOINT_LABELS[id])}{' '}{t('Styles')}</TooltipContent>
                            </Tooltip>
                        ))}
                    </TooltipProvider>
                </div>

                {/* Pseudo-states */}
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button
                            variant="ghost"
                            size="sm"
                            aria-label={t('State: {{value}}', { value: currentPseudoLabel === 'Default' ? t('Normal') : currentPseudoLabel })}
                            className={cn(
                                "h-7 px-2 text-xs font-medium gap-1.5 border border-transparent hover:border-border/50",
                                pseudoState !== 'default' && "text-purple-800 dark:text-purple-200 bg-purple-500/20 border-purple-500/40"
                            )}
                        >
                            {pseudoState !== 'default' && <span className="w-1.5 h-1.5 rounded-full bg-current" />}
                            {t('State:')}{' '}{currentPseudoLabel === 'Default' ? t('Normal') : currentPseudoLabel}
                            <ChevronDown className="h-3 w-3 opacity-50" />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-48">
                        <DropdownMenuLabel className="text-xs text-muted-foreground">{t('State')}</DropdownMenuLabel>
                        {PSEUDO_CLASS_OPTIONS.map((option) => (
                            <DropdownMenuItem
                                key={option.value}
                                onClick={() => onPseudoStateChange(option.value)}
                                className={cn(
                                    "flex items-center justify-between text-xs",
                                    pseudoState === option.value && "bg-accent text-accent-foreground"
                                )}
                            >
                                {option.label}
                                {pseudoState === option.value && <Check className="h-3 w-3" />}
                            </DropdownMenuItem>
                        ))}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            onClick={() => onPseudoStateChange('default')}
                            disabled={pseudoState === 'default'}
                            className="text-xs"
                        >
                            <RotateCcw className="h-3 w-3 mr-2" />
                            {t('Reset to Default')}
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>
        </div>
    );
}
