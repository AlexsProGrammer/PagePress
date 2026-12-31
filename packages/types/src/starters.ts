// Starter layouts that come with PagePress: whole pages, and sections for the builder

export const STARTER_KINDS = ['page', 'section'] as const;
export type StarterKind = typeof STARTER_KINDS[number];

export const STARTER_VARIABLE_LABELS: Record<string, string> = {
  company_name: 'Company name',
  phone: 'Phone number',
  email: 'Email address',
  address: 'Street and town',
};

/** A starter as the lists show it */
export interface StarterSummary {
  id: string;
  kind: StarterKind;
  name: string;
  description: string;
  category: string;
  /** Asked for when it is inserted, such as `company_name` */
  variables: string[];
}

export const STARTER_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
