ALTER TABLE `entries` DROP COLUMN `header_template_id`;--> statement-breakpoint
ALTER TABLE `entries` DROP COLUMN `footer_template_id`;--> statement-breakpoint
ALTER TABLE `pages` DROP COLUMN `header_template_id`;--> statement-breakpoint
ALTER TABLE `pages` DROP COLUMN `footer_template_id`;--> statement-breakpoint
-- The site search, see lib/search-index.ts. Triggers only note what changed; the text is taken before a search
CREATE VIRTUAL TABLE `search_index` USING fts5(`id` UNINDEXED, `kind` UNINDEXED, `title`, `body`, tokenize = 'unicode61 remove_diacritics 2');
--> statement-breakpoint
CREATE TABLE `search_dirty` (`id` text PRIMARY KEY NOT NULL);
--> statement-breakpoint
CREATE TRIGGER `search_entries_insert` AFTER INSERT ON `entries` BEGIN INSERT OR IGNORE INTO `search_dirty` (`id`) VALUES (NEW.`id`); END;
--> statement-breakpoint
CREATE TRIGGER `search_entries_update` AFTER UPDATE ON `entries` BEGIN INSERT OR IGNORE INTO `search_dirty` (`id`) VALUES (NEW.`id`); END;
--> statement-breakpoint
CREATE TRIGGER `search_entries_delete` AFTER DELETE ON `entries` BEGIN INSERT OR IGNORE INTO `search_dirty` (`id`) VALUES (OLD.`id`); END;
--> statement-breakpoint
CREATE TRIGGER `search_pages_insert` AFTER INSERT ON `pages` BEGIN INSERT OR IGNORE INTO `search_dirty` (`id`) VALUES (NEW.`id`); END;
--> statement-breakpoint
CREATE TRIGGER `search_pages_update` AFTER UPDATE ON `pages` BEGIN INSERT OR IGNORE INTO `search_dirty` (`id`) VALUES (NEW.`id`); END;
--> statement-breakpoint
CREATE TRIGGER `search_pages_delete` AFTER DELETE ON `pages` BEGIN INSERT OR IGNORE INTO `search_dirty` (`id`) VALUES (OLD.`id`); END;
--> statement-breakpoint
CREATE TRIGGER `search_page_settings_insert` AFTER INSERT ON `page_settings` BEGIN INSERT OR IGNORE INTO `search_dirty` (`id`) VALUES (NEW.`page_id`); END;
--> statement-breakpoint
CREATE TRIGGER `search_page_settings_update` AFTER UPDATE ON `page_settings` BEGIN INSERT OR IGNORE INTO `search_dirty` (`id`) VALUES (NEW.`page_id`); END;
--> statement-breakpoint
CREATE TRIGGER `search_page_settings_delete` AFTER DELETE ON `page_settings` BEGIN INSERT OR IGNORE INTO `search_dirty` (`id`) VALUES (OLD.`page_id`); END;
--> statement-breakpoint
CREATE TRIGGER `search_content_types_update` AFTER UPDATE ON `content_types` BEGIN INSERT OR IGNORE INTO `search_dirty` (`id`) SELECT `id` FROM `entries` WHERE `type_id` = NEW.`id`; END;
--> statement-breakpoint
INSERT OR IGNORE INTO `search_dirty` (`id`) SELECT `id` FROM `entries` UNION SELECT `id` FROM `pages` WHERE `type` = 'page';
