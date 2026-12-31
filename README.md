# PagePress

![License](https://img.shields.io/badge/license-GPL_v3-blue.svg)
![Stack](https://img.shields.io/badge/stack-React_Vite_Fastify_Drizzle-green.svg)
![Status](https://img.shields.io/badge/status-Alpha_Development-orange.svg)

**PagePress** is a self-hosted website builder: a visual editor in the style of Oxygen or Bricks, on a
TypeScript, Vite and SQLite stack. One container serves your website and its admin.

It is in alpha. Make backups, and read the [changelog](CHANGELOG.md) before an update.

![The page builder](docs/screenshots/builder.png)

![The list of pages](docs/screenshots/pages.png)

---

## ⚡ Quick Start

With Docker, to try it on your own computer:

```bash
git clone https://github.com/AlexsdeG/PagePress.git pagepress
cd pagepress
cp .env.example .env
sed -i "s/^COOKIE_SECRET=.*/COOKIE_SECRET=$(openssl rand -hex 32)/" .env
docker compose up -d --build --wait
docker compose logs pagepress | grep "setup token"
```

Open [http://localhost:3000/pp-admin/setup](http://localhost:3000/pp-admin/setup) and enter the token.

For a server with a domain, HTTPS, updates, backup and restore, see **[Install.md](Install.md)**.

---

## 🚀 Features

- **⚡ Blazing Fast:** Built on **Fastify** (Backend) and **Vite** (Frontend).
- **🎨 Visual Editor:** Drag-and-drop page building powered by **Craft.js**.
- **🔒 Secure by Design:** Strict TypeScript, **Zod** validation, permissions and roles checked on the server.
- **🧱 Headless Architecture:** The CMS (Admin) is decoupled from the Renderer (Public Site).
- **💾 Lightweight DB:** Uses **Drizzle ORM** with **SQLite** for instant setup and portability.
- **🐳 Docker Ready:** One container and one data folder.
- **🛠 Extensible:** "Plugin-first" architecture for custom components and logic.

---

## 🛠️ The Tech Stack

We use the "Modern Performance Stack":

| Domain | Technology | Why? |
| :--- | :--- | :--- |
| **Monorepo** | **pnpm Workspaces** | Efficient dependency management. |
| **Backend** | **Fastify** + Node.js | significantly faster than Express. |
| **Database** | **SQLite** + **Drizzle ORM** | Zero-dependency, type-safe SQL. |
| **Frontend** | **React** + **Vite** | Industry standard SPA framework. |
| **Styling** | **Tailwind CSS** + **Shadcn/UI** | Utility-first styling with accessible components. |
| **Builder** | **Craft.js** | The core engine for the visual editor. |
| **Validation** | **Zod** | Runtime schema validation. |

---

## 📂 Project Structure

PagePress uses a Monorepo structure to share types and logic.

```text
/pagepress
├── /apps
│   ├── /api            # Fastify: API, public site, built admin (Port 3000)
│   └── /admin          # React Admin Panel & Builder (Port 5173)
├── /packages
│   ├── /types          # Shared TypeScript Interfaces & Zod Schemas
│   ├── /blocks         # Every block once, for the builder and the public site
│   └── /plugin-sdk     # What plugins build on: hooks and the plugin interface
├── Dockerfile          # The one production image
├── docker-compose.yml  # Runs it
└── pnpm-workspace.yaml # Workspace Config
```

---

## 🧑‍💻 Development

You need **Node.js 22.13+** and **pnpm**.

```bash
pnpm install
pnpm dev
```

- **Admin/Builder:** [http://localhost:5173/pp-admin/](http://localhost:5173/pp-admin/)
- **API and public site:** [http://localhost:3000](http://localhost:3000)

Create the first account at `/pp-admin/setup`. In development the setup token is filled in for you.
Settings go into `apps/api/.env`, see [.env.example](.env.example).

`pnpm build`, `pnpm lint`, `pnpm test` and `pnpm test:e2e` check a change.
`./scripts/docker-smoke.sh` builds the image and checks that data survives a new container.

---

## 🗂️ Content Types

Under **Content types** in the admin, make your own kinds of content, such as projects or jobs. Each type gets its own menu entry, list and form, and its own permissions on the Roles page. Entries of public types appear at `/<type>/<address>` and in the sitemap. Posts are the built-in type `post`.

The search values of entries are kept in a separate index. If filtering ever shows wrong results, rebuild it with `pnpm --filter api rebuild-index`.

## 🔁 Loops, Templates and Search

The **Query Loop** block repeats a design for every entry. Under **Templates**, make designs for single entries, archives, categories, search results, headers and footers, and say where each is used ("Use for" and "Except"); the most specific one wins. The site search is at `/search`, and posts have an RSS feed at `<blog path>/feed.xml` once the Site URL is set.

## 🧩 Blocks and starter layouts

New pages can start with a ready made layout, and the builder's **Templates** panel has sections to insert. They follow your theme. Besides the basic blocks there are Grid, Accordion, Tabs, Modal, Video Popup, Gallery, Slider, Tooltip, Alert, Progress Bar, Counter, Table and Map.

## ✉️ Forms

Add a **Form** block to a page, put fields, rows and a send button inside, and publish. Set in its settings who gets an email (`{{name}}` inserts a field, `{{all}}` all of them), a confirmation to the sender, a page to go to, a webhook or a draft entry. Messages are under **Form messages** in the admin, also when email is down. Files that visitors send are kept in `data/form-uploads`, which is not public. Spam protection works without outside services; Cloudflare Turnstile can be switched on. If PagePress runs behind a proxy, set `TRUST_PROXY`, or all visitors share one sending limit.

## 🧭 Menus

Under **Menus**, build the navigation of the site: pages, posts and content, own links and headings, up to 3 levels, by drag and drop. Entries follow their page when it is renamed, and pages that are offline or deleted are not shown. Put a menu on a page or header with the **Nav Menu** block, which has a mobile menu. The **Breadcrumbs** and **Offcanvas** blocks belong to the same group. Plugins add entries with the filter `menu.items`.

## ✉️ Email and Background Tasks

Set up the mail server under **Email** in the admin (super admins), then send a test email. It is used for password resets, invites and the confirmation of a new address. Set the Site URL (Settings → General) or `PUBLIC_URL`, because links in emails start with it. In development nothing is sent: emails are shown under Email → Log.

Scheduled pages, the cleanup and a daily backup run inside the server, without anything else to set up.

## 🔌 API, Webhooks, Import and Export

- **API:** make a key under **API and webhooks** and send it as `Authorization: Bearer pp_…` to `/api/v1`. The documentation is at `/api/v1/docs`, the OpenAPI file at `/api/v1/openapi.json`. A key never does more than the person who made it.
- **Webhooks:** signed messages when content changes. Check `X-PagePress-Signature` (`t=<seconds>,v1=<HMAC-SHA256 of "t.body">`) and refuse old times.
- **Move a site:** under **Import and export**, download one file and import it elsewhere. You get a report first. Users, members, orders, messages, scripts, fonts and secrets are not in it; use a backup for a full copy.
- **WordPress:** import the file of Tools → Export. Running it again adds only what is missing.

## 🌍 Several Languages

Add languages under **Settings → General**, then use **Translations** on a page, entry, menu, template or global element. A translation starts as a draft with the same design and lives at an address with the language in front, such as `/en/about-us`. Put the **Language Switcher** block into your header. The admin itself is in English and German (**Profile**).

## 🧩 Plugins

Super admins manage plugins under **Plugins** in the admin. The **Shop** plugin (products, cart, checkout with Stripe and bank transfer, and orders) is built by `pnpm build`; install `plugins/shop/shop-0.5.0.zip` there. To write one, see [docs/plugins](docs/plugins/start.md).

## 💾 Backups and Resets

A backup is one `.tar` file in `data/backups` (next to the database). It holds the database, the uploads, the fonts, and a manifest with the checksum of each file. It contains password hashes and personal data, so keep it private.

- **Make one:** `pnpm backup`, or Settings → System → "Make backup now" (super admins).
- **Download or delete:** Settings → System. Downloads are only for super admins.
- **Restore:** stop the server, then `pnpm restore <file>` (with Docker, see [Install.md](Install.md#restore)). The restore checks the version and every checksum before it replaces anything, and keeps the state it replaced as a backup. Add `--yes` to skip the confirmation.
- **Resets** (Settings → System) each make a backup first. If the backup fails, nothing is reset. Type the site name to confirm.
  - *Pages*: pages, posts and redirects.
  - *Media*: the library files, folders and versions.
  - *Content*: everything except users and roles.
  - *Factory reset*: everything, and all other users. Your account is kept.
- **Complete wipe from the command line:** `./reset-pagepress.sh`. It makes a backup first, stops only the processes that run from this folder, and keeps `node_modules`.

The activity log records every change to pages, templates, media, classes, the theme, settings, redirects and resets. Autosaves are not logged. Entries are kept for 180 days; set `ACTIVITY_LOG_DAYS` to change that.

## 📄 License

GPL v3 (only that version), see [LICENSE](LICENSE).

## 🤝 Contributing

1. Fork the repo.
2. Create your feature branch (`git checkout -b feature/amazing-feature`).
3. Commit your changes (`git commit -m 'Add amazing feature'`).
4. Push to the branch (`git push origin feature/amazing-feature`).
5. Open a Pull Request.

---

**PagePress** — *Build Faster. Load Faster.*
