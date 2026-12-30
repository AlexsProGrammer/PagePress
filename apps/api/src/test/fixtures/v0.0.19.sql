-- A database as PagePress 0.0.19 created it (its own start code, commit 78c7bdb), with test data.
-- Do not regenerate it from current code.

PRAGMA foreign_keys=OFF;

CREATE TABLE users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT DEFAULT 'editor' NOT NULL,
      failed_login_attempts INTEGER DEFAULT 0 NOT NULL,
      locked_at INTEGER,
      created_at INTEGER DEFAULT (unixepoch()) NOT NULL,
      updated_at INTEGER DEFAULT (unixepoch()) NOT NULL
    , role_id TEXT REFERENCES roles(id) ON DELETE SET NULL, avatar_url TEXT);
CREATE TABLE sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_agent TEXT,
      ip_address TEXT,
      expires_at INTEGER NOT NULL,
      created_at INTEGER DEFAULT (unixepoch()) NOT NULL
    );
CREATE INDEX idx_sessions_user_id ON sessions(user_id)
  ;
CREATE INDEX idx_sessions_expires_at ON sessions(expires_at)
  ;
CREATE TABLE pages (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      content_json TEXT,
      published INTEGER DEFAULT 0 NOT NULL,
      type TEXT DEFAULT 'page' NOT NULL,
      author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER DEFAULT (unixepoch()) NOT NULL,
      updated_at INTEGER DEFAULT (unixepoch()) NOT NULL
    , template_type TEXT, header_template_id TEXT, footer_template_id TEXT, is_homepage INTEGER DEFAULT 0 NOT NULL);
CREATE INDEX idx_pages_slug ON pages(slug)
  ;
CREATE INDEX idx_pages_type ON pages(type)
  ;
CREATE INDEX idx_pages_published ON pages(published)
  ;
CREATE TABLE media (
      id TEXT PRIMARY KEY,
      filename TEXT NOT NULL,
      original_name TEXT NOT NULL,
      url TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size INTEGER NOT NULL,
      alt_text TEXT,
      uploaded_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER DEFAULT (unixepoch()) NOT NULL
    );
CREATE INDEX idx_media_uploaded_by ON media(uploaded_by)
  ;
CREATE INDEX idx_media_created_at ON media(created_at)
  ;
CREATE INDEX idx_pages_created_at ON pages(created_at)
  ;
CREATE TABLE site_settings (
      key TEXT PRIMARY KEY,
      value TEXT,
      updated_at INTEGER DEFAULT (unixepoch()) NOT NULL
    );
CREATE TABLE theme_settings (
      id TEXT PRIMARY KEY DEFAULT 'default',
      settings TEXT,
      updated_at INTEGER DEFAULT (unixepoch()) NOT NULL
    );
CREATE TABLE page_settings (
      page_id TEXT PRIMARY KEY REFERENCES pages(id) ON DELETE CASCADE,
      settings TEXT,
      updated_at INTEGER DEFAULT (unixepoch()) NOT NULL
    );
CREATE TABLE section_templates (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      category TEXT DEFAULT 'other' NOT NULL,
      content_json TEXT NOT NULL,
      thumbnail TEXT,
      created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER DEFAULT (unixepoch()) NOT NULL,
      updated_at INTEGER DEFAULT (unixepoch()) NOT NULL
    );
CREATE INDEX idx_section_templates_category ON section_templates(category)
  ;
CREATE INDEX idx_section_templates_created_at ON section_templates(created_at)
  ;
CREATE TABLE global_elements (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      content_json TEXT NOT NULL,
      created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER DEFAULT (unixepoch()) NOT NULL,
      updated_at INTEGER DEFAULT (unixepoch()) NOT NULL
    );
CREATE INDEX idx_pages_template_type ON pages(template_type)
  ;
CREATE TABLE roles (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      description TEXT,
      permissions TEXT NOT NULL DEFAULT '{}',
      is_system INTEGER DEFAULT 0 NOT NULL,
      created_at INTEGER DEFAULT (unixepoch()) NOT NULL,
      updated_at INTEGER DEFAULT (unixepoch()) NOT NULL
    );
CREATE TABLE invites (
      id TEXT PRIMARY KEY,
      token TEXT NOT NULL UNIQUE,
      email TEXT,
      role TEXT DEFAULT 'editor' NOT NULL,
      used_at INTEGER,
      used_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL,
      created_at INTEGER DEFAULT (unixepoch()) NOT NULL
    );
