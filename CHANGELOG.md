# Changelog

All notable changes to this project will be documented in this file.

## [v0.0.62] - 2027-01-01

### Several languages (Plan 43)
One database migration. The shop plugin is now 0.5.0 and brings no new migration; install it again to have it in German and in several languages. A site with one language keeps its addresses and content.

- [Feature] **Languages of the website:** more languages under Settings, with addresses such as `/en/about-us`. The main language has no prefix. A missing translation is hidden or shows the main language
- [Feature] **Translate** pages, entries, menus, templates, global elements and terms: a copy as a draft that keeps the design, with a note when the original has changed since
- [Feature] Language switch block, `hreflang` with `x-default`, `lang`, a sitemap and canonical address per language, dates, numbers and prices in the format of the language, and right-to-left languages
- [Feature] Fields of content types can be the same in all languages; stock and price of the shop always are
- [Feature] **Admin in German and English**, chosen per user under Profile. A test reports missing keys
- [Feature] **Plugin SDK:** `t`, `addTranslations` and `adminLanguage` for the admin part, `ctx.lang`, and the filters `text.translate` and `content.translate` for translations, also automatic ones
- [Limit] Messages of the server and of form rules are only partly translated. Changing the main language relabels the existing content. No plugin for automatic translation is included, only the interface

## [v0.0.61] - 2026-12-31

### API, webhooks, import and export (Plan 42)
One database migration. New permissions `api.manage` and `site.transfer`, which administrators have.

- [Feature] **Public API** under `/api/v1` for entries, pages, media, form messages and members, with filters, sorting, cursor paging, field selection, limits per key and one error format. OpenAPI file and documentation at `/api/v1/docs`
- [Feature] **API keys** with permissions, end date and last use. Shown once, only a hash is stored
- [Feature] **Webhooks:** Signed with HMAC and a time stamp, sent as jobs with repeats, with a list of deliveries and "Send again"
- [Feature] **Export and import** of a site or parts of it (also as template packages), with a report first and skip, replace or keep both for conflicts
- [Feature] **WordPress import** of posts, pages, categories, tags, menus, pictures and custom fields, with redirects from old addresses. It can be run again without duplicates
- [Feature] **Plugin SDK:** `api: true` offers a route in the public API
- [Security] Keys never exceed the rights of their creator and cannot manage users, roles, code or settings. Webhooks and downloads refuse private addresses, also after redirects and DNS changes. Imported files are checked like input of the builder
- [Limit] Site files hold no users, members, orders, messages, scripts, fonts or secrets. Bricks and Elementor pages keep headings, texts and pictures only

## [v0.0.60] - 2026-12-31

### Visitor accounts and simple apps (Plan 41)
One database migration. The shop plugin is now 0.4.0 and brings no new migration. **Accounts store personal data: name it in your privacy notice.** Registration is closed until you open it under Members.

- [Feature] **Accounts:** Registration that is open, by invitation or with approval, email confirmation, forgotten password, change of email, deletion of the own account, and extra profile fields
- [Feature] **Members in the admin:** List, invite, approve, block, groups, export and delete of all data of a person. New permissions `members.read` and `members.manage`
- [Feature] **Protected content:** "Who can see this" for pages, entries and files. Protected content is left out of search, sitemap and RSS, and conditions know the member
- [Feature] **Data rules per content type:** Who may see, create, change and delete, which fields members may write, and a limit per hour
- [Feature] **Blocks:** Login, registration, forgotten password, profile, logout, data table, entry details, entry form, edit and delete, number and chart. A query loop can show only the member's own entries
- [Feature] **Shop:** Customer area with orders, invoices and addresses. Earlier guest orders appear once the email address is confirmed
- [Feature] **Plugin SDK:** The member in blocks and routes, and hooks for export and deletion of a member
- [Security] Members have their own sessions and cookie, every change of theirs needs a CSRF token and comes from the site itself, and no member session opens the admin
- [Limit] A protected file gets a new address, so choose it again where it was used. Menus and breadcrumbs can still show the titles of protected pages. Orders are kept when an account is deleted

## [v0.0.59] - 2026-12-31

### Shop: tax, shipping, coupons and invoices (Plan 40)
No database migration of PagePress. The shop plugin is now 0.3.0 and brings its own migration. **Tax and invoice rules depend on your country and business: have the settings, rates, texts and invoices checked by a tax advisor before you sell.**

After the update, add your tax rates (Tax, shipping and coupons) and your seller details (Shop settings). Without a rate for your country the shop behaves as before: no tax is shown and no invoice is made. The address of the site must be set for download links.

- [Feature] **Tax:** Classes standard, reduced and none, rates per country with "valid from", prices with or without tax, rounding per line or total, OSS, reverse charge with a VAT ID confirmed by VIES, exports and the small business rule. Shipping is taxed in proportion to the goods. Every order keeps how it was calculated
- [Feature] **Shipping:** Zones by country and postcode, prices by weight, amount or number, surcharges per shipping class, several parcels per order, and digital and service products without shipping
- [Feature] **Downloads:** A file per digital variant (at most 7 MB), with links that expire and are counted, and the consent to lose the right of withdrawal
- [Feature] **Coupons:** Percent, fixed amount or free shipping, with time, minimum, products and limits in total and per customer, counted in the order transaction
- [Feature] **Invoices:** Numbers without gaps, never changed, corrections as documents of their own, PDF with checksum, and XRechnung (UBL) for companies, attached to the email
- [Feature] **Refunds and withdrawal:** Full and partial refunds with a choice of what returns to stock, and a withdrawal page (`/withdraw`) with a confirmation by email. Put a link to it where it can always be found
- [Feature] **Reports:** Sales by day, month, product and country, and a CSV export of invoices for accounting
- [Feature] **Plugin SDK:** File downloads from routes, email attachments, the address of the site, and plugin builds can bundle CommonJS packages and fonts
- [Security] Download tokens are hidden in the server log
- [Limit] The XRechnung is not checked against the official KoSIT validator, and there is no ZUGFeRD PDF. Customer data in orders and invoices is not deleted automatically

## [v0.0.58] - 2026-12-31

### Shop: cart, checkout and orders (Plan 39)
No database migration of PagePress. The shop plugin is now 0.2.0 and brings its own migration. **Have the checkout, your terms and the emails checked by someone who knows the law before you sell.**

- [Feature] **Cart:** Cart page, small cart for the header with the number of items, and an active buy button. Prices and availability are checked on every view, and changes are shown
- [Feature] **Checkout:** One page for guests, in English or German ("Zahlungspflichtig bestellen"). Every price and total is calculated on the server. Stock is taken with the order, so the last item is sold once, and a double click makes one order
- [Feature] **Payments:** Stripe Checkout and bank transfer. Only the signed webhook marks a Stripe order as paid. Unpaid Stripe orders release their stock after 30 minutes. Plugins can add ways of paying and shipping
- [Feature] **Orders:** Numbers without gaps, fixed states, list with filters, history, notes, tracking number, refunds, print view and emails
- [Feature] **Hooks:** `shop.cart.totals`, `shop.order.beforeCreate`, `shop.order.created`, `.paid`, `.shipped` and `.cancelled`
- [Security] `shop.products.write` alone can no longer publish or unpublish products, or change published ones by import: this also needs `content.product.publish`
- [Feature] **Plugin SDK:** Cookies, headers, raw bodies and permission checks in routes, encrypted secrets, pages a plugin needs, and `HookAbort` in a route answers with its message
- [Limit] Shops whose prices exclude tax cannot take orders yet (tax and invoices come with a later version). Bank transfer orders keep their stock until they are cancelled by hand

## [v0.0.57] - 2026-12-31

### Shop: products and catalog (Plan 38)
No database migration of PagePress. The shop brings its own tables when it is activated. Ordering comes with a later version.

- [Feature] **Shop plugin** (`plugins/shop`, built with `pnpm build` to `plugins/shop/shop-0.1.0.zip`): products as a content type with categories, variants from up to three options, prices in whole cents, stock that only changes through recorded movements, shipping data and SEO
- [Feature] **Admin:** A product table for prices, stock and status, shop settings, and CSV import and export, also from WooCommerce, with a test run first
- [Feature] **Blocks and templates:** Product list, filter, picture, price, variant choice, stock status, buy button (inactive) and related products; templates for a product and the product list; structured data with price and availability
- [Feature] **Hooks:** `shop.product.price`, `shop.product.purchasable` and `shop.stock.changed`. The example `role-discount` gives one role 10 percent off
- [Feature] **Plugin SDK:** Entries and templates of a plugin's own types, categories, cards below the entry form, a picture field, the entry, visitor and address parameters in `load` of a block, a larger body per route, CSV helpers and permission names with a dot

## [v0.0.56] - 2026-12-31

### Advanced blocks and starter layouts (Plan 37)
No database migration.

- [Feature] **Blocks:** Grid, Accordion (with FAQ data for search engines), Tabs (an accordion on phones), Modal, Video Popup, Gallery, Slider, Tooltip, Alert, Progress Bar, Counter, Table (with CSV import) and Map. Their content is readable without JavaScript, and a page loads only the scripts it needs
- [Feature] **Privacy:** The Video Popup asks YouTube or Vimeo, and the Map asks OpenStreetMap, only after a click. The Video block is unchanged
- [Feature] **Containers:** Grid columns, rows and areas per screen, background video (with a pause button) and overlay
- [Feature] **Style:** Animations when scrolled into view, blend modes, clip path, aspect ratio and grid area
- [Feature] **Starter layouts:** 6 pages and 22 sections with own pictures, for new pages, in the first setup and in the builder's Templates panel. They ask for company name, phone, email and address
- [Change] **Security policy:** Public pages and the admin may frame `www.openstreetmap.org`
- [Change] **Reserved address:** `/pp-starter`

## [v0.0.55] - 2026-12-31

### Forms (Plan 36)
**One database migration:** a table for form messages is added. Make a backup before the upgrade, as always. Backups now also hold the files sent with forms (folder `form-uploads`).

- [Feature] **Form block:** With text, email, phone, number, long text, select, radio, checkbox, date, file, hidden and consent fields, a send button, several steps with a progress bar, and fields that show depending on others. Rows and columns work inside. Works with and without JavaScript
- [Feature] **After sending:** Email to you (the sender as Reply-To), confirmation to the sender, forward to a page or show a message, webhook, a draft entry, and the plugin action `form.submitted`. Messages are saved first; the actions are jobs that are tried again
- [Feature] **Spam protection:** Trap field, minimum time, limits per address, origin check and optional Cloudflare Turnstile. Suspicious messages go to a spam folder
- [Feature] **Form messages:** An inbox per form with search, filter, spam, delete and CSV export, automatic deleting, and export and deletion of everything one email address sent
- [Feature] **Permissions** `forms.read`, `forms.update` and `forms.delete` (Admins have all, Editors read and update)
- [Change] **Public pages** send `Referrer-Policy: same-origin` instead of `no-referrer`, and may frame `challenges.cloudflare.com` for Turnstile
- [Change] **Reserved address:** `/pp-forms`. **Factory Reset** also deletes form messages

## [v0.0.54] - 2026-12-31

### Menus (Plan 35)
**One database migration:** tables for menus and their entries are added. Make a backup before the upgrade, as always.

- [Feature] **Menus:** Made under Menus in the admin with drag and drop, up to 3 levels, with pages, posts and content (by ID, so renaming keeps them working), own links and headings, and conditions per entry. Offline and deleted pages are marked and not shown
- [Feature] **Nav Menu block:** Horizontal or vertical, submenus on hover or click, the current page and its parents marked, and a slide-in or full-screen menu on narrow screens. All links work without JavaScript
- [Feature] **Breadcrumbs and Offcanvas blocks**
- [Feature] **Permission** `menus.update` (Admins and Editors have it), and the plugin filter `menu.items`
- [Change] **Structured Data:** The breadcrumbs for search engines name the content type and category of entries, and no longer name parent pages that are offline
- [Change] **Reset Content:** Also deletes menus

