# PagePress Audit

Date: 2026-12-30. Version 0.0.19, commit `eb3236c`.

This audit covers three things: what is wrong in the current code (Part 1), what is missing compared to the plan and the vision (Part 2), and what the admin and builder need to be pleasant to use (Part 3). No code was changed.

**How to read the evidence tags**

- **[tested]**: I ran it in a separate copy of the repo (API, renderer or a real browser) and saw it happen.
- **[code]**: found by reading the source, not reproduced. Very likely, but check it before you spend a day on it.

Not covered: Docker images were not built, there was no load test, and only headless Chromium was used.

---

## Summary

PagePress has a solid base: a sensible stack, a real builder canvas, sessions, roles, templates, media and a public renderer. The problem is that many features stop halfway. The UI exists and the plan says "Complete", but the last connection to the database, the canvas or the public page is missing.

The six things that matter most:

1. **Roles do nothing for content.** A "viewer" can create, edit, publish and delete pages, and change the theme. With a script in a page, a viewer can act as the owner. (C1, C2)
2. **An admin can take over or delete the owner account.** Deleting the owner also deletes all pages the owner created, including the homepage. (C3)
3. **The builder loses work.** Paste ignores what you copied and damages the page, cut loses the element, and autosave can show "Saved" without saving your last edits. (C4, H5)
4. **The public page does not look like the builder.** Videos, icons, spacing, theme colours and fonts are wrong or missing. (C5)
5. **The Settings page cannot save.** The button does nothing and shows no error. (H1)
6. **It cannot be released yet.** The admin build fails, the Docker setup is wired to wrong paths, and visitors are blocked after 100 requests per minute, images included. (H2, H3, H4)

**Main advice:** do not start the plugin system yet. First give every block one shared definition that both the builder and the public site use (see 2.3). That fixes the whole class of "looks different in public" bugs, and it is also exactly what plugins need in order to add their own blocks.

### Recommended order of work

| Step | Goal | Items |
|---|---|---|
| 1 | Stop data loss and close the security holes | C1–C4, H5–H9 |
| 2 | Make what exists really work | C5, H1, H10–H15 |
| 3 | Make it releasable | H2–H4, H16, H17, dependency updates, CI |
| 4 | Drafts, revisions and real migrations | H8, H18, M1 |
| 5 | New admin shell and builder UX | Part 3 |
| 6 | Shared block registry, then hooks and plugin loader | 2.3 |
| 7 | Script manager | 2.4 |
| 8 | Content types, query loop, forms, menus | 2.5 |
| 9 | Shop, built as the first real plugin | 2.6 |
| 10 | Front-end accounts and app features | 2.7 |

---

# Part 1: Current code

## 1.1 Critical

### C1. Permissions are stored but never checked [tested]

All routes in `pages.ts`, `media.ts`, `templates.ts`, `section-templates.ts`, `global-elements.ts` and `theme.ts` only use `requireAuth`. A user with the role "viewer" could:

- create and publish a page (201)
- edit the owner's homepage (200)
- overwrite the global theme (200)
- upload files (201)

The permission matrix on the Roles page has no effect anywhere. Custom roles also cannot be assigned: `roleId` is never set, and the Users page only accepts admin, editor and viewer. The permission names do not match either: the UI uses `media.upload` and `pages.publish`, while the seed in `apps/api/src/lib/db.ts` uses `media.create`.

**Fix:** one `requirePermission('pages.update')` middleware on every route, one shared list of permission names in `packages/types`, and custom roles assignable to users. Add tests that call every write route as a viewer.

### C2. Any user can run scripts as the owner [tested]

The public site and the admin share one origin and one cookie. I created a page as a viewer with a script in a Code Block. When the owner opened that page, the script called the owner-only users API and got a successful answer. In the same way it could create an admin account.

Ways to inject code, all in `apps/api/src/lib/renderer.ts`:

