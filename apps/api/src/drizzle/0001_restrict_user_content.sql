-- Foreign keys on users go from cascade to restrict for pages, media, section templates and
-- global elements. The other tables are rebuilt too, because databases made before migrations
-- differ from the baseline (autoindexes instead of named unique indexes, column order).
-- Foreign keys must be off while this runs, or dropping a table deletes the rows that
-- depend on it. lib/migrate.ts takes care of that.
CREATE TABLE `__new_global_elements` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`content_json` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
INSERT INTO `__new_global_elements`("id", "name", "content_json", "created_by", "created_at", "updated_at") SELECT "id", "name", "content_json", "created_by", "created_at", "updated_at" FROM `global_elements`;
--> statement-breakpoint
DROP TABLE `global_elements`;
--> statement-breakpoint
ALTER TABLE `__new_global_elements` RENAME TO `global_elements`;
--> statement-breakpoint
CREATE TABLE `__new_media` (
	`id` text PRIMARY KEY NOT NULL,
	`filename` text NOT NULL,
	`original_name` text NOT NULL,
	`url` text NOT NULL,
	`mime_type` text NOT NULL,
	`size` integer NOT NULL,
	`alt_text` text,
	`uploaded_by` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`uploaded_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
INSERT INTO `__new_media`("id", "filename", "original_name", "url", "mime_type", "size", "alt_text", "uploaded_by", "created_at") SELECT "id", "filename", "original_name", "url", "mime_type", "size", "alt_text", "uploaded_by", "created_at" FROM `media`;
--> statement-breakpoint
DROP TABLE `media`;
--> statement-breakpoint
ALTER TABLE `__new_media` RENAME TO `media`;
--> statement-breakpoint
CREATE INDEX `idx_media_uploaded_by` ON `media` (`uploaded_by`);
--> statement-breakpoint
CREATE INDEX `idx_media_created_at` ON `media` (`created_at`);
--> statement-breakpoint
CREATE TABLE `__new_pages` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`slug` text NOT NULL,
	`content_json` text,
	`published` integer DEFAULT false NOT NULL,
	`is_homepage` integer DEFAULT false NOT NULL,
	`type` text DEFAULT 'page' NOT NULL,
	`template_type` text,
	`header_template_id` text,
	`footer_template_id` text,
	`author_id` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
INSERT INTO `__new_pages`("id", "title", "slug", "content_json", "published", "is_homepage", "type", "template_type", "header_template_id", "footer_template_id", "author_id", "created_at", "updated_at") SELECT "id", "title", "slug", "content_json", "published", "is_homepage", "type", "template_type", "header_template_id", "footer_template_id", "author_id", "created_at", "updated_at" FROM `pages`;
--> statement-breakpoint
DROP TABLE `pages`;
--> statement-breakpoint
ALTER TABLE `__new_pages` RENAME TO `pages`;
--> statement-breakpoint
CREATE UNIQUE INDEX `pages_slug_unique` ON `pages` (`slug`);
--> statement-breakpoint
CREATE INDEX `idx_pages_slug` ON `pages` (`slug`);
--> statement-breakpoint
CREATE INDEX `idx_pages_type` ON `pages` (`type`);
--> statement-breakpoint
CREATE INDEX `idx_pages_published` ON `pages` (`published`);
--> statement-breakpoint
CREATE INDEX `idx_pages_created_at` ON `pages` (`created_at`);
--> statement-breakpoint
CREATE INDEX `idx_pages_template_type` ON `pages` (`template_type`);
--> statement-breakpoint
CREATE TABLE `__new_section_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`category` text DEFAULT 'other' NOT NULL,
	`content_json` text NOT NULL,
	`thumbnail` text,
	`created_by` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
INSERT INTO `__new_section_templates`("id", "name", "description", "category", "content_json", "thumbnail", "created_by", "created_at", "updated_at") SELECT "id", "name", "description", "category", "content_json", "thumbnail", "created_by", "created_at", "updated_at" FROM `section_templates`;
--> statement-breakpoint
DROP TABLE `section_templates`;
--> statement-breakpoint
ALTER TABLE `__new_section_templates` RENAME TO `section_templates`;
--> statement-breakpoint
CREATE INDEX `idx_section_templates_category` ON `section_templates` (`category`);
--> statement-breakpoint
CREATE INDEX `idx_section_templates_created_at` ON `section_templates` (`created_at`);
--> statement-breakpoint
CREATE TABLE `__new_users` (
	`id` text PRIMARY KEY NOT NULL,
	`username` text NOT NULL,
	`email` text NOT NULL,
	`password_hash` text NOT NULL,
	`role` text DEFAULT 'editor' NOT NULL,
	`role_id` text,
	`avatar_url` text,
	`failed_login_attempts` integer DEFAULT 0 NOT NULL,
	`locked_at` integer,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `__new_users`("id", "username", "email", "password_hash", "role", "role_id", "avatar_url", "failed_login_attempts", "locked_at", "created_at", "updated_at") SELECT "id", "username", "email", "password_hash", "role", "role_id", "avatar_url", "failed_login_attempts", "locked_at", "created_at", "updated_at" FROM `users`;
--> statement-breakpoint
DROP TABLE `users`;
--> statement-breakpoint
ALTER TABLE `__new_users` RENAME TO `users`;
--> statement-breakpoint
CREATE UNIQUE INDEX `users_username_unique` ON `users` (`username`);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);
--> statement-breakpoint
CREATE TABLE `__new_roles` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`permissions` text NOT NULL,
	`is_system` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_roles`("id", "name", "description", "permissions", "is_system", "created_at", "updated_at") SELECT "id", "name", "description", "permissions", "is_system", "created_at", "updated_at" FROM `roles`;
--> statement-breakpoint
DROP TABLE `roles`;
--> statement-breakpoint
ALTER TABLE `__new_roles` RENAME TO `roles`;
--> statement-breakpoint
CREATE UNIQUE INDEX `roles_name_unique` ON `roles` (`name`);
--> statement-breakpoint
CREATE TABLE `__new_invites` (
	`id` text PRIMARY KEY NOT NULL,
	`token` text NOT NULL,
	`email` text,
	`role` text DEFAULT 'editor' NOT NULL,
	`role_id` text,
	`used_at` integer,
	`used_by` text,
	`created_by` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`used_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_invites`("id", "token", "email", "role", "role_id", "used_at", "used_by", "created_by", "expires_at", "created_at") SELECT "id", "token", "email", "role", "role_id", "used_at", "used_by", "created_by", "expires_at", "created_at" FROM `invites`;
--> statement-breakpoint
DROP TABLE `invites`;
--> statement-breakpoint
ALTER TABLE `__new_invites` RENAME TO `invites`;
--> statement-breakpoint
CREATE UNIQUE INDEX `invites_token_unique` ON `invites` (`token`);
--> statement-breakpoint
CREATE INDEX `idx_invites_token` ON `invites` (`token`);
--> statement-breakpoint
CREATE TABLE `__new_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`user_agent` text,
	`ip_address` text,
	`expires_at` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_sessions`("id", "user_id", "user_agent", "ip_address", "expires_at", "created_at") SELECT "id", "user_id", "user_agent", "ip_address", "expires_at", "created_at" FROM `sessions`;
--> statement-breakpoint
DROP TABLE `sessions`;
--> statement-breakpoint
ALTER TABLE `__new_sessions` RENAME TO `sessions`;
--> statement-breakpoint
CREATE INDEX `idx_sessions_user_id` ON `sessions` (`user_id`);
--> statement-breakpoint
CREATE INDEX `idx_sessions_expires_at` ON `sessions` (`expires_at`);
--> statement-breakpoint
CREATE TABLE `__new_page_settings` (
	`page_id` text PRIMARY KEY NOT NULL,
	`settings` text,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_page_settings`("page_id", "settings", "updated_at") SELECT "page_id", "settings", "updated_at" FROM `page_settings`;
--> statement-breakpoint
DROP TABLE `page_settings`;
--> statement-breakpoint
ALTER TABLE `__new_page_settings` RENAME TO `page_settings`;
--> statement-breakpoint
CREATE TABLE `__new_site_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_site_settings`("key", "value", "updated_at") SELECT "key", "value", "updated_at" FROM `site_settings`;
--> statement-breakpoint
DROP TABLE `site_settings`;
--> statement-breakpoint
ALTER TABLE `__new_site_settings` RENAME TO `site_settings`;
--> statement-breakpoint
CREATE TABLE `__new_theme_settings` (
	`id` text PRIMARY KEY DEFAULT 'default' NOT NULL,
	`settings` text,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_theme_settings`("id", "settings", "updated_at") SELECT "id", "settings", "updated_at" FROM `theme_settings`;
--> statement-breakpoint
DROP TABLE `theme_settings`;
--> statement-breakpoint
ALTER TABLE `__new_theme_settings` RENAME TO `theme_settings`;
--> statement-breakpoint
CREATE TABLE `__new_activity_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`username` text NOT NULL,
	`action` text NOT NULL,
	`entity_type` text,
	`entity_id` text,
	`entity_name` text,
	`details` text,
	`ip_address` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `__new_activity_logs`("id", "user_id", "username", "action", "entity_type", "entity_id", "entity_name", "details", "ip_address", "created_at") SELECT "id", "user_id", "username", "action", "entity_type", "entity_id", "entity_name", "details", "ip_address", "created_at" FROM `activity_logs`;
--> statement-breakpoint
DROP TABLE `activity_logs`;
--> statement-breakpoint
ALTER TABLE `__new_activity_logs` RENAME TO `activity_logs`;
--> statement-breakpoint
CREATE INDEX `idx_activity_logs_user_id` ON `activity_logs` (`user_id`);
--> statement-breakpoint
CREATE INDEX `idx_activity_logs_created_at` ON `activity_logs` (`created_at`);
--> statement-breakpoint
CREATE INDEX `idx_activity_logs_action` ON `activity_logs` (`action`);
