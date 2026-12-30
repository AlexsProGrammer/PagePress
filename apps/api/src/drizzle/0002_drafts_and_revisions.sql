CREATE TABLE `page_revisions` (
	`id` text PRIMARY KEY NOT NULL,
	`page_id` text NOT NULL,
	`content_json` text NOT NULL,
	`title` text NOT NULL,
	`kind` text NOT NULL,
	`created_by` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_page_revisions_page_id` ON `page_revisions` (`page_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `pages` ADD `draft_json` text;--> statement-breakpoint
ALTER TABLE `pages` ADD `version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `pages` ADD `draft_saved_by` text;--> statement-breakpoint
ALTER TABLE `pages` ADD `draft_saved_at` integer;--> statement-breakpoint
ALTER TABLE `pages` ADD `published_at` integer;
--> statement-breakpoint
-- What is live now went live at the last change, as far as anyone can tell
UPDATE `pages` SET `published_at` = `updated_at` WHERE `published` = 1;
--> statement-breakpoint
-- Keep the live content as a first revision, so the first publish after the upgrade can be undone
INSERT INTO `page_revisions` (`id`, `page_id`, `content_json`, `title`, `kind`, `created_by`, `created_at`)
SELECT lower(hex(randomblob(16))), `id`, `content_json`, `title`, 'publish', `author_id`, `updated_at`
FROM `pages` WHERE `published` = 1 AND `content_json` IS NOT NULL;
