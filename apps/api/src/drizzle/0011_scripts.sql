CREATE TABLE `script_errors` (
	`id` text PRIMARY KEY NOT NULL,
	`script_id` text NOT NULL,
	`message` text NOT NULL,
	`line` integer,
	`page` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`script_id`) REFERENCES `scripts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_script_errors_script_id` ON `script_errors` (`script_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `script_revisions` (
	`id` text PRIMARY KEY NOT NULL,
	`script_id` text NOT NULL,
	`data` text NOT NULL,
	`created_by` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`script_id`) REFERENCES `scripts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_script_revisions_script_id` ON `script_revisions` (`script_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `scripts` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`type` text NOT NULL,
	`code` text DEFAULT '' NOT NULL,
	`src` text DEFAULT '' NOT NULL,
	`position` text DEFAULT 'head' NOT NULL,
	`loading` text DEFAULT 'normal' NOT NULL,
	`conditions` text NOT NULL,
	`consent_category` text,
	`enabled` integer DEFAULT false NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`updated_by` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
-- The site-wide head and footer code of the settings become scripts, with the same content
INSERT INTO `scripts` (`id`, `name`, `description`, `type`, `code`, `position`, `conditions`, `enabled`, `sort_order`)
SELECT 'site-head-code', 'Site head code', 'Moved from the settings', 'html', json_extract(`value`, '$'), 'head',
  '{"scope":"site","pages":[],"templates":[],"types":[],"login":"any"}', 1, 0
FROM `site_settings` WHERE `key` = 'customHeadCode' AND json_type(`value`) = 'text' AND trim(json_extract(`value`, '$'), char(9, 10, 13, 32)) <> '';
--> statement-breakpoint
INSERT INTO `scripts` (`id`, `name`, `description`, `type`, `code`, `position`, `conditions`, `enabled`, `sort_order`)
SELECT 'site-footer-code', 'Site footer code', 'Moved from the settings', 'html', json_extract(`value`, '$'), 'body_end',
  '{"scope":"site","pages":[],"templates":[],"types":[],"login":"any"}', 1, 1
FROM `site_settings` WHERE `key` = 'customFooterCode' AND json_type(`value`) = 'text' AND trim(json_extract(`value`, '$'), char(9, 10, 13, 32)) <> '';
--> statement-breakpoint
INSERT INTO `script_revisions` (`id`, `script_id`, `data`)
SELECT `id` || '-migrated', `id`, json_object(
  'name', `name`, 'description', `description`, 'type', `type`, 'code', `code`, 'src', `src`, 'position', `position`,
  'loading', `loading`, 'conditions', json(`conditions`), 'consentCategory', NULL, 'enabled', json('true')
) FROM `scripts`;
--> statement-breakpoint
DELETE FROM `site_settings` WHERE `key` IN ('customHeadCode', 'customFooterCode') AND json_type(`value`) = 'text';