## [v0.0.53] - 2026-12-31

### Query Loop and Templates per Type (Plan 34)
**Two database migrations:** templates get rules, the header and footer choices of single pages, entries and content types become such rules, their old columns are removed, and a search index is created. Make a backup before the upgrade, as always.

- [Feature] **Query Loop:** Repeats a design for every entry, with filters, categories, sorting, a "No results" area, page numbers or "Load more", and up to 3 loops inside each other. The builder shows real entries. Plugins change the query with the filter `content.query`
- [Feature] **Blocks:** Entry Content, Site Search and Query Filter
- [Feature] **Templates per Type:** Templates for single entries, archives, categories and search results, with "Use for" and "Except" rules. The most specific one wins; the Templates page shows which and why
- [Feature] **Archives and Search:** Archive and category pages per type, an RSS feed for posts (needs the Site URL), a site search at `/search`
- [Feature] **Builder:** An example entry to design a template with, and the fields of the current entry as dynamic data
- [Feature] **Script Manager:** The condition "content types" offers every type
- [Change] **Header and Footer per Page:** Chosen by the rules of the template instead of on the page. Existing choices are converted; a template that was chosen is published
- [Change] **Template API:** `/templates/assign` is gone; pages and entries have no `headerTemplateId` and `footerTemplateId`
- [Change] **Empty Archives:** The address of a public type shows its list, also when it is empty, unless a page is there

## [v0.0.52] - 2026-12-31

### Content Types and Custom Fields (Plan 33)
**One database migration:** new tables for content types, entries, their index, relations and categories. Posts **move** from the pages into the content type `post`, keeping their IDs, addresses and dates. Make a backup before the upgrade, as always.

- [Feature] **Content Types:** Your own types with 15 field types (text, rich text, number, date, select, link, image, gallery, file, relation, repeater, group and more), reorderable fields, a preview before values are converted, export and import as JSON. Plugins define types with `pp.content.defineType`
- [Feature] **Entries:** Drafts, publishing, history, scheduling, conflict check and trash, as for pages. Categories and tags, filtering and sorting by field
- [Feature] **Permissions per Type:** `content.<type>.read|create|update|delete|publish` on the Roles page. New types are not given to editors by themselves
- [Feature] **Public Addresses:** `/<type>/<address>`, in the sitemap, with redirects when an address changes
- [Feature] **Hooks:** `entry.beforeSave`, `entry.saved`, `entry.published`, `entry.unpublished`, `entry.deleted`
- [Change] **Breaking for Plugins and API Users:** Posts are no longer pages. `/pages` does not accept the type `post` any more (use `/entries`), and `page.*` hooks no longer fire for posts
- [Change] **Permissions:** Roles keep their rights on posts, taken from their rights on pages

## [v0.0.51] - 2026-12-31

### Email and Background Jobs (Plan 32)
**One database migration:** three new tables and one new column. Make a backup before the upgrade, as always.
Set the **Site URL** (or `PUBLIC_URL`) and the mail server under **Email**, so that password resets can be sent.

- [Feature] **Background Jobs:** Stored in the database, retried 5 times, then shown on the dashboard. A missed repeating job runs once. Plugins use `pp.jobs`
- [Feature] **Scheduled Publishing:** "Schedule…" in the list of pages, in the time zone of the new setting "Time Zone"
- [Feature] **Daily Backup:** Every night at 2:30, keeping 7 by default (Settings → General, 0 switches it off). Only automatic backups are deleted again
- [Feature] **Email:** SMTP settings with a test button (password stored encrypted), editable texts with preview, a log of 30 days. Outside production nothing is sent. Plugins use `pp.email` and the filter `email.send`
- [Feature] **Password Reset:** A link that works once, for 60 minutes, and ends all sessions
- [Feature] **Invites:** Can be sent by email; copying the link stays possible
- [Change] **Changing Your Email Address:** Where email is set up, the new address has to be confirmed, and the old one is told
- [Change] **Cleanup:** Automatic saves older than 90 days are deleted. Published and replaced versions stay
- [Change] **Environment:** New `ENCRYPTION_KEY` (default: `COOKIE_SECRET`), `PUBLIC_URL` and `EMAIL_DELIVERY`

## [v0.0.50] - 2026-12-31

### Script Manager (Plan 31)
**One database migration:** three new tables. The head and footer code of the settings **moves** into two scripts with the same content. Make a backup before the upgrade, as always.

- [Feature] **Scripts Page:** JavaScript, CSS and HTML in one place, with position, loading, conditions (pages, templates, content types, logged in or out), order, on/off, history with comparison and templates. Needs `code.write`
- [Feature] **Testing and Errors:** "Test only for me" runs a switched-off script in your own browser. Errors on pages opened by logged-in users are shown at the script with line and page
- [Feature] **Consent:** Scripts of the categories statistics and marketing are only in the page after consent. New block "Consent banner", with texts under Settings. A technical base, not legal advice. The Google Analytics ID setting still loads without consent; use the Analytics template instead to have it asked
- [Feature] **Server Scripts:** TypeScript with the `pp` object of plugins, for super admins with `ALLOW_SERVER_SCRIPTS=true` (off by default). One that crashes the server is switched off at the next start
- [Feature] **Safe Mode:** The admin shows a banner while it is on
- [Change] **Settings:** `customHeadCode` and `customFooterCode` no longer exist in the settings and their API
- [Change] **Order in the Page:** Code of a single page now comes after the site-wide scripts and what plugins add, so that it can use them
- [Change] **Addresses:** `/pp-scripts` is reserved

## [v0.0.49] - 2026-12-31

### Plugin Page and Developer Kit (Plan 30)
**No database change.** Make a backup before the upgrade, as always.

- [Feature] **Plugins Page:** Super admins install from a ZIP or an npm package, see what a plugin brings before installing and activating it, switch it on and off, update with a changelog, change its settings and remove it, with or without its data
- [Feature] **Admin Part of Plugins:** Plugins can add pages, navigation entries, dashboard widgets, columns of the page list, builder panels, inspector sections, commands and settings pages. Their blocks now work in the builder. A part that throws shows an error card
- [Feature] **Developer Kit:** A plugin generator, `pagepress plugin build` and `dev`, `createTestSite` for tests, documentation in `docs/plugins` and three examples
- [Feature] **Hook Overview:** In developer mode: who listens to which hook, how long it takes and the last errors
- [Change] **Security Policy:** The admin has an import map, allowed through its hash, so that plugins use the admin's React and Zod

## [v0.0.48] - 2026-12-31

### Plugin Loader and Lifecycle (Plan 29)
**One new database migration** (two new tables, nothing existing changes). Make a backup before the upgrade, as always.

- [Feature] **Plugins:** A folder in `data/plugins` with a `plugin.json` can add hooks, blocks, API routes, tables, settings, permissions and services. Dependencies are loaded in order
- [Feature] **Lifecycle:** Install from a ZIP or an npm package, activate, deactivate, update and remove, for super admins, through the API. The admin page for it follows later
- [Feature] **Safety:** A backup before activating and updating, restored when it fails. Plugins that crash the server or keep failing are deactivated. `PAGEPRESS_SAFE_MODE` and `PLUGINS_LOCKED`
- [Change] **Restart:** Activating, deactivating and updating restart the server. Without Docker, use a process manager that starts it again
- [Change] **License:** PagePress is GPL v3 (`GPL-3.0-only`); `package.json` and the README said MIT before

## [v0.0.47] - 2026-12-31

### Hooks: Actions and Filters (Plan 28)
**No database change and no change to your setup.** Make a backup before the upgrade, as always.

- [Feature] **Hooks:** Typed actions, filters and guards in the new package `@pagepress/plugin-sdk`, with priorities, a time limit per handler, protection against loops and removal by owner. Plugins will use them with plan 29
- [Feature] **Built-in Hooks:** Saving, publishing and deleting pages, uploads, accounts, settings, theme, the HTML of pages and blocks, public requests and the sitemap
- [Change] **Activity Log:** Entries for publishing, taking offline, deleting, uploads, accounts, logins, settings and theme are written by the hooks. Creating a page that is published at once, and publishing through the page settings, now also log "publish"

## [v0.0.46] - 2026-12-31

### One Definition per Block (Plan 27)
**No database change and no change to your setup.** Make a backup before the upgrade, as always. Stored pages are not converted and look as before.

- [Change] **Blocks:** Every block now exists once, in the new package `@pagepress/blocks`. The builder and the public site render the same definition with React; the public site still loads no React
- [Change] **Settings:** The Content tab is built from the block definition, so every setting can be reset the same way
- [Feature] **Failing Blocks:** A block that fails is left out for visitors and named to logged-in users; the rest of the page stays
- [Feature] **Invalid Values:** A stored value a block cannot use is replaced by its default and logged
- [Fix] **Links in the Canvas:** Links inside a Code Block no longer leave the builder when clicked
- [Fix] **List:** The cross now also undoes text changes in a List
- [Change] **HTML:** A custom `href` attribute with a refused script address is no longer written as `href=""`

## [v0.0.45] - 2026-12-31

### Faster Work in the Builder (Plan 26)
**No database change and no change to your setup.** Make a backup before the upgrade, as always.

- [Feature] **Code Panel:** A panel at the bottom with HTML, CSS and JavaScript of a Code Block, the custom CSS of an element and the CSS of a class (read-only). Its height can be changed, and the editor has full screen, formatting, search and replace, and suggestions for theme variables, classes and `%root%`
- [Feature] **Run:** JavaScript of a Code Block only runs on "Run", in a sandboxed frame without access to the admin
- [Feature] **Page Code:** The page settings use the same editor for styles and scripts
- [Feature] **Shortcuts:** Copy and paste only the style (Ctrl+Alt+C / V), move with Alt+Up / Down, wrap with Ctrl+G, edit text with Enter, commands and search with Ctrl+K, preview with Ctrl+Shift+P. `?` shows them all, and on a Mac they show Cmd
- [Feature] **Several Elements:** Shift+click on the canvas selects several, which can be moved, deleted, duplicated, wrapped and changed together
- [Feature] **Paste:** Pictures and picture addresses go straight onto the canvas, and text with paragraphs becomes headings and texts
- [Feature] **Between Sites:** A copied element is also on the system clipboard and can be pasted on another PagePress site. Missing pictures are listed
- [Change] **Escape:** While editing text it now keeps the changes (the cross still undoes them). Otherwise it selects the parent
- [Change] **Undo:** Quick changes of the same value, such as dragging a slider, are one step

## [v0.0.44] - 2026-12-31

### New Builder Layout (Plan 25)
**No database change and no change to your setup.** Make a backup before the upgrade, as always.

- [Feature] **Panels:** A narrow bar on the left opens Add, Structure, Templates, Media and Theme. A second click closes the panel, keys 1 to 5 open them, and both side panels can be resized
- [Feature] **Adding:** A click adds a block after the selected one or into the selected container. A "+" appears between elements and in empty containers, `/` opens a search, and favourites and recently used blocks come first
- [Feature] **Column Layouts:** Sections with 1 to 4 columns in one step
- [Feature] **Empty Page:** Start with a section, choose a template or stay blank
- [Feature] **Structure:** One tree with search, rename by double-click, drag and drop, several selected at once, hide, the canvas menu, and marks for classes, conditions, dynamic data, global elements and hidden elements
- [Feature] **Inspector:** Content, Style and Advanced tabs with groups that fold, a dot on groups with changes, a search for settings, and a reset for each value that shows where it comes from
- [Feature] **Spacing:** Padding and margin can be dragged on the canvas
- [Change] **Preview:** Shows the public page of the draft in a frame, also for the chosen viewer. Scripts, such as custom code and Analytics, do not run in it
- [Change] **Top Bar:** Zoom added. "Back" leads to where you came from. "Save draft" and "Leave out hidden blocks" moved into menus, the theme into the left bar
- [Change] **Small Screens:** Below 1024 px the builder asks for a larger screen and offers the preview and the page settings
- [Fix] **Floating Toolbar:** The quick actions above the selected element never appeared
- [Fix] **Accessibility:** Fields and icon buttons of the inspector have names

