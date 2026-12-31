// PagePress v0.0.33 - 2026-12-30
// Dynamic data types — the shared definitions come from @pagepress/types; this file adds what only the picker needs

import {
  SOCIAL_LABELS,
  SOCIAL_NETWORKS,
  type ConditionOperator,
  type ConditionSubject,
  type VisibilityRules,
} from '@pagepress/types';
import type { DynamicDataSourceItem } from '@/api';
import { t } from '@/i18n';

export type {
  ConditionGroup,
  ConditionOperator,
  DynamicBinding,
  DynamicBindings,
  DynamicDataField,
  VisibilityCondition,
  VisibilityRules,
  ConditionSubject,
} from '@pagepress/types';

/**
 * Condition subject definitions for the picker UI
 */
export interface ConditionSubjectDef {
  subject: ConditionSubject;
  label: string;
  category: string;
  /** True if this subject doesn't need an operator/value (it's boolean) */
  isBoolean: boolean;
}

/**
 * All available condition subjects, with the labels of the picker
 */
export const CONDITION_SUBJECTS: ConditionSubjectDef[] = [
  { subject: 'user.logged_in', label: t('User Logged In'), category: 'User', isBoolean: true },
  { subject: 'user.logged_out', label: t('User Logged Out'), category: 'User', isBoolean: true },
  { subject: 'user.role', label: t('User Role'), category: 'User', isBoolean: false },
  { subject: 'member.logged_in', label: t('Member Logged In'), category: 'Member', isBoolean: true },
  { subject: 'member.logged_out', label: t('No Member Logged In'), category: 'Member', isBoolean: true },
  { subject: 'member.group', label: t('Member Group (name)'), category: 'Member', isBoolean: false },
  { subject: 'page.is_homepage', label: t('Page Is Homepage'), category: 'Page', isBoolean: true },
  { subject: 'device.mobile', label: t('Device Is Mobile'), category: 'Device', isBoolean: true },
  { subject: 'device.tablet', label: t('Device Is Tablet'), category: 'Device', isBoolean: true },
  { subject: 'device.desktop', label: t('Device Is Desktop'), category: 'Device', isBoolean: true },
];

/**
 * Available operators for non-boolean conditions
 */
export const CONDITION_OPERATORS: { value: ConditionOperator; label: string }[] = [
  { value: 'equals', label: t('Equals') },
  { value: 'not_equals', label: t('Does Not Equal') },
  { value: 'contains', label: t('Contains') },
  { value: 'not_contains', label: t('Does Not Contain') },
  { value: 'is_empty', label: t('Is Empty') },
  { value: 'is_not_empty', label: t('Is Not Empty') },
];

/**
 * Dynamic data sources — grouped by category
 */
export const DYNAMIC_DATA_SOURCES: DynamicDataSourceItem[] = [
  // Site
  { field: 'site.title', label: t('Site Title'), category: 'site', description: t('The name of the website'), valueType: 'text' },
  { field: 'site.description', label: t('Site Description'), category: 'site', description: t('The site meta description'), valueType: 'text' },
  { field: 'site.url', label: t('Site URL'), category: 'site', description: t('The site base URL'), valueType: 'url' },
  { field: 'site.logo', label: t('Site Logo'), category: 'site', description: t('The logo from the settings'), valueType: 'image' },
  ...SOCIAL_NETWORKS.map((network) => ({
    field: `site.social.${network}` as const, label: t('{{value}} Link', { value: SOCIAL_LABELS[network] }), category: 'site' as const,
    description: t('Social profile from the settings'), valueType: 'url' as const,
  })),
  // Member
  { field: 'member.name', label: t('Member Name'), category: 'member', description: t('The logged-in member'), valueType: 'text' },
  { field: 'member.email', label: t('Member Email'), category: 'member', description: t('Email of the logged-in member'), valueType: 'text' },
  // Page
  { field: 'page.title', label: t('Page Title'), category: 'page', description: t('Current page title'), valueType: 'text' },
  { field: 'page.slug', label: t('Page Slug'), category: 'page', description: t('Current page slug'), valueType: 'text' },
  { field: 'page.date', label: t('Page Date'), category: 'page', description: t('Page creation date'), valueType: 'date' },
  { field: 'page.author', label: t('Page Author'), category: 'page', description: t('Page author username'), valueType: 'text' },
  // Lists
  { field: 'archive.title', label: t('Archive Title'), category: 'archive', description: t('The type or category of the list'), valueType: 'text' },
  { field: 'search.query', label: t('Search Words'), category: 'archive', description: t('What the visitor searched for'), valueType: 'text' },
  // User
  { field: 'user.name', label: t('User Name'), category: 'user', description: t('Current logged-in user name'), valueType: 'text' },
  { field: 'user.email', label: t('User Email'), category: 'user', description: t('Current logged-in user email'), valueType: 'text' },
  { field: 'user.role', label: t('User Role'), category: 'user', description: t('Current user role (admin/editor)'), valueType: 'text' },
];

/**
 * Default visibility rules (no conditions)
 */
export function createDefaultVisibilityRules(): VisibilityRules {
  return {
    enabled: false,
    groupLogic: 'and',
    groups: [],
  };
}

/**
 * Generate a unique condition ID
 */
export function generateConditionId(): string {
  return `cond-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
}

/**
 * Generate a unique condition group ID
 */
export function generateGroupId(): string {
  return `grp-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
}
