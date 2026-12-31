// The sections of the starter layouts. Texts and pictures are made up for PagePress; colours and
// fonts come from the theme. {{company_name}} and the like are asked for when inserting

import { button, card, centered, el, grid, heading, picture, row, section, shaded, text, tint, type Spec } from './build.js';

export interface SectionStarter {
  id: string;
  name: string;
  description: string;
  category: string;
  build: () => Spec;
}

const feature = (icon: string, title: string, body: string) => el('IconBox', { iconName: icon, heading: title, text: body });

const person = (image: string, name: string, role: string) => card([
  picture(image, `Portrait of ${name}`, { width: 160 }),
  heading(3, name),
  text(role),
], { alignItems: 'center' });

const quote = (words: string, who: string) => card([text(`“${words}”`), text(who, { fontWeight: 'semibold' })]);

const plan = (name: string, price: string, points: string[], highlight = false) => card([
  heading(3, name, { textAlign: 'center' }),
  heading(4, price, { textAlign: 'center' }),
  el('List', { items: points, htmlContent: `<ul>${points.map((p) => `<li>${p}</li>`).join('')}</ul>` }),
  button('Choose this', 'mailto:{{email}}', { fullWidth: true, variant: highlight ? 'primary' : 'outline' }),
], highlight ? { borderWidth: 3, borderColor: 'var(--pp-color-primary)' } : {});

const question = (title: string, answer: string) => el('AccordionItem', { title }, [text(answer)]);

const contactForm = () => el('Form', {}, [
  el('FormText', { label: 'Name', name: 'name', required: true }),
  el('FormEmail', { label: 'Email', name: 'email', required: true }),
  el('FormTextarea', { label: 'Message', name: 'message', required: true }),
  el('FormConsent', { label: 'I agree that my message is stored to answer it', name: 'consent' }),
  el('FormSubmit', { buttonLabel: 'Send message' }),
]);