## [v0.0.43] - 2026-12-31

### Better Lists, Forms and Feedback (Plan 24)
**This release changes the database** (migration `0009_trash_and_last_login`, applied at start). Make a backup before the upgrade.

- [Feature] **Trash:** Deleting a page, post, template or section template moves it to the trash, with "Undo" in the message. A new "Trash" screen restores it or deletes it for good. After 30 days it is deleted automatically
- [Feature] **Addresses:** A page in the trash is offline and frees its address. If the address is taken when it is restored, a new one is asked for
- [Feature] **Templates in Use:** A template that pages use, or a published header, footer or 404 page, can only be deleted with a replacement
- [Feature] **Page List:** A click on the title opens the builder, with View, Preview and Settings next to it. Columns for status, author and last change, sorting, and a tree view of child pages
- [Feature] **Several at Once:** Publish, take offline, change the author and delete the selected pages
- [Feature] **Page Settings:** A side panel for title, address, parent, status, templates and search engine texts
- [Feature] **Filters in the Address:** Search, filters, sorting and page number survive "Back", reloading and links. The search waits 250 ms and cancels older requests
- [Feature] **Users:** Last login, invited people in the list, and "Copy invite link"
- [Feature] **Forms:** A warning before leaving with unsaved changes, and buttons that show progress and cannot be pressed twice
- [Change] **New Page:** The dialog asks for the title and the address only. The page starts as a draft
- [Change] **Copy Invite Link:** Only a hash of a link is stored, so copying makes a new link and the old one stops working
- [Change] **API Client:** `lib/api.ts` is split into one file per area in `src/api/`, and the admin pages load their data with TanStack Query
- [Change] **Delete Routes:** `DELETE` of a page, template or section template now moves it to the trash
- [Feature] **New Routes:** `GET /pp-admin/api/trash`, `POST trash/restore`, `POST trash/purge`, `POST pages/bulk`, `POST invites/:id/link`

**Known issues**
- [Known issue] **Scheduled Status:** Not shown, as pages cannot be scheduled yet
- [Known issue] **Last Login:** Shows "Never" until the next login after the upgrade
- [Known issue] **SEO Tab in the Builder:** Its texts are not saved (this was so before). Use the settings panel of the page list

## [v0.0.42] - 2026-12-31

### First Start and Dashboard (Plan 23)
**No database change and no change to your setup.** Make a backup before the upgrade, as always.

- [Feature] **First Start:** A new installation leads every admin address to the setup. Afterwards, `/setup` leads to the login or the dashboard
- [Feature] **Setup in Three Steps:** Account, website (name, language, address), and a welcome page or an empty page to start with
- [Feature] **Password Rules:** Ticked off while typing, at the setup and with an invite
- [Feature] **Dashboard:** "Continue working" with your last 5 pages, drafts, quick actions, and a setup checklist that can be hidden
- [Feature] **Needs Attention:** Shown only when there is something: addresses that are often not found, images without alt text, and no backup for 7 days
- [Feature] **Dashboard Routes:** `GET /pp-admin/api/dashboard/recent`, `drafts`, `checklist` and `attention`
- [Change] **Server Data:** Moved from the dashboard to Settings → System, without the 30 second polling. Everybody with `settings.read` sees it, backups and resets stay with super admins
- [Change] **Login:** "Create one" is gone. `/register` works only with an invite link
- [Fix] **Invite Links:** An unknown, used or expired link shows why, instead of a form that fails
- [Fix] **Builder with an Empty Page:** A page without content, such as one just made with "New page", crashed the builder with "Invariant failed". Blocks in the toolbox and the column presets of a row used the same unregistered blocks

**Known issues**
- [Known issue] **Starter Layouts:** The setup offers no layouts yet (plan 37)
- [Known issue] **Failed Jobs:** Not listed under "Needs attention", as there are no background jobs yet (plan 32)
- [Known issue] **Hidden Checklist:** It is remembered per browser, not per site

## [v0.0.41] - 2026-12-31

### New Admin Shell (Plan 22)
**No database change and no change to your setup.** Make a backup before the upgrade, as always.

- [Feature] **Navigation:** Grouped sidebar with icons. It can be collapsed to icons with tooltips and remembers that. Below 1024 px it is a slide-in menu
- [Feature] **Posts:** An own entry in the navigation, for the list of posts
- [Feature] **Top Bar:** Site name with a link to the website, search, a "New" menu and a user menu with profile, theme and logout
- [Feature] **Search and Commands:** Ctrl+K (Cmd+K) finds pages, templates, global elements, media and users, opens settings tabs and starts actions such as "New page". It only shows what your role allows
- [Feature] **Search Route:** `GET /pp-admin/api/search`
- [Feature] **Dark Theme:** Light, dark or as the system is set. The builder stays light, because it shows your website
- [Feature] **Keyboard and Screen Readers:** Skip link, a title in the browser tab for every page, focus on the heading after changing the page, and a visible focus
- [Feature] **Shared Building Blocks:** Page header, data table, empty, error and loading states, confirmation dialog, save bar and form section
- [Change] **Messages:** An error that stops a page or list from loading now stays on it, with "Try again". The result of an action is a short message
- [Change] **Role Names:** Shown as "Super Admin", "Editor" and so on
- [Change] **Login, Setup and Register:** Follow the theme
- [Change] **Dashboard:** The outdated "Coming Soon" box is gone
- [Change] **Contrast:** Red and grey texts are a little darker, so that they are easier to read
- [Fix] **Phones:** The sidebar no longer covers the page, and admin pages do not scroll sideways

**Known issues**
- [Known issue] **Theme and Classes:** No entries in the navigation yet. Both are still edited in the builder

## [v0.0.40] - 2026-12-31

### Docker, Releases and Documentation (Plan 21)
**No database change in this version.** With Docker, the setup has changed. Make a backup first, then follow "Updating from v0.0.39 or older" in `Install.md`:
- **One container** called `pagepress` replaces `api` and `admin`. Update with `docker compose up -d --build --remove-orphans`.
- **Address:** the admin is at `/pp-admin` on port 3000. Port 8080 is gone.
- **Port:** 3000 is only open on the server itself. Set `PAGEPRESS_BIND` if your proxy runs elsewhere.
- **Data:** `./data` is used as before. `./uploads` was never used.

- [Feature] **One Image:** One `Dockerfile` on Node 26 LTS. The server runs as a normal user, and the start script takes over a data folder that belongs to root or to the old user
- [Feature] **Admin from the API:** The built admin is served under `/pp-admin/`, with its security headers. A reload of any admin screen works, and files with a hash in their name are cached for a year
- [Feature] **Health Check:** The image checks `/pp-admin/api/health/ready`
- [Feature] **Release Workflow:** A tag `vX.Y.Z` tests the image, publishes it to `ghcr.io` for amd64 and arm64, and creates the GitHub release from this changelog
- [Feature] **Docker Test in CI:** Builds the image, creates the first user, publishes a page, uploads a file, makes a backup, and checks everything again in a new container
- [Change] **One Version Number:** Taken from the root `package.json` for the login page, the log, the health route and backups
- [Change] **Settings:** `.env.example` in the root lists every variable. It replaces `apps/api/.env.example`
- [Change] **Documentation:** New quick start with screenshots in `README.md`. `Install.md` now covers server, HTTPS, update, backup and restore
- [Change] **Removed:** The two old Dockerfiles and `nginx.conf`
- [Fix] **Docker:** The old setup could not serve the admin, the public pages and the uploads together
- [Fix] **Secrets in the Image:** Local databases, uploads and `.env` files are kept out of the image
- [Fix] **Error Screen:** "Go home" leads to the admin, not to the public site

**Known issues**
- [Known issue] **Fresh Server:** The instructions have not yet been followed on a real server with a domain and Caddy
- [Known issue] **License:** `LICENSE` contains GPL v3, `package.json` says MIT. Still to be decided

## [v0.0.39] - 2026-12-31

### Dependency Updates (Plan 20)
**No database change in this version.** Nothing needs to change in your setup. Make a backup in Settings → System before the upgrade, as always. The Docker images still use Node 22.

- [Fix] **Template and Version Previews:** The admin could not show its own previews of section templates and page versions since v0.0.38, because the security policy blocked them. They work again
- [Change] **Security:** `pnpm audit --prod` finds no known vulnerabilities. Before, it reported 1 critical, 60 high, 60 moderate and 11 low. The fixes cover Fastify and its plugins, the upload parser, `sharp`, the database driver, `dompurify`, `sanitize-html`, `htmlparser2`, React Router, TipTap, Zod and their smaller dependencies
- [Change] **Fastify 5.12:** `TRUST_PROXY` with a number still counts that many proxies. Fastify no longer accepts a number by itself, so PagePress converts it. Without this, every visitor would look like the proxy's address
- [Change] **Uploads and Fonts:** Served as before. A new test checks that no file outside these folders can be reached, even with encoded `..` in the address
- [Change] **Images:** Resized and converted with `sharp` 0.35. All media tests pass
- [Change] **Removed Packages:** `@craftjs/layers` (with `styled-components` and an older `lodash`), `autoprefixer`, `uuid` and three type packages. None of them was used
- [Change] **Updates:** Dependabot is set up to open one grouped pull request a month for minor and patch updates in each workspace, and for GitHub Actions. Security updates are opened as they are found, once Dependabot alerts are on in the repository settings
- [Change] **CI:** `pnpm audit --prod` runs on each change and only warns, so a new advisory does not block a merge
- [Change] **Browser Tests:** All 13 browser tests pass. One test now opens the editor before it goes offline. That tests what it was meant to test: editing while offline

**Known issues**
- [Known issue] **Icons:** `lucide-react` and `lucide-static` stay at 0.555. Version 1.x may rename or remove icons, and saved pages store icon names. That needs its own check of every icon
- [Known issue] **Offline First Edit:** The rich text editor loads the first time a text block is edited. If the connection is lost before that, the builder shows an error instead of the editor. After that first edit, offline editing works. This has been the case since v0.0.38
- [Known issue] **Craft.js:** Still 0.2.12. Its `lodash` and `nanoid` are kept on patched versions through overrides in `pnpm-workspace.yaml`. Plan 27 replaces it
- [Known issue] **Developer Tools:** Vite 8, Vitest 5, ESLint 10 and TypeScript 7 are not updated. They are not part of the production build, and each is a larger change of its own

## [v0.0.38] - 2026-12-30

### Server Configuration, Limits and Security Headers (Plan 19, part 1)
**No database change in this version.** Three things can affect your site after the upgrade:
- **Health check:** `/health` is now `/pp-admin/api/health`. The Docker health check in `docker-compose.yml` is updated. Anyone else who checks `/health` must change the address. Outside visitors now get only `status`.
- **Proxy:** behind a reverse proxy, set `TRUST_PROXY` to the proxy's address or network, for example `172.16.0.0/12`, or the number of proxies. `true` still works, but it trusts every address.
- **Other websites:** a site that calls the API from a browser needs its address in `CORS_ORIGINS`. Nothing is allowed by default.

