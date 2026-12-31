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
  { subject: 'user.logged_in', label: 'User Logged In', category: 'User', isBoolean: true },
  { subject: 'user.logged_out', label: 'User Logged Out', category: 'User', isBoolean: true },
  { subject: 'user.role', label: 'User Role', category: 'User', isBoolean: false },
  { subject: 'member.logged_in', label: 'Member Logged In', category: 'Member', isBoolean: true },
  { subject: 'member.logged_out', label: 'No Member Logged In', category: 'Member', isBoolean: true },
  { subject: 'member.group', label: 'Member Group (name)', category: 'Member', isBoolean: false },
  { subject: 'page.is_homepage', label: 'Page Is Homepage', category: 'Page', isBoolean: true },
  { subject: 'device.mobile', label: 'Device Is Mobile', category: 'Device', isBoolean: true },
  { subject: 'device.tablet', label: 'Device Is Tablet', category: 'Device', isBoolean: true },
  { subject: 'device.desktop', label: 'Device Is Desktop', category: 'Device', isBoolean: true },
];

/**
 * Available operators for non-boolean conditions
 */
export const CONDITION_OPERATORS: { value: ConditionOperator; label: string }[] = [
  { value: 'equals', label: 'Equals' },
  { value: 'not_equals', label: 'Does Not Equal' },
  { value: 'contains', label: 'Contains' },
  { value: 'not_contains', label: 'Does Not Contain' },
  { value: 'is_empty', label: 'Is Empty' },
  { value: 'is_not_empty', label: 'Is Not Empty' },
];

/**
 * Dynamic data sources — grouped by category
 */
export const DYNAMIC_DATA_SOURCES: DynamicDataSourceItem[] = [
  // Site
  { field: 'site.title', label: 'Site Title', category: 'site', description: 'The name of the website', valueType: 'text' },
  { field: 'site.description', label: 'Site Description', category: 'site', description: 'The site meta description', valueType: 'text' },
  { field: 'site.url', label: 'Site URL', category: 'site', description: 'The site base URL', valueType: 'url' },
  { field: 'site.logo', label: 'Site Logo', category: 'site', description: 'The logo from the settings', valueType: 'image' },
  ...SOCIAL_NETWORKS.map((network) => ({
    field: `site.social.${network}` as const, label: `${SOCIAL_LABELS[network]} Link`, category: 'site' as const,
    description: 'Social profile from the settings', valueType: 'url' as const,
  })),
  // Member
  { field: 'member.name', label: 'Member Name', category: 'member', description: 'The logged-in member', valueType: 'text' },
  { field: 'member.email', label: 'Member Email', category: 'member', description: 'Email of the logged-in member', valueType: 'text' },
  // Page
  { field: 'page.title', label: 'Page Title', category: 'page', description: 'Current page title', valueType: 'text' },
  { field: 'page.slug', label: 'Page Slug', category: 'page', description: 'Current page slug', valueType: 'text' },
  { field: 'page.date', label: 'Page Date', category: 'page', description: 'Page creation date', valueType: 'date' },
  { field: 'page.author', label: 'Page Author', category: 'page', description: 'Page author username', valueType: 'text' },
  // Lists
  { field: 'archive.title', label: 'Archive Title', category: 'archive', description: 'The type or category of the list', valueType: 'text' },
  { field: 'search.query', label: 'Search Words', category: 'archive', description: 'What the visitor searched for', valueType: 'text' },
  // User
  { field: 'user.name', label: 'User Name', category: 'user', description: 'Current logged-in user name', valueType: 'text' },
  { field: 'user.email', label: 'User Email', category: 'user', description: 'Current logged-in user email', valueType: 'text' },
  { field: 'user.role', label: 'User Role', category: 'user', description: 'Current user role (admin/editor)', valueType: 'text' },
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
