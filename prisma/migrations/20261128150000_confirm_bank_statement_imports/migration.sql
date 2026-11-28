-- Bank statement imports are fully parsed before being persisted.
-- Confirm old imported rows so dashboards, reports and charts include them.
UPDATE `transacoes`
SET `status` = 'confirmada'
WHERE `import_fingerprint` IS NOT NULL
  AND (`status` IS NULL OR `status` <> 'confirmada');