- [Feature] **Security headers:** The admin and its API send a strict policy: only the own files, and the video providers in frames. The public site allows inline and https scripts and styles, because custom code is a feature. Only YouTube and Vimeo may be embedded, and no objects. The same admin policy is used by the Vite development server, with only what hot reload needs added
- [Feature] **HSTS:** Sent only for visitors who come over HTTPS
- [Feature] **Compression:** Pages, scripts, styles, JSON and SVG are sent compressed, with Brotli or gzip, when the browser accepts them
- [Feature] **Page caching:** Public pages are stored by the browser, but it asks again each time. An unchanged page answers 304 without its content. A page with the visitor's own data is still never stored
- [Feature] **Trust Proxy:** `TRUST_PROXY` takes `true`, `false`, a number of proxies, or a list of addresses and networks. A wrong value stops the start with a message that says what is valid
- [Feature] **Cross-Origin Sites:** `CORS_ORIGINS` lists the sites that may call the API from a browser. Empty by default
- [Change] **Rate Limits:** Pages, uploads and fonts are not limited any more. The admin API allows 600 requests a minute per logged-in user, or per address for everybody else. Login, register and the invite check keep their limit of 10 a minute per address, which a changed session cookie does not get around
- [Change] **Health:** Anonymous visitors get `{ "status": "ok" }` only. The uptime, memory and database details need the Read Settings permission
- [Change] **Uploads:** Sent with `Cache-Control: no-cache` and an ETag. A replaced file keeps its address, so it is not cached for a year
- [Change] **Monaco:** The code editor loads its own files instead of a CDN, so it works without internet
- [Change] **Builder Size:** The builder loads about 195 kB compressed, down from 410 kB. Icons load one at a time, and the rich text editor loads when a text block is edited
- [Change] **Logs:** Cookies, passwords, setup and invite tokens never reach the log. Tokens in an address are shown as `[redacted]`. Production logs are JSON
- [Fix] **Health Check:** The Docker health check asked for `/health`, which does not exist, so the admin container never started

**Still open from plan 19** (not in this version):
- The API does not serve the admin under `/pp-admin/` yet. In Docker the admin is still served by nginx, which sends no security headers and has its own proxy problems; both belong to plan 21
- `ADMIN_HOST` to put the admin on its own address
- Extra domains for the public policy, set in the settings
- Playwright tests against the production build, and a check that the code editor works offline in a browser. Not run for this version

**Known issues**
- [Known issue] **Uploads:** Cached for a year only after the files get a hash in their names. Until then, visitors download them again after a change

## [v0.0.37] - 2026-12-30

### Resets, Backups and Activity Log (Plan 18)
**No database change in this version.** Before you upgrade, make a backup in Settings → System. The reset addresses changed: the database and full resets are now `content` and `factory`, and every reset needs the site name. Scripts that call the old addresses must be updated.

- [Feature] **Backups:** Settings → System makes a backup, lists them, downloads and deletes them. A backup is one file with the database, the uploads, the fonts and a list of checksums. `pnpm backup` makes one from the command line. Only super admins can see the backups, as they hold password hashes and personal data
- [Feature] **Restore:** `pnpm restore <file>` replaces the data with a backup, with the server stopped. The file is checked first: its version, its checksums, and that nothing is missing or extra. The state it replaces is kept as a backup. The restore in the browser comes later
- [Feature] **Resets:** Four resets, each one with the numbers of what it deletes, a request to type the site name, and a backup first. If the backup fails, nothing is deleted. Pages: pages, posts and redirects. Media: files, folders and versions. Content: everything except users and roles. Factory: everything, and all other users, but not your own account
- [Feature] **Activity Log:** Filter by user, area and day range (today, 7, 30 or 180 days). Each entry links to the page, template, global element, redirect or setting it changed. Changes to pages, templates, media, classes, the theme, settings, redirects, fonts, roles, invites, backups and resets are logged
- [Change] **Autosaves:** Not logged any more. Older "draft save" entries stay in the log
- [Change] **Retention:** Entries older than 180 days are deleted once a day. Set `ACTIVITY_LOG_DAYS` to change this
- [Change] **Content Reset:** Keeps the activity log. Before, it deleted it
- [Change] **Reset API:** `POST /settings/reset/database` is now `/settings/reset/content`, and `/settings/reset/full` is `/settings/reset/factory`. Each reset takes `{ "confirm": "<site name>" }`, and `GET /settings/reset/<scope>` shows what it would delete
- [Change] **Backup API:** Under `/pp-admin/api/backups`: list, create, download and delete
- [Change] **Scripts:** `kill_apps.sh` is removed. `reset-pagepress.sh` makes a backup first, stops only the node processes that run from this folder, uses the database path of `apps/api/.env`, and keeps `node_modules`, the lockfile and the backups
- [Change] **Dependencies:** `tar-stream` in the API, for the backup files
- [Fix] **Factory Reset:** Returned success and deleted nothing. It now resets the site
- [Fix] **Pages Reset:** Also deleted the templates, which are kept in the same table. Templates are kept now
- [Fix] **Media Reset:** Deleted the database rows but left the files on disk. The files are deleted now
- [Known issue] **Restore:** Only from the command line, with the server stopped. Automatic daily backups come with plan 32
- [Known issue] **Live Backups:** A backup made while people upload files may not contain the newest uploads. Make the backup again if a file is missing
- [Known issue] **Tests:** The API and admin unit and route tests pass. The end-to-end browser tests were not run for this release

## [v0.0.36] - 2026-12-30

### Page API, URLs and SEO (Plan 17)
**Check your pages after upgrading.** Published posts are on the site now, at `/blog/<slug>`. Before this version a post had no public address. Your existing addresses do not change, and a page that is renamed from now on leaves a redirect behind. `/home` goes to `/`, so a page called `home` that is not the homepage cannot be opened at `/home` any more.

- [Feature] **Addresses:** A page can have a parent page, so `/services/web-design` is possible. The address follows the parent: renaming or moving the parent moves its sub-pages, and each old address redirects. Choose the parent in the page dialog
- [Feature] **Posts:** Published posts are at `/blog/<slug>`. The base address is the "Blog Address" setting on the SEO tab of Settings. Changing it moves every post and redirects the old addresses
- [Feature] **Redirects:** When a published page changes its address, the old one redirects with 301. A chain is shortened, so the old address goes straight to the newest one. The Redirects page adds, changes and removes redirects, counts their use, and lists the addresses visitors asked for that do not exist, with a button to redirect them
- [Feature] **Search Engines:** Every page has a canonical address, and Open Graph and Twitter data that name its address. The homepage has website data, other pages have breadcrumbs, and posts have article data as structured data. Text in the structured data cannot end its script early
- [Change] **Sitemap:** Lists published pages and posts with their addresses and dates. Pages marked "No Index" are left out
- [Change] **Missing Addresses:** An address that does not exist answers with the site's own 404 page and status 404. Under `/pp-admin/api` the answer stays JSON. Each missing address is counted
- [Change] **Reserved Addresses:** `api`, `fonts`, `pp-admin`, `uploads`, `robots.txt` and `sitemap.xml` cannot be the address of a page or of the blog. An address with a trailing slash redirects to the one without
- [Change] **Homepage:** Only a published page can be the homepage. A post or a template never can, and the homepage cannot be unpublished until another page is the homepage
- [Change] **Deleting:** A page with sub-pages cannot be deleted until they are moved or deleted
- [Change] **Page List:** The list no longer sends the content of the pages, so a list of 100 pages is much smaller. The total counts the same filter
- [Change] **Query Flags:** `published`, `changed`, `altMissing` and `detach` accept only `true` or `false`. Any other value is refused with 400
- [Change] **API:** `GET /pages/slug/:slug` is removed, as nothing used it. Pages take `parentId`. Redirects are under `/pp-admin/api/redirects`: list, missing addresses, create, change and delete. Changes are written to the activity log
- [Change] **Database:** Migration `0008_page_paths_redirects` stores the address and the parent of each page, adds the `redirects` and `not_found_paths` tables, and adds indexes on the update time, the homepage flag and the address. Existing pages get their address on start
- [Known issue] **Homepage Slug:** A page called `home` that is not the homepage cannot be opened at `/home`, which redirects to `/`
- [Known issue] **Deleted Pages:** A redirect to a page that is deleted keeps sending visitors to the 404 page. Remove it on the Redirects page
- [Known issue] **Parent List:** The parent choice shows the first 100 pages

## [v0.0.35] - 2026-12-30

### Media Library (Plan 16)
**Check your pages after upgrading.** Uploaded files are linked as `/uploads/<file>` now, without the domain. On start, the server changes the old addresses in pages, drafts, global elements, section templates, the theme and the settings to the new form. Before a page or global element changes, its live version is kept as a revision. A link you typed by hand with the old domain is not changed; see the known issues below.

- [Feature] **Upload:** Drop files anywhere in the library, or paste an image. Each file has its own progress and its own error, and the others still upload. Title, alternative text and folder can be set on upload
- [Feature] **Library:** Grid or list view. Search by name, title and alternative text. Filter by kind, folder and "Images without alt text". Sort by newest, oldest, name or size. The total matches the filter
- [Feature] **Folders:** Create, rename and delete folders. Deleting a folder keeps its files
- [Feature] **Details:** Title, alternative text, folder and focus point. Click an image to set the point that stays in view when it is cropped. Replace a file and keep its address
- [Feature] **Multi-select:** Move or delete several files at once. A file that is still used is kept
- [Feature] **Used In:** The details and the delete confirmation list the pages, drafts, section templates, global elements, settings and theme that use a file. Deleting a used file asks first
- [Feature] **Picker:** The builder's media picker is the same library, with upload by drop or paste
- [Change] **Images:** WebP versions at 400, 800, 1200 and 1920 px, never wider than the original. The browser loads the smallest version that fits, and the first image of a page loads at once. Others load when they come near the screen, and the page keeps their size while loading. Stored photos have their rotation applied and their location data removed. GIF, PDF, video and audio are stored as they are, and SVG is sanitised as before
- [Change] **Alternative Text:** An image without its own alternative text uses the one in the library
- [Change] **Limits:** The largest file size and the allowed kinds are settings, on the Media tab of Settings. The defaults are 10 MB and all kinds. A photo with more than 40 million pixels is refused before it is decoded
- [Change] **Uploads:** Written to a temporary file first and renamed when complete, so a failed upload leaves nothing half-written
- [Change] **API:** `GET /media` takes `kind`, `folder`, `search`, `sort` and `altMissing`. `PUT /media/:id` takes title, altText, folderId and focalPoint, and refuses other fields. `POST /media/:id/replace` keeps the address. `DELETE /media/:id` answers 409 with the places that use the file, unless `?force=true` is sent. Folders are under `/media/folders`. Changes are written to the activity log
- [Change] **Database:** Migration `0007_media_library` adds the new columns and the `media_folders` table. Addresses are changed on start, as described above
- [Change] **Dependencies:** `sharp` in the API, for the versions and for removing location data
- [Change] **Tools:** `pnpm --filter api media:variants` makes the versions of photos uploaded before this version. It is a dry run unless `--write` is given
- [Fix] **Type Filter:** The library sent `type` while the API read `mimeType`, so the filter did nothing and the total ignored it
- [Fix] **Alternative Text on Upload:** The text entered on upload was thrown away. It is kept now
- [Known issue] **Old Addresses:** A link typed by hand to an upload that the library does not know still works through the renderer's fallback, but it is not changed
- [Known issue] **Default Alt Text:** A new image in the builder has the alternative text "Image" until it is changed or a library file with its own text is picked
- [Known issue] **Video:** Videos still use the fallback for old addresses
- [Known issue] **Tests:** The end-to-end browser tests were not run for this release. The API and admin unit and route tests pass

