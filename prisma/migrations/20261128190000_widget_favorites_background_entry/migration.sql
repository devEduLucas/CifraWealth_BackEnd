CREATE TABLE `widget_sessions` (
  `id_widget_session` INT NOT NULL AUTO_INCREMENT,
  `id_usuario` INT NOT NULL,
  `device_id` CHAR(36) NOT NULL,
  `token_hash` CHAR(64) NOT NULL,
  `expires_at` DATETIME(0) NOT NULL,
  `revoked_at` DATETIME(0) NULL,
  `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_used_at` DATETIME(0) NULL,
  PRIMARY KEY (`id_widget_session`),
  UNIQUE INDEX `uq_widget_session_token_hash` (`token_hash`),
  UNIQUE INDEX `uq_widget_session_user_device` (`id_usuario`, `device_id`),
  INDEX `idx_widget_session_expires` (`expires_at`),
  CONSTRAINT `fk_widget_session_user`
    FOREIGN KEY (`id_usuario`) REFERENCES `usuarios`(`id_usuario`)
    ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `widget_favorites` (
  `id_widget_favorite` INT NOT NULL AUTO_INCREMENT,
  `id_usuario` INT NOT NULL,
  `id_categoria` INT NOT NULL,
  `titulo` VARCHAR(30) NOT NULL,
  `descricao` VARCHAR(120) NOT NULL,
  `valor` DECIMAL(10, 2) NOT NULL,
  `tipo` ENUM('receita', 'despesa') NOT NULL,
  `posicao` INT NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id_widget_favorite`),
  UNIQUE INDEX `uq_widget_favorite_user_position` (`id_usuario`, `posicao`),
  INDEX `idx_widget_favorite_category` (`id_categoria`),
  CONSTRAINT `fk_widget_favorite_user`
    FOREIGN KEY (`id_usuario`) REFERENCES `usuarios`(`id_usuario`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_widget_favorite_category`
    FOREIGN KEY (`id_categoria`) REFERENCES `categorias`(`id_categoria`)
    ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
