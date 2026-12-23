-- Migration 001 : création de la table des sanctions
-- Projet : PDLF Discord V0.7
-- Fonctionnalité : historique des sanctions
--
-- Cette structure reprend celle définie dans src/index.js.
-- IF NOT EXISTS permet de conserver les données si la table existe déjà.

CREATE TABLE IF NOT EXISTS sanctions (
    -- Identifiant unique de la sanction.
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    -- Serveur Discord concerné.
    guild_id VARCHAR(20) NOT NULL,
    -- Membre sanctionné.
    user_id VARCHAR(20) NOT NULL,
    -- Modérateur ou bot ayant appliqué la sanction.
    moderator_id VARCHAR(20) NOT NULL,
    -- Nature de la sanction : warn, kick, ban ou delete.
    type VARCHAR(20) NOT NULL,
    -- Motif conservé en base, limité à 500 caractères.
    reason VARCHAR(500) NOT NULL,
    -- État du traitement : pending, applied ou failed.
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    -- Date de création de l’enregistrement.
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    -- Index composite pour la consultation de l’historique.
    INDEX idx_member (guild_id, user_id)
);