## [v0.0.34] - 2026-12-30

### Style Classes and Responsive Controls (Plan 15)
**Check your pages after upgrading.** Classes are stored on the server now, so every user and browser sees the same ones. Classes that were only in this browser are not on the site until you import them: the General tab of the inspector offers to import them once. A class applied by name before this version keeps that name in the HTML, and it takes the class's styling once the class is imported.

- [Feature] **Classes:** Create, rename and delete classes in the General tab of the inspector. A rename keeps every element that uses the class
- [Feature] **Class Editing:** Click a class chip to edit the class's styling in the tabs. A bar says which class is edited and how often it is used
- [Feature] **Create Class:** Moves the element's styling into a new class. The element keeps the class, so it looks the same
- [Feature] **Delete:** Shows how many elements use a class before it is deleted
- [Feature] **Visible on:** Switch an element off for desktop, tablet or mobile. The public site hides it on those screen sizes. The editor shows it faded, or leaves it out with "Hidden blocks" in the top bar
- [Feature] **Reset per Tab:** On a narrower screen, "Reset … in this tab" removes the values of that tab that the screen sets itself
- [Change] **Narrower Screens:** A narrower screen stores only the values it changes. A later change to the desktop value reaches tablet and mobile again, value by value. Content saved before this version keeps its values
- [Change] **Class CSS:** Written only for the classes a page uses. It comes after the theme and before the elements. Several classes on one element apply in the order of that element
- [Change] **API:** `/style-classes` reads with `theme.read` and changes with `theme.update`. Unknown fields are refused, and so is styling that could leave its CSS declaration. Changes are written to the activity log. `POST /style-classes/import` skips names that exist
- [Change] **Database:** Migration `0006_style_classes` adds the `style_classes` table
- [Change] **Shared Code:** Layered styling and classes are defined once in `@pagepress/types`, and the canvas and the public site use the same CSS function
- [Known issue] **Reset:** The reset works per tab, not per value. The dot next to a value still marks overrides, but a single value cannot be reset with one click yet
- [Known issue] **Desktop Hover:** A hover state on desktop still stores the whole group it shows. A later desktop change of that group does not reach the hover state

## [v0.0.33] - 2026-12-30

### Dynamic Data and Visibility Conditions (Plan 14)
**Check your pages after upgrading.** Visibility conditions set in the builder now apply on the public page. Until now they were saved but ignored, so an element with a condition is hidden from visitors who do not meet it. Look at pages where you set conditions, such as "User Logged In", before publishing this version. Logged-in means an admin user for now; visitor accounts come with Plan 41.

- [Feature] **Visibility:** The server decides on logged-in state, role and homepage. Device conditions hide the element on the chosen screen sizes, with CSS
- [Feature] **Dynamic Data:** Text, Heading and Button show site, page and user values. Link and Button have bindings for their URL, and Image for its source and alt text. The public page and the builder show the same values
- [Feature] **Builder Preview:** "View as" shows the page as yourself, a visitor, an editor or an admin. Blocks with conditions have an eye icon while you edit
- [Feature] **Page Title:** The builder shows the page's title and slug as they are typed, before you save
- [Security] **Hidden Content:** A block that is hidden for a visitor is not sent to them, neither in the HTML nor in the CSS. Bound values are escaped, and a URL that is not safe is refused
- [Security] **Unknown Conditions:** A rule that this version cannot evaluate hides its block, and the server log says which part it could not read
- [Change] **Caching:** Pages that show user data or depend on the logged-in user are sent with `Cache-Control: private, no-store`
- [Change] **API:** `POST /dynamic-data/resolve` uses the same field values as the public page, and refuses unknown fields
- [Change] **Shared Types:** Dynamic data fields, bindings and visibility rules are defined once in `@pagepress/types`
- [Change] **Database:** No migration. Bindings and rules are stored with the blocks, as before
- [Known issue] **Canvas:** Double-clicking a bound text edits the stored text, which the binding still overrides. A bound heading cannot be turned into a link yet
- [Known issue] **Previews:** The preview of a template or global element shows fallback values, not the page's values

## [v0.0.32] - 2026-12-30

### Section Templates and Global Elements (Plan 13)
- [Fix] **Save as Template:** Saves the element with everything inside it. Inserting gives new IDs and places it after the selected element
- [Fix] **Old Templates:** Entries saved before without their contents are marked "Incomplete" and insert as the outer element only
- [Fix] **Template List:** A failed load shows the error and "Try again"; a description can be left empty
- [Feature] **Template Preview:** Each section template is shown as the server renders it
- [Feature] **Global Elements:** "Make Global" stores the element once and puts a reference on the page, as one undo step. Insert it elsewhere from the Templates tab of the builder
- [Feature] **Editing:** Double-click opens a global element in the builder, with drafts, publishing and history. Publishing changes every page that uses it
- [Feature] **Detach and Delete:** "Detach" turns a reference into ordinary elements. Deleting an element in use lists the pages and can detach it everywhere first
- [Feature] **List:** Templates → Global Elements with name, number of uses, edit, rename and delete. Entries left over from the old function are labelled; nothing is removed by itself
- [Change] **Element IDs:** Inside a global element, HTML IDs start with the ID of the reference. CSS written elsewhere that names such an ID has to be adjusted after "Make Global"
- [Change] **API:** `POST /section-templates` takes `{ rootId, nodes }`. `POST /global-elements` takes `{ name, tree }`, `PUT` only renames, and content is saved and published under `/global-elements/:id/draft` and `/publish`. Unknown fields are refused; changes are written to the activity log
- [Change] **Database:** Migration `0005_global_element_drafts` adds drafts and revisions for global elements
- [Known issue] **Canvas:** A global element has a box of its own in the builder, which can look different inside a row. Code Blocks in it run on the public page only, not in the builder or preview

## [v0.0.31] - 2026-12-30

### Theme on the Public Site (Plan 12)
**Check your pages after upgrading.** The theme panel now applies to the public site, so live pages can change:
- Buttons of the variants "primary" and "secondary" take the theme's primary and secondary colour (before: near black and light grey)
- Theme colours, fonts, sizes and element styles you set earlier are used now
- Links, text colours and headings without a setting of their own follow the theme

Blocks placed before this version have their old default values stored (black text, blue links), which win over the theme. To remove them, run `pnpm --filter api repair-pages --follow-theme`, then again with `--write`. A value you chose on purpose that equals an old default is removed too.

- [Feature] **Theme:** Colours, fonts, spacing and element styles are CSS variables, used by the canvas and the public page. A block's own setting always wins
- [Feature] **Linked Values:** Colour pickers offer the theme colours first and mark a linked colour; font and spacing fields offer the theme's too. A link follows later changes of the theme
- [Feature] **Fonts:** Upload WOFF2 files or choose a Google font; the server downloads it once, so visitors never contact Google. The text font is preloaded
- [Feature] **Breakpoints:** Mobile Portrait can be selected; changed widths apply to the media queries
- [Fix] **Breakpoints:** One breakpoint selection for the toolbar and the inspector; the builder always opens on desktop
- [Fix] **Heading Level:** Changing the level no longer stores a fixed font size
- [Change] **Theme Storage:** One schema and default theme in `@pagepress/types`. At start, `mobileLandscape` becomes `mobile`, and old defaults nobody changed are replaced by ones that match what pages looked like
- [Change] **API:** `PUT /theme` refuses unknown keys, `url()` and braces, and is written to the activity log; new routes under `/theme/fonts`
- [Change] **Data:** Font files are stored in `fonts/` next to the database. Include it in backups
- [Known issue] **Docker:** The included nginx configuration does not forward `/fonts`, like `/uploads` and the public pages (Plan 21)

## [v0.0.30] - 2026-12-30

### Public Site Looks Like the Builder (Plan 11)
**Check your pages after upgrading.** The public page now shows what the builder shows, so live pages can change:
- The outermost container of a page, header and footer is rendered, with its padding (24px unless changed), gap and background. For edge-to-edge sections set its padding to 0
- Settings that the builder or the public page ignored until now take effect

To move old element settings in the database, run `pnpm --filter api repair-pages`, then again with `--write`.

- [Fix] **Sizes:** No more `40pxpx` or `100%%`; spacing, Spacer and Divider work
- [Fix] **Blocks:** Video, Icon, Icon Box, Button variants and icons, Section width and alignment, and List text are shown as set
- [Fix] **Block Settings in the Builder:** New blocks ignored their own padding, colour, size and alignment
- [Fix] **Advanced Styling:** Overrides a block's settings property by property instead of replacing all of them
- [Fix] **Zero and Reset Values:** `0`, `none`, `normal`, `static` and `visible` can override a block or a larger screen
- [Fix] **Effects:** Box shadows and filters are shown in the builder too
- [Fix] **Headings:** No paragraph inside a heading; a level stored as `h1` works
- [Fix] **Name, Classes and Attributes:** Saved where the page reads them; classes and custom attributes appear in the builder and on the public page
- [Fix] **Buttons, Links, Images:** ID and styles belong to the element itself, not to a box around it
- [Change] **Theme:** The theme's element defaults (button, link, container) are no longer applied in the builder, as the public page never had them; they return with Plan 12. Theme fonts are still shown in the builder only
- [Change] **Code:** The CSS of all blocks is in `@pagepress/types`, used by builder and renderer alike
- [Feature] **Tests:** Every block with its default settings, and a browser test comparing builder preview and public page
- [Known issue] **Production:** The security header blocks YouTube and Vimeo videos and external images, besides inline scripts (Plan 19)

## [v0.0.29] - 2026-12-30

### Settings That Save and Take Effect (Plan 10)
**Check after upgrading:** browser titles now read "Page | Site title". Change this under Settings → SEO → Title Template.

- [Fix] **Saving:** The Settings page saves again; errors show at their field, also on another tab
- [Fix] **Site Title:** A name entered during setup is no longer shown with quotes around it
- [Feature] **New Settings:** Language, homepage, social image, title template and "Allow search engines"
- [Feature] **Images:** Logo, favicon and social image are chosen from the media library, or entered as `/uploads/…` or `https://…`
- [Feature] **Public Site:** Uses favicon, title template, social image, Google Analytics, the language and `noindex`
- [Feature] **Dynamic Data:** `site.logo` and `site.social.*` can be picked in the builder
- [Change] **Settings Page:** Tabs General, Branding, SEO, Social and Code; a save bar appears when something has changed
- [Change] **Removed:** Primary colour, font family (they belong to the theme) and meta keywords
- [Security] **Analytics:** Changing the measurement ID needs the permission to write custom code
- [Change] **API:** Unknown settings are refused; changing the homepage needs `pages.publish`; changes are written to the activity log
- [Change] **Database:** Migration `0004` decodes the doubly encoded site title
- [Known issue] **Production:** The security header still blocks inline scripts, so Google Analytics and custom code do not run there yet (Plan 19)

## [v0.0.28] - 2026-12-30

### Login and Sessions (Plan 09)
**Upgrading:** everybody has to log in once more. Production (also Docker) needs `COOKIE_SECRET`.
The server does not start if two accounts have the same email apart from upper and lower case.