CREATE INDEX idx_invites_token ON invites(token)
  ;
CREATE TABLE activity_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      username TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT,
      entity_id TEXT,
      entity_name TEXT,
      details TEXT,
      ip_address TEXT,
      created_at INTEGER DEFAULT (unixepoch()) NOT NULL
    );
CREATE INDEX idx_activity_logs_user_id ON activity_logs(user_id)
  ;
CREATE INDEX idx_activity_logs_created_at ON activity_logs(created_at)
  ;
CREATE INDEX idx_activity_logs_action ON activity_logs(action)
  ;

INSERT INTO users (id, username, email, password_hash, role, failed_login_attempts, locked_at, created_at, updated_at, role_id, avatar_url) VALUES ('user-owner', 'owner', 'owner@example.test', 'hash-1', 'super_admin', 0, NULL, 1767000000, 1767000000, NULL, NULL);
INSERT INTO users (id, username, email, password_hash, role, failed_login_attempts, locked_at, created_at, updated_at, role_id, avatar_url) VALUES ('user-editor', 'editor', 'editor@example.test', 'hash-2', 'editor', 3, 1767000000, 1767000000, 1767000000, 'role-custom', '/uploads/a.png');
INSERT INTO sessions (id, user_id, user_agent, ip_address, expires_at, created_at) VALUES ('session-1', 'user-owner', 'agent', '127.0.0.1', 4000000000, 1767000000);
INSERT INTO pages (id, title, slug, content_json, published, type, author_id, created_at, updated_at, template_type, header_template_id, footer_template_id, is_homepage) VALUES ('e003ed6e-f16d-4cb8-b036-f14b9de8b8e3', 'Home', 'home', '{"ROOT":{"type":{"resolvedName":"Container"},"isCanvas":true,"props":{"style":{"desktop":{"maxWidth":"1200px","margin":"0 auto","padding":"80px 40px"}}},"displayName":"Container","custom":{},"hidden":false,"nodes":["heading1","text1"],"linkedNodes":{}},"heading1":{"type":{"resolvedName":"Heading"},"isCanvas":false,"props":{"text":"Welcome to PagePress","level":"h1","style":{"desktop":{"textAlign":"center","marginBottom":"24px","fontSize":"48px","fontWeight":"700"}}},"displayName":"Heading","custom":{},"hidden":false,"nodes":[],"linkedNodes":{},"parent":"ROOT"},"text1":{"type":{"resolvedName":"Text"},"isCanvas":false,"props":{"text":"This is your homepage. Edit it in the page builder to add your own content.","style":{"desktop":{"textAlign":"center","fontSize":"18px","color":"#64748b","lineHeight":"1.6"}}},"displayName":"Text","custom":{},"hidden":false,"nodes":[],"linkedNodes":{},"parent":"ROOT"}}', 1, 'page', 'user-owner', 1798632003, 1798632003, NULL, NULL, NULL, 1);
INSERT INTO pages (id, title, slug, content_json, published, type, author_id, created_at, updated_at, template_type, header_template_id, footer_template_id, is_homepage) VALUES ('page-about', 'Über ''uns''', 'about', '{"ROOT":{"type":{"resolvedName":"Container"},"props":{},"nodes":[]}}', 0, 'page', 'user-editor', 1767000000, 1767000000, NULL, 'tpl-header', NULL, 0);
INSERT INTO pages (id, title, slug, content_json, published, type, author_id, created_at, updated_at, template_type, header_template_id, footer_template_id, is_homepage) VALUES ('tpl-header', 'Header', 'header', NULL, 1, 'template', 'user-owner', 1767000000, 1767000000, 'header', NULL, NULL, 0);
INSERT INTO media (id, filename, original_name, url, mime_type, size, alt_text, uploaded_by, created_at) VALUES ('media-1', 'a.png', 'Logo.png', '/uploads/a.png', 'image/png', 123, 'Logo', 'user-editor', 1767000000);
INSERT INTO site_settings (key, value, updated_at) VALUES ('siteTitle', '"My site"', 1767000000);
INSERT INTO theme_settings (id, settings, updated_at) VALUES ('default', '{"colors":[{"id":"primary","name":"Primary","value":"#3b82f6","category":"primary"},{"id":"secondary","name":"Secondary","value":"#64748b","category":"secondary"},{"id":"accent","name":"Accent","value":"#8b5cf6","category":"accent"},{"id":"background","name":"Background","value":"#ffffff","category":"neutral"},{"id":"foreground","name":"Foreground","value":"#0f172a","category":"neutral"}],"typography":{"fontFamily":{"heading":"system-ui","body":"system-ui"},"baseFontSize":16,"headingSizes":{"h1":{"desktop":"3rem"},"h2":{"desktop":"2.25rem"},"h3":{"desktop":"1.875rem"},"h4":{"desktop":"1.5rem"},"h5":{"desktop":"1.25rem"},"h6":{"desktop":"1rem"}},"bodyLineHeight":1.6,"headingLineHeight":1.2},"elements":{"button":{"padding":"12px 24px","borderRadius":"6px","fontSize":"14px"},"link":{"color":"#3b82f6","hoverColor":"#2563eb","textDecoration":"none"},"container":{"maxWidth":"1280px","padding":"16px"},"form":{"inputPadding":"8px 12px","inputBorderRadius":"4px","inputBorderColor":"#e5e7eb"}},"breakpoints":[{"id":"desktop","label":"Desktop","maxWidth":null,"minWidth":993},{"id":"tablet","label":"Tablet","maxWidth":992,"minWidth":769},{"id":"mobile","label":"Mobile","maxWidth":768,"minWidth":480},{"id":"mobilePortrait","label":"Mobile Portrait","maxWidth":479,"minWidth":0}],"spacing":{"base":4,"scale":[0.25,0.5,1,1.5,2,3,4,6,8,12,16]}}', 1798632003);
INSERT INTO page_settings (page_id, settings, updated_at) VALUES ('page-about', '{"seo":{"title":"About"}}', 1767000000);
INSERT INTO section_templates (id, name, description, category, content_json, thumbnail, created_by, created_at, updated_at) VALUES ('section-1', 'Hero', NULL, 'hero', '{}', NULL, 'user-editor', 1767000000, 1767000000);
INSERT INTO global_elements (id, name, content_json, created_by, created_at, updated_at) VALUES ('global-1', 'Banner', '{}', 'user-owner', 1767000000, 1767000000);
INSERT INTO roles (id, name, description, permissions, is_system, created_at, updated_at) VALUES ('role_admin', 'Admin', 'Full access to all features', '{"pages.create":true,"pages.read":true,"pages.update":true,"pages.delete":true,"media.create":true,"media.read":true,"media.delete":true,"templates.create":true,"templates.read":true,"templates.update":true,"templates.delete":true,"settings.read":true,"settings.update":true,"users.create":true,"users.read":true,"users.update":true,"users.delete":true,"roles.create":true,"roles.read":true,"roles.update":true,"roles.delete":true,"invites.create":true,"invites.read":true,"invites.delete":true,"logs.read":true}', 1, 1798632003, 1798632003);
INSERT INTO roles (id, name, description, permissions, is_system, created_at, updated_at) VALUES ('role_editor', 'Editor', 'Can manage pages and media', '{"pages.create":true,"pages.read":true,"pages.update":true,"pages.delete":true,"media.create":true,"media.read":true,"media.delete":true,"templates.create":true,"templates.read":true,"templates.update":true,"templates.delete":true,"settings.read":true}', 1, 1798632003, 1798632003);
INSERT INTO roles (id, name, description, permissions, is_system, created_at, updated_at) VALUES ('role_viewer', 'Viewer', 'Read-only access', '{"pages.read":true,"media.read":true,"templates.read":true,"settings.read":true}', 1, 1798632003, 1798632003);
INSERT INTO roles (id, name, description, permissions, is_system, created_at, updated_at) VALUES ('role-custom', 'Writer', NULL, '{"pages.read":true}', 0, 1798632003, 1798632003);
INSERT INTO invites (id, token, email, role, used_at, used_by, created_by, expires_at, created_at) VALUES ('invite-1', 'token-1', 'new@example.test', 'editor', NULL, NULL, 'user-owner', 4000000000, 1767000000);
INSERT INTO activity_logs (id, user_id, username, action, entity_type, entity_id, entity_name, details, ip_address, created_at) VALUES ('log-1', 'user-owner', 'owner', 'page.create', 'page', 'page-about', 'About', '{"a":1}', '127.0.0.1', 1767000000);

PRAGMA foreign_keys=ON;
