-- Migration 001 : création de la table des sanctions
-- Projet : PDLF Discord V0.7
-- Fonctionnalité : historique des sanctions
--
-- Cette structure reprend celle définie dans src/index.js.
-- IF NOT EXISTS permet de conserver les données si la table existe déjà.

CREATE TABLE IF NOT EXISTS sanctions (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    guild_id VARCHAR(20) NOT NULL,
    user_id VARCHAR(20) NOT NULL,
    moderator_id VARCHAR(20) NOT NULL,
    type VARCHAR(20) NOT NULL,
    reason VARCHAR(500) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_member (guild_id, user_id)
);