- [Fix] **Sessions:** An active user is no longer logged out after 24 hours; a session ends 30 days after the login at the latest
- [Fix] **Session End:** A login dialog opens on top of the current page and the failed request is repeated, so the builder keeps unsaved changes
- [Fix] **Login:** The form is no longer emptied after a wrong password
- [Security] **Failed Logins:** Delays per account and IP address replace the account lock; the right password from another address always works
- [Security] **Rate Limit:** Login, registration and invite check allow 10 requests a minute per IP address
- [Security] **User Names:** Login takes the same time and gives the same answer for unknown and known users
- [Security] **Storage:** Session IDs and invite tokens are stored as SHA-256 hashes; invite links already sent keep working
- [Change] **Invites:** A link is shown when the invite is created and cannot be copied again later
- [Security] **Password and Role:** Changing your password ends your other sessions; an admin resetting a password or changing a role ends all of that user's sessions
- [Feature] **Profile:** List of active sessions with "Log out" and "Log out everywhere else"
- [Security] **Setup:** Creating the first account needs a setup token from the server log; `/register` leads to `/setup` on a new site
- [Security] **Secrets:** Production refuses to start without `COOKIE_SECRET`; the unused `AUTH_SECRET` is gone
- [Fix] **Settings:** `TRUST_PROXY=false` was read as true
- [Change] **Emails:** Stored and compared in lower case
- [Change] **API:** A wrong current password in `PUT /auth/profile` answers 400 instead of 401; auth routes reject unknown fields
- [Change] **Database:** Migration `0003` removes the old sessions

## [v0.0.27] - 2026-12-30

### Autosave You Can Trust (Plan 08)
- [Fix] **Autosave:** Changes are saved about 2 seconds after the last edit, and at the latest after 15 seconds; "Saved" only appears once the server has everything
- [Feature] **Retries:** A failed save shows "Not saved" and is retried after 2, 5, 15 and 30 seconds, then every 30
- [Feature] **Local Copy:** Unsaved changes are kept in the browser and offered for restore the next time the page is opened
- [Feature] **Leaving:** The draft is also saved when the tab is hidden and before leaving the builder
- [Change] **Top Bar:** The "Auto" checkbox is gone; autosave only touches the draft
- [Fix] **Ctrl+S:** Saves from text fields and the code editor too, without opening the browser's save dialog
- [Fix] **Opening Pages:** Opening a page or selecting an element no longer changes it; default font sizes are calculated, not stored
- [Fix] **Headings:** A heading with a stored size now has that size in the builder, and one without gets the same default in the builder and on the public page
- [Fix] **Heading and Text:** "Cancel" and Escape bring back the text from before editing
- [Fix] **Large Pages:** Page content can be up to 10 MB (before: 1 MB), and a larger page gets a clear message
- [Fix] **API:** Repeating a draft save whose answer got lost is no longer reported as a conflict
- [Change] **Docker:** nginx accepts request bodies up to 10 MB
- [Change] **Tests:** Browser tests with Playwright (`pnpm test:e2e`), also run in CI

## [v0.0.26] - 2026-12-30

### Drafts, Publishing and Revisions (Plan 07)
- [Feature] **Drafts:** Saving in the builder no longer changes the live page; **Publish** does
- [Feature] **History:** Every page and template keeps its last 50 published versions and 20 autosaves, with preview, restore and undo
- [Feature] **Conflicts:** If somebody else saved first, you choose between their version and yours; the other one is kept in History
- [Feature] **Top Bar:** Shows "Draft saved", "Unpublished changes" or "Published", with View page, Discard changes, Unpublish and a preview of the draft in a new tab
- [Feature] **Page List:** "Changed" badge and filter for pages with unpublished changes
- [Change] **Templates:** Header, footer, 404 and custom templates now take effect when published, also where a page has one assigned
- [Change] **API:** `PUT /pages/:id` and `PUT /templates/:id` no longer accept `contentJson` or unknown fields; content is saved with `PUT /pages/:id/draft`
- [Fix] **Preview and Breakpoints:** Neither saves the page any more
- [Fix] **Page List:** "Edit Details" can no longer overwrite what was built in the builder
- [Fix] **Page List:** The "Draft" status filter showed published pages
- [Fix] **Builder:** Undoing back to the saved state no longer counts as unsaved, and undo cannot go back past loading the page
- [Fix] **Builder:** Messages no longer cover the buttons in the top bar
- [Change] **Database:** Migration `0002` adds the draft columns and `page_revisions`, and keeps what is live now as a first revision

## [v0.0.25] - 2026-12-30

### Real Database Migrations (Plan 06)
- [Feature] **Migrations:** Every schema change is now a numbered migration that runs automatically at start, each in one transaction
- [Feature] **Backups:** Before a migration the database is copied to `data/backups/`; the last 5 are kept
- [Change] **Upgrade:** Databases from earlier versions are converted on the first start, without losing rows
- [Security] **Data:** A user who still owns pages, media, section templates or global elements cannot be deleted at database level
- [Fix] **Startup:** A failed migration stops the server and names the migration and the backup; errors are no longer hidden
- [Fix] **Invites:** A damaged invites table is no longer dropped at start
- [Fix] **Transactions:** Changing the homepage, first setup, using an invite and resets are applied completely or not at all
- [Fix] **Registration:** Two requests at the same time can no longer create two super admins or use one invite twice
- [Fix] **Default Homepage:** New sites get a heading of level 1 and styles the builder and the public page understand
- [Change] **Development:** `packages/db` is removed; `db:generate`, `db:migrate` and `db:studio` now work on the API's schema

## [v0.0.24] - 2026-12-30

### Copy, Cut, Paste and Pages That Cannot Break (Plan 05)
- [Fix] **Copy and Paste:** Paste inserts what was copied, not the selected element again; copy and cut include all children
- [Feature] **Clipboard:** Works across pages and tabs; paste goes inside the selected container or after the selected element, and is one undo step
- [Fix] **Duplicate:** Containers keep their children and are duplicated in one undo step
- [Fix] **HTML IDs:** Copies and duplicates get new IDs, also where custom CSS names them
- [Fix] **Shortcuts:** Selecting a heading, text or list no longer moves the keyboard into the sidebar text field, which blocked Ctrl+C, Delete and other shortcuts
- [Change] **Shortcuts:** Ctrl+C copies selected text instead of the element
- [Security] **API:** Damaged element trees are refused with 422 and a list of the problems on every route that stores page or template content
- [Feature] **Repair Script:** `pnpm --filter api repair-pages` shows what it would repair; `--write` saves the old content to a JSON file first
- [Fix] **Renderer:** A repeated or self-containing element no longer crashes the page
- [Enhancement] **Unknown Blocks:** The builder shows a placeholder and keeps the data; the public page gets an HTML comment and a log warning

## [v0.0.23] - 2026-12-30

### Custom Code Only for Trusted Users (Plan 04)
- [Security] **Custom Code:** Adding or changing Code Blocks, element CSS, page code and site head/footer code needs `code.write`; existing code survives when others edit the page
- [Security] **Renderer:** Unsafe tags, attribute names, IDs, numbers and `javascript:` links are neutralised for everybody, and CSS and JavaScript can no longer close their own tag
- [Security] **Rich Text:** Sanitised every time it is saved
- [Security] **Builder:** Text, headings, list items and Code Block CSS can no longer run scripts on the editing canvas
- [Security] **SVG Uploads:** Scripts, event handlers, `foreignObject` and external references are removed; all SVGs are served with a sandbox policy
- [Security] **Uploads:** The file type is read from the content; the stored extension follows it
- [Fix] **Code Block:** Its JavaScript now appears on the public page
- [Fix] **Page Scripts:** JavaScript is no longer altered when the page is rendered
- [Change] **Admin:** Without `code.write` the Code Block is hidden and code fields are read-only
- [Change] **Uploads:** Files whose content is not a supported type are rejected
- [Enhancement] **Builder:** A refused save shows the reason

## [v0.0.22] - 2026-12-30

### Protected Owner, Kept Content (Plan 03)
- [Fix] **Users:** Deleting a user no longer deletes their pages, media, section templates, global elements and invites; they are handed to another user, by default the one deleting
- [Security] **Owner:** The last super admin cannot be deleted or demoted, also when two super admins act on each other at the same time
- [Feature] **Super Admins:** A super admin can promote another user to super admin, so ownership can be passed on
- [Feature] **Delete Dialog:** Shows what the user owns and lets you choose who takes it over
- [Feature] **API:** `DELETE /users/:id` accepts `reassignTo`; `GET /users/:id` returns how much content the user owns
- [Enhancement] **Activity Log:** A user deletion records the new owner and the number of moved items
- [Fix] **Users Page:** Editing a super admin shows their role, and it is labelled "Super Admin"

## [v0.0.21] - 2026-12-30

### Enforced Permissions and Roles (Plan 02)
- [Security] **API:** Every route that is not public now checks a permission on the server; before, any logged-in user, including viewers, could write pages, media, templates and the theme
- [Security] **Publishing:** Changing `published` or `isHomepage` needs `pages.publish`
- [Security] **Templates:** Editing a template through the page routes also needs the matching `templates.*` permission
- [Security] **Granting:** Nobody can give away permissions they do not have (new users, role changes, invites, role editing)
- [Security] **Accounts:** Users with more permissions than you cannot be edited, unlocked or deleted; only a super admin can manage a super admin
- [Security] **Invites:** The invite token is only shown to users who could create that invite
- [Feature] **Custom Roles:** Can be assigned to users and invites
- [Feature] **Permission List:** One shared list in `@pagepress/types`; new permissions `pages.publish`, `media.update`, `theme.read`, `theme.update` and `code.write` (not checked yet, see plan 04)
- [Feature] **Admin:** Menu entries, pages and buttons you have no permission for are hidden; settings are read-only without `settings.update`
- [Change] **System Roles:** Admin, Editor and Viewer are defined in code, rewritten at every start and can no longer be edited; earlier changes to them are overwritten
- [Change] **Stored Roles:** `media.upload` in custom roles is converted to `media.create`
- [Change] **API:** Requests for users, roles and invites with unknown fields or unknown permission names are rejected

## [v0.0.20] - 2026-12-30

### Green Build, Tests and CI (Plan 01)
- [Fix] **Build:** Fixed all TypeScript errors in the admin; `pnpm build`, `pnpm lint` and `pnpm test` pass
- [Fix] **Global Elements:** "Mark as Global" now stores the ID of the created element on the node
- [Fix] **Section Templates:** Saving without a description no longer fails (inserting and child elements are still broken)
- [Feature] **Shared Package:** `@pagepress/types` is now built and used by both apps
- [Feature] **Testable API:** `buildApp()` in `app.ts`, test helpers and route tests for setup, login, page creation and the public page
- [Feature] **Admin Tests:** jsdom and Testing Library with a first component test
- [Feature] **CI:** GitHub Actions workflow for install, build, lint and test
- [Enhancement] **Lint:** ESLint added to the API; lint errors fixed in both apps
- [Enhancement] **Tooling:** pnpm version pinned, esbuild install scripts allowed, `vitest.config.ts` replaces the unsupported workspace file
- [Enhancement] **Docker:** Images build the shared package, use Node 22 and ignore local `node_modules`, data and `.env` files
- [Change] **Requirements:** Node.js 22.13 or newer
- [Cleanup] Removed leftover `package-lock.json` files and `App.css`; aligned version numbers; corrected phase status in `Plan.md`

## [v0.0.19] - 2026-03-01

### Super Admin Reset System
- [Feature] **Super Admin Role:** New role hierarchy with `super_admin` as highest privilege level; first user automatically created as super_admin
- [Feature] **Reset Controls in Settings:** Super admin-only "System" tab in Settings with granular reset options
- [Feature] **Selective Reset Operations:** Delete all pages, delete all media, reset database (preserve users), full factory reset
- [Feature] **Reset API Endpoints:** POST `/settings/reset/pages`, `/reset/media`, `/reset/database`, `/reset/full` with super_admin auth
- [Feature] **Reset Confirmation Dialogs:** One-click confirmation UI with clear warnings before destructive operations
- [Feature] **Full Wipe Script:** `reset-pagepress.sh` shell script for complete out-of-process reset (delete DB, media, and all dependencies)
- [Feature] **Super Admin Middleware:** New `requireSuperAdmin` middleware to enforce super_admin-only routes and operations
- [Enhancement] **Admin Access Relaxed:** `requireAdmin` middleware now accepts both `admin` and `super_admin` roles