| Way in | Status |
|---|---|
| Code Block: `sanitizeHtml` is configured to allow everything (`:274-292`) | [tested] |
| `htmlTag` is written into the page unescaped (`:83`) | [tested] |
| Attribute filter only blocks names starting with lowercase `on`, so `OnClick` and ` onclick` pass (`:351`) | [tested] |
| `javascript:` links on buttons | [tested] |
| Custom CSS containing `</style><script>` | [tested] |
| SVG uploads keep their scripts and are served as SVG | [tested] |
| Page settings: head and body JavaScript, open to every logged-in user | [code] |

**Fix:** custom code is a wanted feature, so do not remove it. Do what WordPress does with `unfiltered_html`: add a permission such as `code.write`, and clean everything on the server for users who don't have it. Always validate tag names, attribute names and URL schemes. Sanitise SVGs, or serve them as downloads. For stronger protection, allow the admin to run on its own subdomain.

### C3. An admin can take over or delete the owner [tested]

`apps/api/src/routes/users.ts:182-275` does not protect `super_admin`. A normal admin could set a new password for the owner and log in as the owner, and could also delete the owner.

User deletion cascades to content. After deleting the owner, the homepage was gone and `/` returned 404. The same happens when an employee leaves and their account is deleted.

**Fix:** only a super admin may change a super admin, and the last one can never be deleted or demoted. When deleting a user, ask who takes over their content, and change the foreign keys from cascade to "set null" or "restrict".

### C4. Copy, cut and paste damage pages [tested]

`BuilderContext.tsx:138-177` and `ContextMenu.tsx:93-115`. Paste does not read the clipboard. It inserts the *currently selected* element again, with the same internal IDs.

| Action | Result |
|---|---|
| Copy a heading, select a button, paste | The button is added again. The saved page lists the same button ID twice |
| Cut a button, select a heading, paste | The button is lost for good, and the heading ID is listed twice |
| Copy a section, paste with it still selected | "Failed to paste element" |

A page saved this way is corrupt: two entries point to the same element, so editing or deleting one affects both.

**Fix:** store the full element tree in the clipboard, and create fresh IDs on paste. "Duplicate" already creates fresh IDs, so build on that function. Also validate the tree on the server when saving (unique IDs, no loops, every child exists), and write a small repair script for pages that are already damaged. Loops matter: the renderer has no protection and crashes on them [tested].

### C5. The public page differs from the builder [tested]

I rendered the real default settings of each block through the public renderer:

| Block | Builder | Public page |
|---|---|---|
| Video | Shows the video | "No video set" (renderer reads `src`, block stores `url`) |
| Icon | Shows the chosen icon | Always a circle |
| Icon Box | Icon, title, description | Circle, title, no description |
| Section, Row, Column | Correct spacing | Invalid CSS such as `padding: 40pxpx`, so no spacing, and children end up side by side |
| Spacer | 40px high | No height (`40pxpx`) |
| Divider | Line | Invalid CSS (`100%%`, `1pxpx`), no line |
| Heading | Colour, weight, alignment | Lost as soon as the builder has set a font size, which happens on load |
| Heading after text editing | Normal | `<h2><p>…</p></h2>`, which is invalid HTML |
| Code Block | JavaScript tab | JavaScript never output |
| Default homepage | - | `<hNaN>` tag, because `level` is stored as `'h1'` instead of `1` |

The global theme (colours, fonts, typography, breakpoints) is never used on the public site, and web fonts are never loaded.

**Cause:** the same block is written twice, once in React for the builder and once as string templates in the API, plus two copies of the style generator. They have drifted apart.

**Fix:** one definition per block used by both sides (see 2.3). As a quick repair before that: fix `legacyPropsToInlineStyle` in `style-generator.ts:683-811` (doubled units) and the wrong property names. Add a test that renders the defaults of every block and fails on `pxpx`, `%%`, `NaN` and `undefined`.

---

## 1.2 High

### Things users will hit immediately

