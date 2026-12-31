CREATE TABLE `menu_items` (
	`id` text PRIMARY KEY NOT NULL,
	`menu_id` text NOT NULL,
	`parent_id` text,
	`position` integer NOT NULL,
	`label` text DEFAULT '' NOT NULL,
	`type` text NOT NULL,
	`target_id` text,
	`url` text DEFAULT '' NOT NULL,
	`new_tab` integer DEFAULT false NOT NULL,
	`css_class` text DEFAULT '' NOT NULL,
	`conditions` text,
	FOREIGN KEY (`menu_id`) REFERENCES `menus`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_menu_items_menu_id` ON `menu_items` (`menu_id`);--> statement-breakpoint
CREATE TABLE `menus` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL
);
