ALTER TABLE `pages` ADD `conditions` text;--> statement-breakpoint
-- Header and footer templates chosen per page, entry or content type become "use for" rules of the template
CREATE TABLE `__template_refs` (`area` text NOT NULL, `template_id` text NOT NULL, `kind` text NOT NULL, `ref` text NOT NULL, `target` text);
--> statement-breakpoint
INSERT INTO `__template_refs` (`area`, `template_id`, `kind`, `ref`) SELECT 'header', `header_template_id`, 'entries', `id` FROM `pages` WHERE `header_template_id` IS NOT NULL AND `type` <> 'template';
--> statement-breakpoint
INSERT INTO `__template_refs` (`area`, `template_id`, `kind`, `ref`) SELECT 'header', `header_template_id`, 'entries', `id` FROM `entries` WHERE `header_template_id` IS NOT NULL;
--> statement-breakpoint
INSERT INTO `__template_refs` (`area`, `template_id`, `kind`, `ref`) SELECT 'header', json_extract(`settings`, '$.headerTemplateId'), 'type', `slug` FROM `content_types` WHERE json_extract(`settings`, '$.headerTemplateId') IS NOT NULL;
--> statement-breakpoint
INSERT INTO `__template_refs` (`area`, `template_id`, `kind`, `ref`) SELECT 'footer', `footer_template_id`, 'entries', `id` FROM `pages` WHERE `footer_template_id` IS NOT NULL AND `type` <> 'template';
--> statement-breakpoint
INSERT INTO `__template_refs` (`area`, `template_id`, `kind`, `ref`) SELECT 'footer', `footer_template_id`, 'entries', `id` FROM `entries` WHERE `footer_template_id` IS NOT NULL;
--> statement-breakpoint
INSERT INTO `__template_refs` (`area`, `template_id`, `kind`, `ref`) SELECT 'footer', json_extract(`settings`, '$.footerTemplateId'), 'type', `slug` FROM `content_types` WHERE json_extract(`settings`, '$.footerTemplateId') IS NOT NULL;
--> statement-breakpoint
DELETE FROM `__template_refs` WHERE `template_id` NOT IN (SELECT `id` FROM `pages` WHERE `type` = 'template' AND `deleted_at` IS NULL AND `content_json` IS NOT NULL);
--> statement-breakpoint
UPDATE `__template_refs` SET `target` = CASE
  WHEN (SELECT `template_type` FROM `pages` WHERE `pages`.`id` = `__template_refs`.`template_id`) NOT IN ('custom', `__template_refs`.`area`)
    OR ((SELECT `template_type` FROM `pages` WHERE `pages`.`id` = `__template_refs`.`template_id`) = 'custom' AND `area` = 'footer'
      AND EXISTS (SELECT 1 FROM `__template_refs` AS other WHERE other.`template_id` = `__template_refs`.`template_id` AND other.`area` = 'header'))
  THEN `template_id` || '-' || `area`
  ELSE `template_id` END;
--> statement-breakpoint
INSERT INTO `pages` (`id`, `title`, `slug`, `content_json`, `published`, `type`, `template_type`, `author_id`, `published_at`, `created_at`, `updated_at`)
SELECT r.`target`, p.`title` || ' (' || r.`area` || ')', 'template-' || r.`target`, p.`content_json`, 1, 'template', 'custom', p.`author_id`, p.`published_at`, p.`created_at`, p.`updated_at`
FROM (SELECT DISTINCT `target`, `template_id`, `area` FROM `__template_refs` WHERE `target` <> `template_id`) AS r JOIN `pages` AS p ON p.`id` = r.`template_id`;
--> statement-breakpoint
UPDATE `pages` SET
  `conditions` = json_object('include', (
    SELECT json_group_array(json(`rule`)) FROM (
      SELECT json_object('kind', 'site') AS `rule` WHERE `pages`.`published` = 1 AND `pages`.`template_type` IN (SELECT `area` FROM `__template_refs` WHERE `target` = `pages`.`id`)
      UNION ALL
      SELECT json_object('kind', 'type', 'type', `ref`) FROM `__template_refs` WHERE `target` = `pages`.`id` AND `kind` = 'type'
      UNION ALL
      SELECT json_object('kind', 'entries', 'ids', json_group_array(`ref`)) FROM `__template_refs` WHERE `target` = `pages`.`id` AND `kind` = 'entries' HAVING count(*) > 0
    )
  ), 'exclude', json('[]')),
  `template_type` = (SELECT `area` FROM `__template_refs` WHERE `target` = `pages`.`id` LIMIT 1),
  `published` = 1,
  `published_at` = coalesce(`published_at`, `updated_at`)
WHERE `id` IN (SELECT `target` FROM `__template_refs`);
--> statement-breakpoint
UPDATE `content_types` SET `settings` = json_remove(`settings`, '$.headerTemplateId', '$.footerTemplateId');
--> statement-breakpoint
DROP TABLE `__template_refs`;
