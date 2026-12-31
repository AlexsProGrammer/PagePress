// The six complete pages, each a list of sections

import { SECTIONS } from './sections.js';
import type { Spec } from './build.js';

export interface PageStarter {
  id: string;
  name: string;
  description: string;
  category: string;
  sections: string[];
}

export const PAGES: PageStarter[] = [
  { id: 'company', name: 'Company', category: 'company', description: 'Introduction, services, numbers, team and contact', sections: ['hero-split', 'features', 'about', 'numbers', 'team', 'testimonials', 'contact-details', 'footer'] },
  { id: 'landing', name: 'Landing page', category: 'landing', description: 'One offer with prices and questions', sections: ['hero-centered', 'features', 'steps', 'pricing', 'testimonials', 'faq', 'call-to-action', 'footer'] },
  { id: 'portfolio', name: 'Portfolio', category: 'portfolio', description: 'Projects, pictures and skills', sections: ['hero-split', 'projects', 'gallery', 'skills', 'social', 'footer'] },
  { id: 'blog', name: 'Blog', category: 'blog', description: 'An introduction and the latest posts', sections: ['hero-centered', 'latest-posts', 'social', 'footer'] },
  { id: 'contact', name: 'Contact', category: 'contact', description: 'Form, details, map and questions', sections: ['contact-details', 'contact-form', 'map', 'faq', 'footer'] },
  { id: 'coming-soon', name: 'Coming soon', category: 'coming soon', description: 'A short note until the site is ready', sections: ['coming-soon-note', 'social'] },
];

export function pageSections(page: PageStarter): Spec[] {
  return page.sections.map((id) => SECTIONS.find((s) => s.id === id)!.build());
}
