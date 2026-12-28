-- Planification durable des annonces, sans suppression des données existantes.
CREATE TABLE IF NOT EXISTS scheduled_embeds (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 guild_id VARCHAR(20) NOT NULL, channel_id VARCHAR(20) NOT NULL,
 actor_id VARCHAR(20) NOT NULL, payload TEXT NOT NULL,
 due_ms BIGINT UNSIGNED NOT NULL, status VARCHAR(20) NOT NULL DEFAULT 'pending',
 message_id VARCHAR(20), INDEX idx_due(guild_id,status,due_ms)
);
