-- Switch the persisted legacy Vue default to React for existing deployments.
-- Fresh installations already default to React in application code. An
-- administrator may explicitly set the global default back to Vue while the
-- dual-SPA rollback window remains open.
UPDATE settings
SET value = 'react', updated_at = NOW()
WHERE key = 'frontend_default' AND lower(btrim(value)) = 'vue';
