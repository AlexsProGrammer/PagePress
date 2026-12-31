CREATE TABLE `content_types` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`icon` text DEFAULT 'file-text' NOT NULL,
	`fields` text NOT NULL,
	`settings` text NOT NULL,
	`source` text DEFAULT 'user' NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `content_types_slug_unique` ON `content_types` (`slug`);--> statement-breakpoint
CREATE TABLE `entries` (
	`id` text PRIMARY KEY NOT NULL,
	`type_id` text NOT NULL,
	`title` text NOT NULL,
	`slug` text NOT NULL,
	`path` text,
	`data` text NOT NULL,
	`draft_data` text,
	`content_json` text,
	`draft_json` text,
	`settings` text,
	`header_template_id` text,
	`footer_template_id` text,
	`version` integer DEFAULT 1 NOT NULL,
	`draft_saved_by` text,
	`draft_saved_at` integer,
	`published_at` integer,
	`published` integer DEFAULT false NOT NULL,
	`author_id` text NOT NULL,
	`scheduled_at` integer,
	`deleted_at` integer,
	`trashed` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`type_id`) REFERENCES `content_types`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_entries_type_slug` ON `entries` (`type_id`,`slug`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_entries_path` ON `entries` (`path`);--> statement-breakpoint
CREATE INDEX `idx_entries_type_created` ON `entries` (`type_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_entries_updated_at` ON `entries` (`updated_at`);--> statement-breakpoint
CREATE TABLE `entry_index` (
	`entry_id` text NOT NULL,
	`field` text NOT NULL,
	`text_value` text,
	`number_value` real,
	`date_value` text,
	FOREIGN KEY (`entry_id`) REFERENCES `entries`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_entry_index_entry` ON `entry_index` (`entry_id`,`field`);--> statement-breakpoint
CREATE INDEX `idx_entry_index_number` ON `entry_index` (`field`,`number_value`,`entry_id`);--> statement-breakpoint
CREATE INDEX `idx_entry_index_text` ON `entry_index` (`field`,`text_value`,`entry_id`);--> statement-breakpoint
CREATE INDEX `idx_entry_index_date` ON `entry_index` (`field`,`date_value`,`entry_id`);--> statement-breakpoint
CREATE TABLE `entry_relations` (
	`from_id` text NOT NULL,
	`field` text NOT NULL,
	`to_id` text NOT NULL,
	`position` integer NOT NULL,
	PRIMARY KEY(`from_id`, `field`, `to_id`),
	FOREIGN KEY (`from_id`) REFERENCES `entries`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`to_id`) REFERENCES `entries`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_entry_relations_to` ON `entry_relations` (`to_id`);--> statement-breakpoint
CREATE TABLE `entry_revisions` (
	`id` text PRIMARY KEY NOT NULL,
	`entry_id` text NOT NULL,
	`content_json` text NOT NULL,
	`data` text NOT NULL,
	`title` text NOT NULL,
	`kind` text NOT NULL,
	`created_by` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`entry_id`) REFERENCES `entries`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_entry_revisions_entry_id` ON `entry_revisions` (`entry_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `entry_terms` (
	`entry_id` text NOT NULL,
	`term_id` text NOT NULL,
	PRIMARY KEY(`entry_id`, `term_id`),
	FOREIGN KEY (`entry_id`) REFERENCES `entries`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`term_id`) REFERENCES `terms`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_entry_terms_term` ON `entry_terms` (`term_id`);--> statement-breakpoint
CREATE TABLE `taxonomies` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `taxonomies_slug_unique` ON `taxonomies` (`slug`);--> statement-breakpoint
CREATE TABLE `terms` (
	`id` text PRIMARY KEY NOT NULL,
	`taxonomy_id` text NOT NULL,
	`name` text NOT NULL,
	`slug` text NOT NULL,
	`parent_id` text,
	FOREIGN KEY (`taxonomy_id`) REFERENCES `taxonomies`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_terms_slug` ON `terms` (`taxonomy_id`,`slug`);
--> statement-breakpoint
INSERT INTO `content_types` (`id`, `slug`, `name`, `icon`, `fields`, `settings`, `source`) VALUES ('ct_post', 'post', 'Posts', 'newspaper', '[]', '{"public":true,"builder":true,"sortBy":"createdAt","sortOrder":"desc","taxonomies":[]}', 'core');
--> statement-breakpoint
INSERT INTO `entries` (`id`, `type_id`, `title`, `slug`, `path`, `data`, `content_json`, `draft_json`, `settings`, `header_template_id`, `footer_template_id`, `version`, `draft_saved_by`, `draft_saved_at`, `published_at`, `published`, `author_id`, `scheduled_at`, `deleted_at`, `trashed`, `created_at`, `updated_at`)
SELECT p.`id`, 'ct_post', p.`title`, p.`slug`, p.`path`, '{}', p.`content_json`, p.`draft_json`, s.`settings`, p.`header_template_id`, p.`footer_template_id`, p.`version`, p.`draft_saved_by`, p.`draft_saved_at`, p.`published_at`, p.`published`, p.`author_id`, p.`scheduled_at`, p.`deleted_at`, p.`trashed`, p.`created_at`, p.`updated_at`
FROM `pages` p LEFT JOIN `page_settings` s ON s.`page_id` = p.`id` WHERE p.`type` = 'post';
--> statement-breakpoint
INSERT INTO `entry_revisions` (`id`, `entry_id`, `content_json`, `data`, `title`, `kind`, `created_by`, `created_at`)
SELECT `id`, `page_id`, `content_json`, '{}', `title`, `kind`, `created_by`, `created_at` FROM `page_revisions`
WHERE `page_id` IN (SELECT `id` FROM `pages` WHERE `type` = 'post') ORDER BY rowid;
--> statement-breakpoint
DELETE FROM `page_revisions` WHERE `page_id` IN (SELECT `id` FROM `pages` WHERE `type` = 'post');
--> statement-breakpoint
DELETE FROM `page_settings` WHERE `page_id` IN (SELECT `id` FROM `pages` WHERE `type` = 'post');
--> statement-breakpoint
DELETE FROM `pages` WHERE `type` = 'post';
--> statement-breakpoint
UPDATE `roles` SET `permissions` = json_set(`permissions`, '$."content.post.read"', json('true')) WHERE json_extract(`permissions`, '$."pages.read"') = 1;
--> statement-breakpoint
UPDATE `roles` SET `permissions` = json_set(`permissions`, '$."content.post.create"', json('true')) WHERE json_extract(`permissions`, '$."pages.create"') = 1;
--> statement-breakpoint
UPDATE `roles` SET `permissions` = json_set(`permissions`, '$."content.post.update"', json('true')) WHERE json_extract(`permissions`, '$."pages.update"') = 1;
--> statement-breakpoint
UPDATE `roles` SET `permissions` = json_set(`permissions`, '$."content.post.delete"', json('true')) WHERE json_extract(`permissions`, '$."pages.delete"') = 1;
--> statement-breakpoint
UPDATE `roles` SET `permissions` = json_set(`permissions`, '$."content.post.publish"', json('true')) WHERE json_extract(`permissions`, '$."pages.publish"') = 1;
