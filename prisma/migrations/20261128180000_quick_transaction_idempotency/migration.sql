ALTER TABLE `transacoes`
  ADD COLUMN `quick_request_id` CHAR(36) NULL;

CREATE UNIQUE INDEX `uq_transacao_quick_request`
  ON `transacoes` (`id_usuario`, `quick_request_id`);