export const SECTIONS: SectionStarter[] = [
  { id: 'hero-centered', name: 'Centered opening', category: 'hero', description: 'A headline, a sentence and two buttons', build: () =>
    section([...centered(1, 'Welcome to {{company_name}}', 'We plan, build and look after things that last. Tell us what you have in mind.'), row([button('Get in touch', 'mailto:{{email}}'), button('See what we do', '#services', { variant: 'outline' })])], { backgroundColor: tint('primary', 10), padding: '96px' }) },
  { id: 'hero-split', name: 'Opening with picture', category: 'hero', description: 'Text on the left, picture on the right', build: () =>
    section([grid(2, [
      el('Container', { padding: 0, gap: 16, minHeight: 0, justifyContent: 'center' }, [heading(1, 'Good work, close by'), text('{{company_name}} helps you from the first idea to the finished result.'), button('Call {{phone}}', 'tel:{{phone}}')]),
      picture('landscape', 'Hills under a bright sun', { borderRadius: 12 }),
    ])]) },
  { id: 'features', name: 'Three strengths', category: 'features', description: 'Three boxes with icons', build: () =>
    section([...centered(2, 'Why people choose us'), grid(3, [
      feature('Clock', 'On time', 'We agree on dates and keep them.'),
      feature('ShieldCheck', 'Reliable', 'One contact person from start to end.'),
      feature('Sparkles', 'Careful', 'We finish the details others skip.'),
    ])], { metadata: { elementId: 'services' } }) },
  { id: 'services', name: 'Services', category: 'features', description: 'Four services in boxes', build: () =>
    shaded([...centered(2, 'What we do'), grid(2, [
      card([heading(3, 'Advice'), text('We listen first and then suggest what fits your budget.')]),
      card([heading(3, 'Planning'), text('A clear plan with costs and dates before anything starts.')]),
      card([heading(3, 'Making'), text('Careful work, with news from us as it goes on.')]),
      card([heading(3, 'Care'), text('We stay reachable after the work is done.')]),
    ])]) },
  { id: 'about', name: 'About us', category: 'content', description: 'A picture beside the story', build: () =>
    section([grid(2, [
      picture('shapes-warm', 'Overlapping warm shapes', { borderRadius: 12 }),
      el('Container', { padding: 0, gap: 16, minHeight: 0, justifyContent: 'center' }, [heading(2, 'About {{company_name}}'), text('We are a small team that likes clear words and solid results. Visit us at {{address}} or write to us.'), button('Write to us', 'mailto:{{email}}', { variant: 'outline' })]),
    ])]) },
  { id: 'numbers', name: 'Numbers', category: 'content', description: 'Counters in a row', build: () =>
    shaded([grid(3, [
      el('Counter', { value: 12, suffix: '+', label: 'years of experience' }),
      el('Counter', { value: 340, label: 'finished projects' }),
      el('Counter', { value: 98, suffix: '%', label: 'would ask us again' }),
    ])]) },
  { id: 'steps', name: 'How it works', category: 'content', description: 'Three numbered steps', build: () =>
    section([...centered(2, 'How we work together'), grid(3, [
      card([heading(3, '1. Talk'), text('You describe what you need. We ask questions.')]),
      card([heading(3, '2. Plan'), text('You get an offer with a price and a date.')]),
      card([heading(3, '3. Done'), text('We do the work and show you the result.')]),
    ])]) },
  { id: 'skills', name: 'Skills', category: 'content', description: 'Progress bars', build: () =>
    section([heading(2, 'What we are good at'), el('ProgressBar', { label: 'Design', value: 90 }), el('ProgressBar', { label: 'Planning', value: 80 }), el('ProgressBar', { label: 'Writing', value: 65 })]) },
  { id: 'pricing', name: 'Price table', category: 'pricing', description: 'Three plans side by side', build: () =>
    section([...centered(2, 'Plans and prices', 'Change them to what you offer.'), grid(3, [
      plan('Small', '€ 49', ['One hour of advice', 'Answer within a week']),
      plan('Medium', '€ 149', ['A full day', 'Answer within two days', 'Written summary'], true),
      plan('Large', '€ 399', ['Three days', 'Answer the same day', 'Written summary', 'A follow-up visit']),
    ])]) },
  { id: 'testimonials', name: 'Testimonials', category: 'testimonials', description: 'What customers say', build: () =>
    shaded([...centered(2, 'What our customers say'), grid(3, [
      quote('They explained every step and there were no surprises.', 'Mara K., shop owner'),
      quote('Friendly, quick and the result looks great.', 'Jonas P., club treasurer'),
      quote('We will come back with the next project.', 'Sevda A., homeowner'),
    ])]) },
  { id: 'team', name: 'Team', category: 'content', description: 'Three people with portraits', build: () =>
    section([...centered(2, 'The people behind it'), grid(3, [
      person('person-one', 'Alex Winter', 'Planning'),
      person('person-two', 'Kim Berger', 'Design'),
      person('person-three', 'Noor Haas', 'Customer care'),
    ])]) },
  { id: 'gallery', name: 'Gallery', category: 'gallery', description: 'Pictures that open large', build: () =>
    section([...centered(2, 'Recent work'), el('Gallery', { columns: 3, columnsMobile: 1 }, [
      picture('landscape', 'Blue hills'), picture('evening', 'Evening hills'), picture('meadow', 'A green meadow'),
      picture('shapes-blue', 'Blue shapes'), picture('shapes-warm', 'Warm shapes'), picture('shapes-green', 'Green shapes'),
    ])]) },
  { id: 'projects', name: 'Projects', category: 'gallery', description: 'Three projects with a short text', build: () =>
    section([...centered(2, 'Selected projects'), grid(3, [
      card([picture('shapes-blue', 'Blue shapes'), heading(3, 'Harbour identity'), text('A new look for a local sailing school.')]),
      card([picture('shapes-green', 'Green shapes'), heading(3, 'Garden guide'), text('A small printed guide for a nursery.')]),
      card([picture('shapes-warm', 'Warm shapes'), heading(3, 'Bakery signs'), text('Signs and menus for a family bakery.')]),
    ])]) },
  { id: 'faq', name: 'Questions and answers', category: 'faq', description: 'An accordion with structured data', build: () =>
    section([...centered(2, 'Frequently asked questions'), el('Accordion', { faq: true, single: true }, [
      question('How soon can you start?', 'Usually within two to three weeks.'),
      question('What does it cost?', 'You get a fixed offer before we begin.'),
      question('Where do you work?', 'Around {{address}} and online.'),
    ])]) },
  { id: 'call-to-action', name: 'Call to action', category: 'cta', description: 'A coloured band with a button', build: () =>
    section([...centered(2, 'Ready when you are', 'A short call is enough to start.'), row([button('Call {{phone}}', 'tel:{{phone}}')])], { backgroundColor: tint('accent', 14) }) },
  { id: 'contact-details', name: 'Contact details', category: 'contact', description: 'Phone, email and address', build: () =>
    section([...centered(2, 'How to reach us'), grid(3, [
      feature('Phone', 'Phone', '{{phone}}'), feature('Mail', 'Email', '{{email}}'), feature('MapPin', 'Visit', '{{address}}'),
    ])]) },
  { id: 'contact-form', name: 'Contact form', category: 'contact', description: 'Name, email, message and consent', build: () =>
    section([...centered(2, 'Send us a message'), contactForm()]) },
  { id: 'map', name: 'Where to find us', category: 'contact', description: 'A map that loads on request', build: () =>
    section([...centered(2, 'Where to find us', '{{address}}'), el('Map', { title: 'our address' })]) },
  { id: 'social', name: 'Social links', category: 'other', description: 'Buttons to your profiles', build: () =>
    section([...centered(3, 'Follow {{company_name}}'), row([
      button('Photos', 'https://example.com', { variant: 'outline', iconBefore: 'Camera' }),
      button('Videos', 'https://example.com', { variant: 'outline', iconBefore: 'Play' }),
      button('News', 'https://example.com', { variant: 'outline', iconBefore: 'Rss' }),
    ])], { padding: '32px' }) },
  { id: 'latest-posts', name: 'Latest posts', category: 'content', description: 'The newest posts of the blog', build: () =>
    section([heading(2, 'From our blog'), el('QueryLoop', { type: 'post', limit: 6, columns: 3 }, [
      card([el('Heading', { level: 3, text: 'Title', htmlContent: 'Title', dynamicBindings: { text: { field: 'item.title' } } }), el('Text', { dynamicBindings: { text: { field: 'item.excerpt' } } })]),
      el('NoResults', {}, [text('There are no posts yet.')]),
    ])]) },
  { id: 'coming-soon-note', name: 'Coming soon', category: 'hero', description: 'A short note for a site in the making', build: () =>
    section([...centered(1, '{{company_name}} is almost here', 'We are putting the last pieces together.'), el('ProgressBar', { label: 'Progress', value: 80 }), row([button('Tell me when it opens', 'mailto:{{email}}')])], { padding: '120px', backgroundColor: tint('primary', 10) }) },
  { id: 'footer', name: 'Footer', category: 'footer', description: 'Name and contact in a row', build: () =>
    section([el('Divider'), text('{{company_name}} · {{address}} · {{phone}} · {{email}}', { textAlign: 'center' })], { padding: '24px' }) },
];
