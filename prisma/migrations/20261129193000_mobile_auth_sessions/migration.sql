CREATE TABLE `auth_sessions` (
  `id_auth_session` CHAR(36) NOT NULL,
  `id_usuario` INT NOT NULL,
  `refresh_token_hash` CHAR(64) NOT NULL,
  `credential_version` CHAR(64) NOT NULL,
  `expires_at` DATETIME(0) NOT NULL,
  `absolute_expires_at` DATETIME(0) NOT NULL,
  `last_used_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `revoked_at` DATETIME(0) NULL,
  UNIQUE INDEX `uq_auth_session_refresh_hash` (`refresh_token_hash`),
  INDEX `idx_auth_session_user_revoked` (`id_usuario`, `revoked_at`),
  INDEX `idx_auth_session_expiry` (`expires_at`, `absolute_expires_at`),
  PRIMARY KEY (`id_auth_session`),
  CONSTRAINT `fk_auth_session_user`
    FOREIGN KEY (`id_usuario`) REFERENCES `usuarios` (`id_usuario`)
    ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
