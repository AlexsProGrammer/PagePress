CREATE TABLE `not_found_paths` (
	`path` text PRIMARY KEY NOT NULL,
	`hits` integer DEFAULT 0 NOT NULL,
	`last_hit_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `redirects` (
	`id` text PRIMARY KEY NOT NULL,
	`from_path` text NOT NULL,
	`to_path` text NOT NULL,
	`status` integer DEFAULT 301 NOT NULL,
	`hits` integer DEFAULT 0 NOT NULL,
	`last_hit_at` integer,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `redirects_from_path_unique` ON `redirects` (`from_path`);--> statement-breakpoint
ALTER TABLE `pages` ADD `parent_id` text REFERENCES pages(id);--> statement-breakpoint
ALTER TABLE `pages` ADD `path` text;--> statement-breakpoint
-- Addresses of the existing pages. Posts get the default blog path, /blog; a site that changed it
-- gets its post addresses rewritten by the next save of a page or of the settings
UPDATE `pages` SET `path` = '/' || `slug` WHERE `type` = 'page';--> statement-breakpoint
UPDATE `pages` SET `path` = '/blog/' || `slug` WHERE `type` = 'post';--> statement-breakpoint
CREATE INDEX `idx_pages_updated_at` ON `pages` (`updated_at`);--> statement-breakpoint
CREATE INDEX `idx_pages_is_homepage` ON `pages` (`is_homepage`);--> statement-breakpoint
CREATE INDEX `idx_pages_parent_id` ON `pages` (`parent_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_pages_path` ON `pages` (`path`);