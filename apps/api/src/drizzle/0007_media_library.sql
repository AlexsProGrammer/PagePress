CREATE TABLE `media_folders` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
ALTER TABLE `media` ADD `title` text;--> statement-breakpoint
ALTER TABLE `media` ADD `width` integer;--> statement-breakpoint
ALTER TABLE `media` ADD `height` integer;--> statement-breakpoint
ALTER TABLE `media` ADD `folder_id` text REFERENCES media_folders(id);--> statement-breakpoint
ALTER TABLE `media` ADD `focal_point` text;--> statement-breakpoint
ALTER TABLE `media` ADD `variants` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
CREATE INDEX `idx_media_folder_id` ON `media` (`folder_id`);--> statement-breakpoint
CREATE INDEX `idx_media_mime_type` ON `media` (`mime_type`);