**H1. The Settings page cannot save [tested].** Clicking "Save Settings" sends no request and shows no error. The form and the API use different field names (`siteName` vs `siteTitle`, `seo`/`social`/`analytics` vs flat fields), so hidden validation fails. Even when the form's data is sent directly, the API drops the unknown fields and reports success. The API also rejects `/uploads/logo.png` as a logo, although that is the natural value. *Fix:* one shared schema in `packages/types` for the form and the API.

**H2. The admin release build fails [tested].** `pnpm build` stops with 25 TypeScript errors. At least two are real bugs (H12, H13), so do not just silence them. `pnpm lint` fails in the API because ESLint is not installed there, and reports 57 errors in the admin.

**H3. Visitors are blocked after 100 requests per minute [tested].** The rate limit in `index.ts:141` covers everything, including public pages and images. After 60 image loads and 39 page views, the site answered with error 429. One page with a gallery can use this up in a few clicks. Behind a proxy without `TRUST_PROXY`, all visitors share a single limit. *Fix:* no limit on public pages and uploads, a normal limit on the API, and a strict one on login.

**H4. The production security header blocks your own features [tested header, effect from code].** In production the default policy only allows scripts and images from the same site. That blocks inline custom JavaScript, YouTube and Vimeo videos, Google Analytics, external images, and the Monaco editor, which loads from `cdn.jsdelivr.net` [tested]. In development the policy is off, so you would only notice after going live. *Fix:* separate policies for admin and public, with the public one configurable. Bundle Monaco locally.

### Data loss and going live by accident

**H5. Autosave loses edits and still says "Saved" [tested].** Two 30-second timers run one after the other. The first takes a snapshot, the second sends it to the server. An edit made between the two is not in the snapshot. In my test I typed one word at 1 second and another at 42 seconds. At 74 seconds the builder showed "Saved", but the second word was not in the database. If you close the tab then, it is gone, without a warning. See `usePageBuilder.ts:97-120` and `AutoSaveHandler` in `Builder.tsx`. *Fix:* one timer of 2 to 3 seconds after the last change that reads the current content when it saves, and only mark the page as saved if nothing changed in the meantime.

**H6. Unfinished work goes live [tested].** There is only one copy of a page. Switching the breakpoint or clicking Preview saves straight to the published page: I typed a word, clicked Preview, and it was on the live page. *Fix:* separate draft and published versions, with an explicit Publish button (see H18).

**H7. "Edit" in the page list can overwrite builder work [code].** The dialog in `Pages.tsx:208-224` sends the whole page content back from the list as it was when loaded. If the page was changed in the builder since, that work is lost. Invalid JSON is ignored silently. *Fix:* only send title, slug and status.

**H8. Two people or two tabs overwrite each other [code].** Saves have no version check. *Fix:* send the last known version, answer 409 on conflict, and show a dialog.

**H9. You are logged out after 24 hours, even while working [code].** The server extends the session but never renews the cookie. In the builder, unsaved work is lost. *Fix:* renew the cookie, and on 401 show a login dialog on top of the builder instead of redirecting.

### Marked complete, but not working

**H10. Factory reset does nothing [tested].** `settings.ts:264` answers "App has been reset to fresh state" without deleting anything. In addition [code]: "Reset media" leaves all files on disk, "Reset pages" also deletes templates, and resets are not written to the activity log.

**H11. Attributes, element ID and classes from the inspector have no effect [tested].** Two inspector tabs write to `elementMetadata`, while the canvas and the renderer read `metadata`.

**H12. Section templates cannot be saved [tested].** Without a description, the API answers with an error. Even with one, only the outer element is stored and its children are lost [code]. Inserting such a template points to children that don't exist (`LeftSidebar.tsx:487`).

**H13. Global elements are not global [tested].** "Mark as Global" reports success, but the link is not stored: `ContextMenu.tsx:217` reads `result.id`, while the API returns `globalElement.id`. No code exists that updates other copies.

**H14. Dynamic data and visibility conditions do nothing [tested for text, code for conditions].** You can set them in the inspector, but neither the canvas nor the public page applies them. Someone who hides content with "logged-in users only" would be publishing it to everyone.

