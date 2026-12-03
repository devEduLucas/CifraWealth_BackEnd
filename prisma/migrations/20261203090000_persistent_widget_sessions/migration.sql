ALTER TABLE `widget_sessions`
  MODIFY COLUMN `expires_at` DATETIME(0) NULL;

-- Keep currently valid device credentials working after deployment.
-- Credentials already expired before this migration stay expired and must be
-- provisioned again by opening the app once.
UPDATE `widget_sessions`
SET `expires_at` = NULL
WHERE `revoked_at` IS NULL
  AND `expires_at` > CURRENT_TIMESTAMP;