## [v0.0.18] - 2026-03-01

### Quality of Life (Phase 13)
- [Feature] **Users Management Page:** Full CRUD for users with role assignment, account status display
- [Feature] **Role System:** Admin, Editor, Viewer roles with granular permissions and role editor UI
- [Feature] **Invite System:** Generate one-time invite links for new users, copy to clipboard
- [Feature] **Activity Logs:** Track user actions (page/template/media CRUD, login/logout, settings changes)
- [Feature] **First-Time Setup:** Guided setup flow on fresh install (admin account, site name, recovery phrase)
- [Feature] **Setup Guard:** Registration disabled after first-time setup; only invite links for new users
- [Feature] **Profile Page:** Change username, email, password with current password verification
- [Feature] **Login with Username or Email:** Login form accepts either username or email
- [Feature] **Settings Expansion:** Categories (General, Appearance, SEO, Advanced), custom head/footer code injection

## [v0.0.17] - 2026-02-28

### Public Renderer (Phase 12)
- [Feature] **JSON to HTML Renderer:** Server-side Craft.js JSON to HTML conversion engine for all builder components
- [Feature] **Public Page Routing:** `/` serves configurable homepage, `/:slug` serves dynamic pages
- [Feature] **Admin Panel Routing:** Admin SPA at `/pp-admin/*` with basename, API at `/pp-admin/api/*`
- [Feature] **Template Injection:** Automatic header/footer template insertion with per-page overrides
- [Feature] **Server-Side Style Generation:** Full advanced styling, pseudo-states, 4 responsive breakpoints (desktop/tablet/mobile/portrait) rendered as CSS
- [Feature] **Per-Page SEO:** Meta title, description, noIndex/noFollow robots directives from page settings
- [Feature] **OG Tags:** Open Graph image, title, description for social sharing
- [Feature] **Canonical URLs:** Prevent duplicate content with canonical link tags
- [Feature] **Robots.txt:** Auto-generated `/robots.txt` with sitemap reference
- [Feature] **Sitemap.xml:** Auto-generated `/sitemap.xml` listing all published pages
- [Feature] **Critical CSS:** All element styles inlined in `<style>` tag for fast first paint
- [Feature] **Lazy Loading:** Images use `loading="lazy"` and `decoding="async"` attributes
- [Feature] **Custom Code Injection:** Per-page and global custom head/footer code support
- [Feature] **404 Page:** Custom 404 template rendering for unknown slugs

## [v0.0.16] - 2026-02-28

### Dynamic Data & Conditions (Phase 11)
- [Feature] **Dynamic Data System:** Lightning icon button on text/image inputs to bind dynamic data tags
- [Feature] **Data Sources:** Site Title, Description, URL; Page Title, Slug, Date, Author; Current User Name, Email, Role
- [Feature] **Fallback Values:** Default value when dynamic data is empty
- [Feature] **Dynamic Data Resolution API:** Backend endpoint to resolve dynamic data tags with context (page, user, site settings)
- [Feature] **Conditional Visibility:** Show/hide elements based on conditions (user auth, role, homepage, device, custom field)
- [Feature] **AND/OR Logic:** Multiple conditions with AND/OR grouping for complex visibility rules
- [Feature] **Conditions Panel:** New "Conditions" tab in element settings sidebar for managing visibility conditions
- [Feature] **Dynamic Data Store:** Zustand store for caching resolved dynamic data values
- [Feature] **DynamicText Component:** Renders text with resolved dynamic data bindings
- [Feature] **DynamicImage Component:** Renders images with resolved dynamic data source URLs

## [v0.0.15] - 2026-02-28

### Template System (Phase 10)
- **Templates Admin Page:** Separate admin page for managing templates (header, footer, 404, custom)
- **System Templates:** Header and footer templates auto-injected at page top/bottom, per-page template assignment
- **404 Template:** Custom not-found page template support
- **Section Template Library:** Save any element/group as a reusable section template with categories (Hero, Features, CTA, Contact, etc.)
- **Template Library Panel:** Browse, search, and insert saved section templates from builder sidebar
- **Save as Template:** Right-click context menu action to save selected elements as reusable templates
- **Import/Export:** JSON-based template import and export for section templates
- **Template Variables:** `{{variable_name}}` syntax in text with variable editor UI, default values, and image variable support
- **Global Elements:** Mark elements as global to sync changes across all page instances, with visual indicator badge and unlink option
- **Template Selector:** Assign header/footer/custom template per page in page settings
- **Schema Updates:** New `section_templates` and `global_elements` tables, template fields on pages table

## [v0.0.14] - 2026-02-28

### Security & Hardening
- **Session Security:** Sessions now use `crypto.randomUUID()` for token generation, sliding window expiry, and automatic cleanup via cron
- **Account Lockout:** Brute-force protection with configurable failed login attempt limits and lockout duration
- **Password Policy:** Server-side password strength validation (min 8 chars, mixed case, number)
- **Cookie Hardening:** `SameSite=Strict`, `HttpOnly`, `Secure` (in prod), proper `Path` settings
- **Input Sanitization:** Filename sanitization for uploads (stripped path traversal, UUID prefix), MIME type allowlist enforcement
- **Safe User Responses:** `passwordHash` never exposed in API responses; new `SafeUser` type across the stack
- **Rate Limiting:** Stricter limits on auth routes (10/min for login/register)

### Error Handling
- **Centralized Error System:** New `AppError` class with `formatZodError()` and route error handler for consistent `{ success, error }` responses
- **Global Error Handlers:** Fastify `setErrorHandler` and `setNotFoundHandler` for consistent JSON error responses (no HTML 404s)
- **Frontend Error Boundaries:** `AppErrorBoundary` and `BuilderErrorBoundary` using `react-error-boundary` with recovery UI
- **API Client Hardening:** 401 auto-redirect to login, 30s request timeout, retry with exponential backoff, AbortController support

### Type Safety
- **Shared Types:** New `ApiSuccessResponse<T>`, `ApiErrorResponse`, `PaginatedResponse<T>`, `SafeUser`, `PageSummary`, `MediaItem` in `packages/types`
- **Fastify Type Augmentation:** `request.user` typed as `SafeUser`, `request.sessionId` available on all authenticated routes
- **Typed API Hooks:** New `api-hooks.ts` with TanStack Query hooks for all endpoints with proper generics and cache invalidation

### Performance
- **SQLite WAL Mode:** Enabled Write-Ahead Logging for better concurrent read performance
- **Database Indexes:** Added indexes on `sessions.expires_at`, `pages.created_at`, `media.created_at`
- **Lazy Loading:** Builder, Media, and Settings pages lazy-loaded with `React.lazy` + `Suspense`
- **Session Cleanup Cron:** Automatic expired session purge every 15 minutes

### Infrastructure
- **Testing Foundation:** Vitest workspace configuration for both API and admin packages
- **Backend Tests:** Auth route tests (login, register, lockout, session expiry) and pages route tests (CRUD, pagination, slug uniqueness)
- **Frontend Tests:** API client interceptor tests
- **Graceful Shutdown:** Server properly closes DB connections and stops cron on SIGTERM/SIGINT
- **Health Check:** `/health/ready` now includes response time metrics and verified DB connectivity
- **Structured Logging:** Pino logger redacts sensitive fields (password, cookie)

### Code Quality
- **Consistent Error Shapes:** All routes use `{ success: true, data }` / `{ success: false, error }` pattern
- **Environment Config:** New env vars `SESSION_MAX_AGE_SECONDS`, `MAX_FAILED_LOGINS`, `LOCKOUT_DURATION_SECONDS`, `TRUST_PROXY`
- **DB Connection Check:** `checkConnection()` function with WAL mode for health endpoints

## [v0.0.13] - 2025-12-08

### Fixed
- **Drag & Drop Nesting:** Fixed issue where layout components (Row, Column, Div) could not be dragged or properly nested. Added missing `drag` connector to these components to ensure they function as both drop targets and draggable elements.

## [v0.0.12] - 2025-12-05

### Added
- **Single Edit Mode:** Added `editingNodeId` to builder store - only one text/heading element can be in edit mode at a time
- **Fixed Rich Text Toolbar:** New `RichTextToolbar` component that stays visible above the text editor (replaces BubbleMenu)
- **Mouse Control in Editor:** Rich text editor now allows clicking to position cursor inside text
- **Modified Props System:** 
  - New `useModifiedProps` hook for tracking which properties have been explicitly modified by users
  - `_modifiedProps` array stored alongside component props
  - `isModified()`, `setModifiedProp()`, `resetProp()` utilities
- **Settings Context Menu:** 
  - New `SettingsFieldWrapper` component with right-click context menu
  - "Reset to Default" option for modified fields
  - "Copy Value" and optional "Paste Value" functionality
  - Visual blue dot indicator for modified fields
- **Custom Transition Detection:** Components now check for user-set transitions before applying default Tailwind classes

### Fixed
- **Effect Animations:** Fixed transitions not working for size/height/width changes by adding `hasCustomTransition` flag to prevent default `transition-all duration-150` from overriding user-set CSS transitions
- **Heading Level Sizes:** H1-H6 level selector now properly updates font size based on level (36px→16px) unless explicitly modified
- **Context Menu in Canvas:** Canvas now properly shows custom context menu instead of browser default, with edit mode detection
- **Rich Text Editor:** Replaced BubbleMenu with fixed toolbar to prevent instant closing on focus/click
- **Cursor Positioning:** Fixed mouse events being blocked in rich text editor by allowing propagation in wrapper div
- **Escape Key Handling:** Added `onEscape` callback to RichTextEditor for proper exit from edit mode

### Changed
- **RichTextEditor:** Complete rewrite with fixed toolbar, proper mouse handling, and escape key support
- **Text/Heading Components:** Now use global `editingNodeId` state instead of local `isEditing`
- **Heading.settings.tsx:** Level selector now shows font sizes (H1 - 36px, H2 - 30px, etc.) and displays "(customized)" when modified
- **14+ Builder Components:** Updated to conditionally apply default transition class based on `hasCustomTransition`
  - Container, Button, Image, Link, Video, Row, Column, Section, Div, Divider, Spacer, IconBox, List, Icon, HTMLBlock

### Technical
- Added `hasCustomTransition` boolean to `useAdvancedStyling` hook return value
- Created `hooks/index.ts` barrel export for builder hooks
- Enhanced `ContextMenu` with editingNodeId check and toast notifications
- Added `onContextMenu` handler to Canvas to prevent browser default menu

---

## [v0.0.11] - 2025-12-04

### Added
- **Rich Text Editing (Phase 8):** TipTap-based inline text editing for Text and Heading components
- **RichTextEditor Component:** Full TipTap wrapper with StarterKit, Link, TextAlign, Underline, Placeholder, TextStyle, and Color extensions
- **TextBubbleMenu:** Floating toolbar with Bold, Italic, Underline, Strikethrough, Link, Alignment, Lists, Headings, and clear formatting
- **LinkDialog:** Popover form for creating/editing links with URL input and target selection
- **CodeEditor Component:** Lazy-loaded Monaco Editor for syntax-highlighted HTML/CSS/JavaScript editing
- **HTMLBlock Monaco Integration:** Replaced textarea with tabbed Monaco editors for HTML, CSS, and JS with syntax highlighting
- **Element Defaults System:** `utils/elementDefaults.ts` for theme-based default values per component type
- **Modified Props Tracking:** `types/modifiedProps.ts` for tracking user-modified vs default values with merge helpers
- **ARIA Presets:** Enhanced AttributesTab with collapsible Accessibility Presets section including:
  - ARIA role dropdown with 20+ common role presets (button, navigation, dialog, etc.)
  - ARIA state selectors (aria-expanded, aria-selected, aria-checked, aria-disabled, aria-hidden, aria-pressed, aria-current, aria-live)
  - aria-label and aria-describedby quick input fields