**H15. Reusable CSS classes only exist in your browser [code].** They are stored in localStorage, never in the database, and never applied to the canvas or the public page.

### Operations and security

**H16. The Docker setup cannot work as written [code].** The health check calls `/health` instead of `/pp-admin/api/health`, so the admin container never starts. Nginx forwards `/api/` instead of `/pp-admin/api/`, and does not forward public pages or uploads. Uploads are stored outside the mounted volume. The admin build would also stop on H2.

**H17. Outdated packages with known vulnerabilities [tested].** `pnpm audit --prod` reports 1 critical, 55 high, 59 moderate and 11 low. The critical one (`cross-spawn`) only concerns Windows. Update these direct dependencies first: `fastify`, `@fastify/static`, `@fastify/multipart`, `react-router-dom`, `drizzle-orm`, `dompurify`, `sanitize-html`, and the TipTap packages. `@fastify/static` needs a major version update.

**H18. No revisions, no undo after saving, no backup [code].** Together with C4 and H5, a damaged page cannot be recovered. *Fix:* a `page_revisions` table, a restore button, and a backup command.

**H19. Login weaknesses:**

- Existing users can be detected by timing: about 250 ms versus 3 ms [tested].
- Five wrong passwords lock an account, even for the right password, so anyone can lock out the owner [tested].
- Changing a password does not end existing sessions [tested].
- On a fresh server, whoever opens it first becomes the owner [code]. Print a setup token in the server log and ask for it.
- Invite tokens and session IDs are stored in plain text [code]. Store hashes.

---

## 1.3 Medium

**Database**

- **M1. No real migrations [code].** Changes run as `ALTER TABLE … .catch(() => {})`, which hides every error. If a check on the `invites` table fails for any reason, the table is dropped (`db.ts:256-261`). Use Drizzle migrations with a version table. This has to be done before the plugin system, because plugins will bring their own tables.
- **M2.** `packages/db` contains an old, partial copy of the schema. Keep one. [code]
- **M3.** List endpoints return the full content of every page [tested], and counts load all IDs. Select only the needed columns and use `count()`.
- **M4.** Changing the homepage and similar multi-step writes are not in a transaction. [code]
- **M5.** The site name is encoded twice and is stored as `"\"Acme Site\""`, quotes included. [tested]

**API**

- **M6.** Filtering for drafts shows published pages: `?published=false` is read as true (`pages.ts:50`) [tested]. The same mistake makes `TRUST_PROXY=false` mean true (`env.ts`) [code].
- **M7.** Pages over 1 MB cannot be saved (error 413). [tested]
- **M8.** Custom page JavaScript is passed through a CSS cleaner that removes text such as `@import` and `javascript:`, and so breaks valid code (`renderer.ts:607,614`). [code]
- **M9.** The media type filter does not work (the UI sends `type`, the API reads `mimeType`), and totals ignore the filter. Alt text from the upload is dropped. [code]
- **M10.** Media URLs are stored with the full domain [tested], so images break when the domain or port changes. Store relative paths.
- **M11.** Images are served as uploaded: no resizing, no WebP, no `srcset`. Deleting does not check whether an image is in use. [code]
- **M12.** Emails are case-sensitive at login. [tested]
- **M13.** The activity log only covers users, roles, invites and login. Pages, media, templates, settings and theme are missing. [code]
- **M14.** Secrets fall back to `Math.random()` at each start. Production should refuse to start without real ones. [code]
- **M15.** The health endpoint shows version and memory usage to everyone. [code]
- **M16.** CORS in production is fixed to `http://localhost:5173`. [code]

**Public site**

- **M17.** No compression, no ETag, no cache headers [tested]. Rendering itself is fast (2.5 ms per page), so caching can wait, but compression should not.
- **M18.** Posts have no public URL and are missing from the sitemap. Nested URLs such as `/blog/post` return JSON instead of the 404 page (JSON part tested). `/home` and `/` show the same page. No redirect when a slug changes. [code]
- **M19.** Settings such as logo, Analytics ID, social links and primary colour are never used on the site. [code]

