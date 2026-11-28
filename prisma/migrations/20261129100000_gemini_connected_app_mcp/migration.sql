CREATE TABLE `mcp_oauth_clients` (
  `client_id` VARCHAR(64) NOT NULL,
  `client_secret_hash` CHAR(64) NOT NULL,
  `client_name` VARCHAR(120) NOT NULL,
  `redirect_uris` JSON NOT NULL,
  `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
  PRIMARY KEY (`client_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `mcp_oauth_authorization_flows` (
  `id` CHAR(36) NOT NULL,
  `client_id` VARCHAR(64) NOT NULL,
  `redirect_uri` VARCHAR(2048) NOT NULL,
  `code_challenge` VARCHAR(128) NOT NULL,
  `state` VARCHAR(512) NOT NULL,
  `scope` VARCHAR(255) NOT NULL,
  `stage` VARCHAR(16) NOT NULL DEFAULT 'pending',
  `id_usuario` INTEGER NULL,
  `code_hash` CHAR(64) NULL,
  `expires_at` DATETIME(0) NOT NULL,
  `used_at` DATETIME(0) NULL,
  `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_mcp_oauth_flow_code_hash` (`code_hash`),
  INDEX `idx_mcp_oauth_flow_expires` (`expires_at`),
  INDEX `idx_mcp_oauth_flow_client_stage` (`client_id`, `stage`),
  CONSTRAINT `fk_mcp_oauth_flow_client` FOREIGN KEY (`client_id`) REFERENCES `mcp_oauth_clients` (`client_id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_mcp_oauth_flow_user` FOREIGN KEY (`id_usuario`) REFERENCES `usuarios` (`id_usuario`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `mcp_oauth_sessions` (
  `id` CHAR(36) NOT NULL,
  `id_usuario` INTEGER NOT NULL,
  `client_id` VARCHAR(64) NOT NULL,
  `access_token_hash` CHAR(64) NOT NULL,
  `refresh_token_hash` CHAR(64) NOT NULL,
  `scope` VARCHAR(255) NOT NULL,
  `access_expires_at` DATETIME(0) NOT NULL,
  `refresh_expires_at` DATETIME(0) NOT NULL,
  `revoked_at` DATETIME(0) NULL,
  `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
  `last_used_at` DATETIME(0) NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_mcp_oauth_access_hash` (`access_token_hash`),
  UNIQUE INDEX `uq_mcp_oauth_refresh_hash` (`refresh_token_hash`),
  INDEX `idx_mcp_oauth_session_user_client` (`id_usuario`, `client_id`),
  INDEX `idx_mcp_oauth_session_refresh_expiry` (`refresh_expires_at`),
  CONSTRAINT `fk_mcp_oauth_session_user` FOREIGN KEY (`id_usuario`) REFERENCES `usuarios` (`id_usuario`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_mcp_oauth_session_client` FOREIGN KEY (`client_id`) REFERENCES `mcp_oauth_clients` (`client_id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
