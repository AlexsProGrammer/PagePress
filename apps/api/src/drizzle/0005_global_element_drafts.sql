CREATE TABLE `global_element_revisions` (
	`id` text PRIMARY KEY NOT NULL,
	`element_id` text NOT NULL,
	`content_json` text NOT NULL,
	`title` text NOT NULL,
	`kind` text NOT NULL,
	`created_by` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`element_id`) REFERENCES `global_elements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_global_element_revisions_element_id` ON `global_element_revisions` (`element_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `global_elements` ADD `draft_json` text;--> statement-breakpoint
ALTER TABLE `global_elements` ADD `version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `global_elements` ADD `draft_saved_by` text;--> statement-breakpoint
ALTER TABLE `global_elements` ADD `draft_saved_at` integer;--> statement-breakpoint
ALTER TABLE `global_elements` ADD `published_at` integer;--> statement-breakpoint
ALTER TABLE `global_elements` ADD `published` integer DEFAULT true NOT NULL;