**Builder**

- **M20.** The builder is one 1.47 MB file (408 kB compressed). The largest part is the complete Lucide icon set, which `IconPicker.tsx` imports as a whole, followed by the own code and TipTap. [tested]
- **M21.** A margin or padding of 0 cannot be set, and values like "none" cannot override another breakpoint. [code]
- **M22.** Three different definitions of breakpoints and two default themes exist. The current breakpoint is held in two stores that can disagree. [code]
- **M23.** Renamed elements and elements with custom CSS keep the same HTML ID when duplicated. [code]
- **M24.** Ctrl+S inside an input field opens the browser's save dialog. [code]
- **M25.** "Cancel" while editing a heading does not restore the old text. [code]
- **M26.** Unknown blocks disappear silently on the public page [tested]. This will matter when a plugin is switched off. Show a placeholder in the builder, and log it.

**Quality**

- **M27.** 24 tests exist and pass, but they cover only passwords, errors and slugs. No tests for routes, permissions, renderer or builder. No CI. [tested]

---

## 1.4 Low

- `reset-pagepress.sh` kills every running Vite process on the machine, not only PagePress, and deletes the lockfile and the wrong `data/` folder. `kill_apps.sh` uses `sudo kill -9` on whatever uses the ports.
- `LICENSE` is GPL v3, but `package.json` says MIT. Decide now: it determines how plugins may be licensed and sold.
- Your local `node_modules` are out of date (`react-error-boundary` is missing in the admin). Run `pnpm install`.
- Three `package-lock.json` files are left over from npm, although the project uses pnpm.
- Version numbers differ: the login page says v0.0.3, the server log v0.0.18, and the package 0.0.19.
- The README roadmap shows all phases as open, and `localhost:5173` leads to the public site instead of the admin.
- Unused imports and `apps/admin/src/App.css` can be removed. The plan still lists `window.__builderSave` as open, but it is already gone.

---

# Part 2: Features

## 2.1 Plan status, corrected

`Plan.md` marks several phases as complete that are not. Real status:

| Phase | Plan says | Really | What is missing |
|---|---|---|---|
| 1 Foundation | Complete | Mostly | Migrations (M1), working Docker (H16) |
| 2 Auth | Complete | Partial | C1, C3, H9, H19 |
| 3 Dashboard, CMS | Mostly | Partial | Draft filter, media filter, alt text |
| 4A Builder fixes | Complete | **Broken** | Copy, cut, paste (C4), autosave (H5) |
| 4B Builder UX | Complete | Mostly | See Part 3 |
| 5 Components | **Not started** | Mostly done | Only Video Popup is missing |
| 6 Styling | Complete | Partial | Zero values, grid, background video, public output |
| 7 Responsive | Partial | Partial | "Hide on breakpoint" is ticked, but I found no code for it |
| 8 Rich text, code | Complete | Partial | Attributes (H11), Code Block JavaScript |
| 9 Advanced components | Not started | Not started | Everything |
| 10 Templates | Complete | **Broken** | H12, H13, starter templates, template variables |
| 11 Dynamic data | Complete | **UI only** | H14, custom fields, query loop |
| 12 Public renderer | Complete | **Broken** | C5, theme, fonts, posts |
| 13 Quality of life | Complete | Partial | Settings (H1), roles (C1), password reset, email sending |
| 13.1 Resets | Complete | Partial | H10 |
| 14 Plugins | Not started | Not started | Everything |
| 15 Production | Not started | Not started | Everything |

One item is better than the plan says: "Unsaved Warning" is open in the plan, but the builder already has it.

## 2.2 Missing for the vision, and partly not in the plan

