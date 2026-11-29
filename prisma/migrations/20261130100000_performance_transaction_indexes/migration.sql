-- Composite indexes for the most common user-scoped history and dashboard queries.
-- Existing single-column indexes remain available for category-only and date-only access paths.
CREATE INDEX `idx_transacoes_usuario_data_id`
  ON `transacoes` (`id_usuario`, `data_transacao`, `id_transacao`);

CREATE INDEX `idx_transacoes_usuario_status_data`
  ON `transacoes` (`id_usuario`, `status`, `data_transacao`);
