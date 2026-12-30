-- Session IDs are now stored hashed. The stored plain ones can no longer match,
-- so everybody logs in once more.
DELETE FROM `sessions`;