| Area | Exists today | Missing | In plan? |
|---|---|---|---|
| Blocks | 17 basic blocks | Accordion, tabs, modal, slider, gallery, grid, menu, forms, pricing, search | Yes (9) |
| Templates | Header, footer, 404 | Archive, single post, conditions ("use for all products") | No |
| Content types | Page and post | Own types, custom fields, categories, relations | "Future" |
| Query loop | - | Lists of any content, filters, pagination | "Future" |
| Menus | - | Menu manager and menu block | Block only |
| Forms | - | Builder, saved entries, email, spam protection | Blocks only |
| Scripts | Code per page | Script manager (2.4) | No |
| Plugins | - | Hooks, loader, API, settings, updates (2.3) | Partly (14) |
| Shop | - | Everything (2.6) | No |
| Web apps | - | Visitor accounts, protected pages, app data (2.7) | No |
| Publishing | Published yes/no | Drafts, revisions, scheduling, preview link, trash | No |
| SEO | Title, description, robots, sitemap | Redirects, structured data | No |
| Email | - | Sending at all: invites, reset, orders, forms | Partly (13) |
| Languages | - | Multi-language content, translated admin | No |
| Automation | - | API keys, webhooks, scheduled tasks | No |
| Moving sites | - | Export, import, backup, WordPress import | Backup only |

## 2.3 Plugin system: how I would build it

Phase 14 in the plan is too small for your goal. It suggests `mitt`, a simple event library. With `mitt`, a plugin can *hear* that a page was saved, but it cannot change the data, stop the save, run in a set order, or be waited for. WordPress has two kinds of hooks for that reason, and you need both:

- **Actions:** "something happened, react to it."
- **Filters:** "here is a value, change it and hand it back."

A small own implementation (roughly 150 lines) with priorities, async support and full TypeScript types is the better choice.

```ts
export default definePlugin({
  id: 'reviews',
  version: '1.0.0',
  requires: { pagepress: '^1.0.0', plugins: { shop: '^1.0.0' } },
  permissions: ['content.read', 'content.write'],

  setup(pp) {
    pp.actions.on('page.published', async ({ page }) => { /* … */ });
    pp.filters.on('page.html', (html, { page }) => html, { priority: 20 });

    // Hook into another plugin
    pp.filters.on('shop.product.price', (price, { product }) => price * 0.9);

    // Offer own hooks to others
    pp.hooks.define('reviews.beforeSave');

    pp.blocks.register(ReviewsBlock);
    pp.admin.addPage({ path: 'reviews', label: 'Reviews', icon: 'star' });
    pp.settings.register(reviewSettingsSchema);
    pp.routes.register(reviewRoutes);
  },
});
```

**Step 1: one definition per block.** This comes first, and it also fixes C5.

```ts
defineBlock({
  name: 'reviews/list',
  label: 'Reviews', icon: 'star', category: 'content',
  schema: z.object({ limit: z.number().default(5) }),   // defaults and validation
  controls: { limit: { type: 'number', label: 'Number of reviews' } }, // builds the inspector
  load: async (props, ctx) => ({ /* data from the server */ }),
  View: ({ props, data }) => <ul>…</ul>,                // used by builder AND public site
});
```

The builder wraps `View` with drag and select. The public site renders the same `View` to HTML on the server with React. Move the 17 existing blocks to this format. If the core blocks use the same API as plugins, you know the API is good enough.

**Step 2: the parts of the system**

| Part | What it does |
|---|---|
| Lifecycle | Install, activate, deactivate, update, uninstall, each with a hook |
| Dependencies | Load order from `requires`, clear message when something is missing |
| Data | Own tables with a prefix, own migrations, choice to keep data on uninstall |
| Settings | From a schema, with an automatic form |
| Safety | A crashing plugin is switched off and reported, the site stays up |
| Safe mode | A start option or URL that loads PagePress without plugins and scripts |
| Dev experience | `pnpm create pagepress-plugin`, reload on change, a list of all hooks and who uses them |

**First hooks to offer:** `page.beforeSave`, `page.saved`, `page.published`, `page.deleted`, `page.html`, `page.head`, `block.props`, `block.html`, `content.query`, `media.uploaded`, `user.created`, `user.login`, `settings.updated`, `email.send`, `admin.menu`, `route.request`.