### Changed
- **Text Component:** Now supports inline rich text editing via double-click, stores `htmlContent` alongside plain `text`
- **Heading Component:** Inline editing in minimal mode (no heading levels in toolbar since component manages level)
- **HTMLBlock Settings:** Tabbed interface (HTML/CSS/JS) with Monaco editors instead of plain textareas
- **API Types:** Unified theme types between api.ts and global/types.ts to avoid type mismatches

### Technical
- Added TipTap dependencies: @tiptap/react, @tiptap/starter-kit, @tiptap/extension-link, @tiptap/extension-text-align, @tiptap/extension-underline, @tiptap/extension-placeholder, @tiptap/extension-text-style, @tiptap/extension-color, @tiptap/extension-bubble-menu, @tiptap/extension-floating-menu
- Added Monaco Editor: @monaco-editor/react, monaco-editor (dev)
- Editor barrel export at `components/builder/editor/index.ts`
- Double-click to edit pattern for Text/Heading with visual hints
- Craft.js event propagation handling in editor components to prevent drag interference

---

## [v0.0.10] - 2025-12-04

### Added
- **Responsive Design System:** Complete per-breakpoint styling infrastructure inspired by Bricks Builder
- **Breakpoint Store:** Zustand store with persist for current breakpoint, orientation, and device frame state
- **Breakpoint Types:** BreakpointId type, Breakpoint interface, ResponsiveValue<T> generic
- **BreakpointSelector:** TopBar component with Monitor/Tablet/Smartphone icons, orientation toggle
- **DeviceFrame:** Visual phone/tablet bezel around canvas with accurate dimensions
- **ResponsiveWrapper:** HOC making any input responsive-aware with inheritance support
- **ResponsiveIndicator:** Blue dot indicator showing breakpoint overrides with reset functionality
- **Global Settings Panel:** Slide-out panel for site-wide design settings with 5 tabs:
  - ColorsTab: Color palette management by category with HexColorPicker
  - TypographyTab: Font families, base size, heading sizes with responsive values
  - ElementsTab: Default styles for buttons, links, containers, forms
  - BreakpointsTab: Editable min/max width with visual indicator bars
  - SpacingTab: Base unit slider, spacing scale preview, CSS custom properties
- **Page Settings Panel:** Slide-out panel for page-specific settings with 4 tabs:
  - GeneralTab: Header/footer toggles, full width, background color
  - SeoTab: Meta title/description with character counters, noIndex/noFollow, canonical URL, Google preview
  - SocialTab: Open Graph and Twitter Card settings with image upload
  - CustomCodeTab: Custom CSS, JS (head/body), external resources
- **Theme API Routes:** `/theme` GET/PUT for global settings, `/theme/page/:pageId` GET/PUT for page settings
- **Theme Database Tables:** `theme_settings` and `page_settings` tables with JSON storage
- **Global Settings Store:** Zustand store for theme and page settings with API integration
- **Switch UI Component:** Radix UI switch component for toggle controls
- **Default Theme Auto-Creation:** Backend automatically creates default theme settings on first access

### Fixed
- **Margin/Padding Styling:** Added `ensureUnit()` helper to properly handle numeric values without units (e.g., "10" → "10px")
- **Zero Value Handling:** Added `isZeroValue()` helper to skip zero values in margin/padding to avoid unnecessary CSS
- **Landscape Orientation:** Updated `getCanvasWidth()` and added `getCanvasHeight()` to properly swap dimensions in landscape mode
- **Theme Settings Loading:** Theme settings now auto-create defaults if none exist (returns 200 instead of 404)
- **Builder Initialization:** Theme settings now load on Builder mount for early access to global defaults

### Changed
- **TopBar:** Replaced viewport selector with BreakpointSelector, added gear icon for Global Settings, document icon for Page Settings
- **Canvas:** Integrated DeviceFrame component, uses breakpointStore instead of builder store viewport, dynamic height based on orientation
- **API Client:** Added theme endpoints (get, update, getPageSettings, updatePageSettings)

### Technical
- All package.json versions updated from 0.0.5 to 0.0.10
- Added @radix-ui/react-switch dependency
- New responsive system helpers: isResponsiveValue, getBreakpointValue, setBreakpointValue, removeBreakpointValue, hasBreakpointOverride
- Deep merge utility for nested settings updates in theme routes
- Default theme settings with colors, typography, elements, breakpoints, and spacing

---

## [v0.0.8] - 2025-12-04

### Added
- **Element Settings Sidebar:** Bricks-style icon sidebar navigation with tabs for Content, General, Layout, Typography, Background, Border, Effects, Transform
- **GeneralSettingsTab:** Element metadata management including:
  - Custom element name (editable, displayed in structure tree)
  - Unique element ID (readonly, with copy button)
  - Component type badge with color coding
  - CSS class management (create, add, remove classes)
- **CSS Class System:** 
  - Zustand store for global class management with persistence
  - Create classes from current element styling
  - Apply multiple classes to elements
  - Class search and category organization
- **UnitInput Component:** Number input with unit selector (px, %, em, rem, vh, vw, auto) for dimensions and spacing
- **PseudoStateSelector:** Visual selector for default, hover, active, focus states in style tabs
- **Structure Tree Enhancements:**
  - Inline element renaming with pencil icon
  - Custom names displayed with component type badge
  - More component icons (Section, Row, Column, Divider, Spacer, Video, etc.)

### Changed
- **RightSidebar:** Simplified to delegate layout to settings components
- **Container.settings.tsx:** Migrated to new ElementSettingsSidebar with icon tabs
- **Div.settings.tsx:** Migrated to new ElementSettingsSidebar with icon tabs
- **StructureTree:** Enhanced with inline editing, custom names, and more icons

---

## [v0.0.7] - 2025-12-04

### Added
- **Advanced Styling System:** Complete Bricks-level style controls infrastructure
- **Style Types:** Comprehensive TypeScript interfaces for all styling options
- **GradientInput:** Linear/radial gradient picker with angle and color stops
- **BoxShadowInput:** Multiple shadows with inset, offset, blur, spread controls
- **BorderInput:** Per-side border control with width, style, color, radius
- **TransformInput:** Translate, Rotate, Scale, Skew with units and origin selector
- **FilterInput:** CSS filters (blur, brightness, contrast, grayscale, saturate, hue-rotate, invert, sepia)
- **BackdropFilterInput:** Glass effect controls (blur, brightness, contrast)
- **TransitionInput:** Property, duration, timing function, delay with live preview
- **LayoutSettingsTab:** Position, display, flex, dimensions, margin/padding, overflow
- **BackgroundSettingsTab:** Color, gradient, image, video, overlay with full controls
- **TypographySettingsTab:** Font family, size, weight, style, spacing, alignment, decoration, text shadows
- **SettingsTabsWrapper:** Master container with Content/Style tabs and pseudo state selector
- **useAdvancedStyling Hook:** Read/write advanced styling props with CSS conversion
- **styleToCSS Utility:** Convert styling objects to CSSProperties
- **Pseudo State Support:** Default, hover, active, focus states in style editor

### Fixed
- **Video Edit Mode:** Added overlay layer to intercept clicks for element selection in edit mode

---

## [v0.0.5] - 2025-11-30

### Added
- **Visual Builder Engine:** Full Craft.js integration for drag-and-drop page building
- **Base Components:** Container, Text, Heading, Image, Button, HTMLBlock builder components
- **Editor Layout:** TopBar, LeftSidebar (Toolbox), RightSidebar (Inspector), Canvas
- **Settings Inspector:** Component property editors with ColorInput, SpacingInput, ClassInput
- **Layers Panel:** Visual component tree using @craftjs/layers
- **Undo/Redo:** Built-in history navigation with keyboard shortcuts (Ctrl+Z/Ctrl+Y)
- **Auto-Save:** Debounced auto-save with visual indicator (configurable)
- **Manual Save:** Explicit save button with loading state
- **Viewport Modes:** Desktop, Tablet, Mobile responsive preview
- **Builder Store:** Zustand store for editor state management
- **Page Builder Hook:** React Query integration for page loading/saving
- **Radix UI Components:** Slider, Accordion, Popover, Tooltip primitives
- **DOMPurify:** HTML sanitization for HTMLBlock security

### Fixed
- **Media Upload Route:** Changed `/media/upload` to `/media` to match backend
- **Page Types:** Unified page types to `['page', 'post', 'template']` across frontend and backend
- **Upload Progress:** Fixed progress indicator not clearing on error

### Changed
- Updated API page types schema to include 'post' and 'template'
- Enhanced contentJson handling for Craft.js serialization

---

## [v0.0.4] - 2025-11-30

### Added
- **Pages System:** Full CRUD API for pages with slug auto-generation
- **Media Library:** File upload system with local storage and S3-compatible structure
- **Settings Management:** Site-wide settings API (title, description, favicon)
- **Database Schema:** Added `pages` and `media` tables
- **Pages Routes:** `/pages` CRUD endpoints with Zod validation
- **Media Routes:** `/media` upload, list, delete endpoints with multipart support
- **Settings Routes:** `/settings` get/update endpoints
- **Admin Pages List:** Data table with create/edit/delete actions
- **Admin Media Library:** Grid view with drag-drop upload
- **Admin Settings Page:** Site configuration form
- **Sidebar Navigation:** Full dashboard navigation component

### Changed
- Updated API entry point with multipart support and new routes
- Enhanced API client with pages, media, settings methods
- Updated App.tsx with new routes and layout

---

## [v0.0.3] - 2025-11-30

### Added
- **Authentication System:** Implemented full auth with sessions and HTTP-Only cookies
- **Password Hashing:** Added bcrypt password utilities
- **Auth Routes:** Created `/auth/login`, `/auth/register`, `/auth/logout`, `/auth/me` endpoints
- **Auth Middleware:** Created `requireAuth` middleware for protected routes
- **Security Headers:** Added `@fastify/helmet` for security headers
- **Rate Limiting:** Added `@fastify/rate-limit` for brute force protection
- **Sessions Table:** Added sessions table to database schema
- **Login Page:** Created login page with form validation
- **Protected Routes:** Created ProtectedRoute wrapper component
- **Auth Store:** Created Zustand store for auth state management
- **API Client:** Created fetch wrapper with credentials support
- **Dashboard Page:** Created placeholder dashboard page

### Changed
- Updated API entry point with security plugins
- Updated environment validation for auth secrets

---

## [v0.0.2] - 2025-11-30

### Added
- **Database Setup:** Initialized Drizzle ORM with SQLite (better-sqlite3)
- **Database Schema:** Created `users` and `site_settings` tables
- **Environment Validation:** Added Zod schema for environment variables
- **Health Check Routes:** Added `/health`, `/health/live`, `/health/ready` endpoints
- **Shadcn/UI Setup:** Configured `cn()` utility and CSS variables
- **Shared Packages:** Created `@pagepress/db` and `@pagepress/types` packages
- **Docker Configuration:** Added `docker-compose.yml` and Dockerfiles
- **Button Component:** First Shadcn UI component

### Changed
- Updated API entry point with proper logging and environment validation
- Enhanced Tailwind CSS configuration with Shadcn theme variables
- Updated App.tsx with system status dashboard

---

## [v0.0.1] - 2025-11-29

### Added
- Initial project scaffolding
- Monorepo setup with pnpm workspaces
- Basic Fastify server
- Basic Vite + React + Tailwind admin panel
