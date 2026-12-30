-- The setup wizard stored the site name encoded twice, so it showed with quotes around it.
-- Only a value that is itself a JSON string is decoded. A migration runs once, so a title
-- that somebody quotes on purpose later stays as it is
UPDATE `site_settings`
SET `value` = json_extract(`value`, '$')
WHERE `key` = 'siteTitle'
  AND CASE
    WHEN NOT json_valid(`value`) THEN 0
    WHEN json_type(`value`) <> 'text' THEN 0
    WHEN substr(json_extract(`value`, '$'), 1, 1) <> '"' THEN 0
    WHEN NOT json_valid(json_extract(`value`, '$')) THEN 0
    ELSE json_type(json_extract(`value`, '$')) = 'text'
  END;