**One honest limit:** plugins running inside the server can do everything the server can, just like in WordPress. The permission list informs the user, it is not real protection. State this openly, and only load plugins that a super admin has installed.

## 2.4 Script manager

Today you can add code per page, in a Code Block, or in fields that are never saved (H1). What is needed is one place for all custom code:

- A list of scripts and styles with name, on/off switch, and type (JavaScript, CSS, HTML, or a server hook)
- Position: head, start of body, end of body
- Where it runs: whole site, certain pages, templates, content types, or logged-in users
- Loading: normal, `defer`, `async`, or only after cookie consent
- External files by URL, and order by drag and drop
- Full-screen editor with autocomplete, search, formatting and error markers
- History with restore, and "Test" that runs the script only for you
- Safe mode, so a broken script can never lock you out

Server hooks written directly in the admin are the equivalent of `functions.php`. They are powerful and dangerous. Allow them only for super admins, and offer a setting to disable them on client sites.

## 2.5 Content model

This is the base for the shop, blogs, portfolios and apps. Without it, every plugin has to invent its own data storage.

- **Content types** created in the admin, for example Product, Project or Job
- **Fields:** text, rich text, number, date, image, gallery, select, relation, repeater
- **Categories and tags** per type
- **Templates per type** for the single view and the list
- **Query loop block:** choose type, filter, sorting and number, then design one item visually
- **Dynamic data** in every block field, applied by the server

Visibility conditions must also be decided on the server. If hidden content is only hidden in the browser, everyone can still read it.

## 2.6 Shop

Build the shop as a plugin. If the shop cannot be built with your own plugin API, the API is not finished. Suggested stages:

1. Products with variants, stock and images, product list and detail pages
2. Cart, checkout, orders, emails, one payment provider (Stripe)
3. Tax, shipping, coupons, invoices, refunds
4. Customer accounts, more payment methods

Rules to follow from the start: store money as whole cents, take prices only from the server, reduce stock inside a transaction, and handle repeated payment webhooks safely. Since you will likely sell in the EU, plan early for VAT, legal texts and cookie consent.

SQLite is fine for normal company sites and small to medium shops. If you later need several servers at once, you will need Postgres, so keep database queries in one layer and avoid SQLite-only tricks.

## 2.7 Web apps

- Visitor accounts, **separate from admin users**, with registration, login, password reset and profile
- Protected pages and content by login or role
- Forms that create and edit content entries
- Tables, detail views and dashboards for the user's own data
- Rules per content type: who may read, create, change and delete
- API access and webhooks

---

# Part 3: UI/UX

## 3.1 What is wrong today

**First contact**

- On a fresh install, nothing leads to `/setup`. The login page offers "Create one", although registration is closed. [code]
- A failed login clears the form. [tested]
- The dashboard says "Coming Soon: The visual page builder is in development" and shows server memory in the most prominent place. [tested]

**Finding and doing things**

- Emoji as icons, the role is shown as "Super_admin", and the menu is a flat list. [tested]
- The sidebar has a fixed width. On a phone, it covers two thirds of the screen and the content is cut off. [tested]
- No "View site", no global search, no dark mode switch. [code]
- To open the builder, you need a small "…" menu in the page list. Clicking the title should do it.
- No bulk actions, and only one file per upload. [code]
- Errors appear as a red card in some places and as a toast in others. [code]
- Resetting all data takes one click to confirm, without typing a name and without a backup. [code]

**Builder**

- Blocks can only be dragged, not added by click or keyboard.
- The structure tree exists twice, on the left and on the right.
- The inspector has eleven icons without labels, so you have to try each one.
- The code editor is a small box in the sidebar (about 290 × 250 px).
- There is a "Save" button, but no "Publish" and no "View page".
- After "Back" you always land on Pages, even if you came from Templates.
- Empty containers give no hint about what to do next.
- An unstyled button looks like plain text on the canvas.

## 3.2 New admin structure

