ALTER TABLE `pages` ADD `deleted_at` integer;--> statement-breakpoint
ALTER TABLE `pages` ADD `trashed` text;--> statement-breakpoint
ALTER TABLE `section_templates` ADD `deleted_at` integer;--> statement-breakpoint
ALTER TABLE `users` ADD `last_login_at` integer;