CREATE TABLE `plugin_migrations` (
	`plugin_id` text NOT NULL,
	`name` text NOT NULL,
	`applied_at` integer DEFAULT (unixepoch()) NOT NULL,
	PRIMARY KEY(`plugin_id`, `name`)
);
--> statement-breakpoint
CREATE TABLE `plugins` (
	`id` text PRIMARY KEY NOT NULL,
	`version` text NOT NULL,
	`status` text DEFAULT 'inactive' NOT NULL,
	`settings` text,
	`error` text,
	`pending` text,
	`installed_at` integer DEFAULT (unixepoch()) NOT NULL
);
