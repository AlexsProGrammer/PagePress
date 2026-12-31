CREATE TABLE `form_submissions` (
	`id` text PRIMARY KEY NOT NULL,
	`form_id` text NOT NULL,
	`form_name` text NOT NULL,
	`data` text NOT NULL,
	`status` text DEFAULT 'new' NOT NULL,
	`page` text DEFAULT '' NOT NULL,
	`ip_hash` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_form_submissions_form` ON `form_submissions` (`form_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_form_submissions_ip` ON `form_submissions` (`ip_hash`,`created_at`);