DROP INDEX `pages_slug_unique`;--> statement-breakpoint
ALTER TABLE `pages` ADD `locale` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `pages` ADD `translation_group` text;--> statement-breakpoint
ALTER TABLE `pages` ADD `source_version` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `idx_pages_locale_slug` ON `pages` (`locale`,`slug`);--> statement-breakpoint
DROP INDEX `idx_entries_type_slug`;--> statement-breakpoint
ALTER TABLE `entries` ADD `locale` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `entries` ADD `translation_group` text;--> statement-breakpoint
ALTER TABLE `entries` ADD `source_version` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `idx_entries_type_slug` ON `entries` (`type_id`,`locale`,`slug`);--> statement-breakpoint
DROP INDEX `idx_terms_slug`;--> statement-breakpoint
ALTER TABLE `terms` ADD `locale` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `terms` ADD `translation_group` text;--> statement-breakpoint
CREATE UNIQUE INDEX `idx_terms_slug` ON `terms` (`taxonomy_id`,`locale`,`slug`);--> statement-breakpoint
ALTER TABLE `global_elements` ADD `locale` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `global_elements` ADD `translation_group` text;--> statement-breakpoint
ALTER TABLE `global_elements` ADD `source_version` integer;--> statement-breakpoint
ALTER TABLE `menus` ADD `locale` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `menus` ADD `translation_group` text;--> statement-breakpoint
ALTER TABLE `users` ADD `admin_language` text;