```
┌──────────────────────────────────────────────────────────────┐
│ PagePress  My Site ↗        Search or run… Ctrl+K     + New  │
├───────────────┬──────────────────────────────────────────────┤
│ Home          │                                              │
│               │                                              │
│ CONTENT       │                                              │
│  Pages        │                                              │
│  Posts        │   Page content                               │
│  Media        │                                              │
│  Forms        │                                              │
│               │                                              │
│ DESIGN        │                                              │
│  Templates    │                                              │
│  Theme        │                                              │
│  Menus        │                                              │
│               │                                              │
│ EXTEND        │                                              │
│  Plugins      │                                              │
│  Scripts      │                                              │
│               │                                              │
│ Settings      │                                              │
│ Users         │                                              │
└───────────────┴──────────────────────────────────────────────┘
```

- Lucide icons (already installed), a collapsible sidebar, and a slide-in menu on phones
- Plugins add their entries to the matching group instead of piling up at the bottom
- Only show what the user may use
- **Ctrl+K** opens search: pages, settings, media and actions ("New page", "Clear cache")
- The dashboard shows recently edited pages, drafts, open tasks (no logo, no favicon, updates) and a setup checklist. Server data moves to Settings → System

## 3.3 New builder structure

```
┌───────────────────────────────────────────────────────────────────┐
│ ← Pages   About us  ● Draft saved   ↶ ↷  🖥 ▭ ▯   Preview  Publish │
├──────┬──────────────┬──────────────────────────┬──────────────────┤
│  +   │  Structure   │                          │  Heading   .title│
│  ☰   │  ▾ Section   │                          │ Content│Style│Adv│
│  ▤   │    Heading   │         Canvas           │                  │
│  { } │    Text      │                          │  Settings        │
└──────┴──────────────┴──────────────────────────┴──────────────────┘
```

- **Left:** a narrow bar that switches between Add, Structure, Templates and Code. One tree, not two
- **Right:** three labelled tabs, **Content, Style, Advanced**, with groups that fold and a search field for settings
- **Adding:** click, drag, or type `/` on the canvas. A "+" appears between elements
- **Empty page:** three choices: start from a section, a template or blank
- **Publishing:** autosave writes a draft, Publish makes it live, history shows older versions
- **Breakpoints:** a mark on every value that differs on this device, with one click to reset it
- **Classes first:** as in Bricks, you can style a class instead of a single element
- **Theme values:** colour and spacing fields offer the theme's values first
- **Shortcuts:** copy and paste between pages, copy only the style, and `?` for a list of all shortcuts

## 3.4 Code, scripts and plugins

- **Code editor:** a panel at the bottom, resizable, with tabs for HTML, CSS and JavaScript, and a button for full screen
- **Autocomplete** for theme variables, your classes and available hooks
- **Errors where they happen:** "Script 'Slider' failed on line 12" instead of a silent failure in the console
- **Plugins page:** cards with a switch, settings button, version and status. Before activating, show what the plugin adds: blocks, admin pages, database tables
- **Plugin crash:** show a message with "Deactivate" and "Details" instead of a white page

## 3.5 Rules for every screen

1. Every action gives feedback, and a failed save names the field.
2. Losing work is not possible: undo, trash, history, and a warning before leaving.
3. Dangerous actions need the name typed in, and offer a backup first.
4. Lists have search, filters, sorting, bulk actions, and a useful empty state.
5. Forms keep their input after an error, and long forms have a fixed save bar.
6. Loading shows placeholders of the final layout, not a spinner on a blank page.
7. Everything works by keyboard, with visible focus and labelled icons.
8. The admin works on a phone. The full builder may stay desktop only, but should say so.

---

# Definition of "done"

Much of the plan was ticked off when the UI existed. To prevent that, only tick an item when all of this is true:

- [ ] It is saved, and still there after a reload
- [ ] It works on the public page, not only in the builder
- [ ] The server checks the permission
- [ ] It shows a clear message when something fails
- [ ] An automated test covers it
- [ ] `pnpm build`, `pnpm lint` and `pnpm test` pass in CI
