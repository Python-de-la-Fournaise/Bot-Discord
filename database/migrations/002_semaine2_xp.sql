-- Semaine 2 : tables indépendantes de la modération existante.
-- InnoDB garantit les transactions et les verrouillages utilisés par le bot.
CREATE TABLE IF NOT EXISTS xp_members (
    guild_id VARCHAR(20) NOT NULL,
    user_id VARCHAR(20) NOT NULL,
    xp BIGINT UNSIGNED NOT NULL DEFAULT 0,
    last_award_ms BIGINT UNSIGNED NOT NULL DEFAULT 0,
    last_voice_ms BIGINT UNSIGNED NOT NULL DEFAULT 0,
    PRIMARY KEY (guild_id,user_id),
    INDEX idx_xp_rank (guild_id,xp,user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Les gains mensuels proviennent des messages et de la présence vocale admissibles.
CREATE TABLE IF NOT EXISTS xp_monthly (
    guild_id VARCHAR(20) NOT NULL,
    month_key CHAR(7) NOT NULL,
    user_id VARCHAR(20) NOT NULL,
    xp BIGINT UNSIGNED NOT NULL DEFAULT 0,
    text_xp BIGINT UNSIGNED NOT NULL DEFAULT 0,
    voice_xp BIGINT UNSIGNED NOT NULL DEFAULT 0,
    PRIMARY KEY (guild_id,month_key,user_id),
    INDEX idx_month_rank (guild_id,month_key,xp,user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Une récompense unique par mois, enregistrée dans la même transaction que le crédit.
CREATE TABLE IF NOT EXISTS xp_monthly_rewards (
    guild_id VARCHAR(20) NOT NULL,
    month_key CHAR(7) NOT NULL,
    user_id VARCHAR(20) NOT NULL,
    bonus INT UNSIGNED NOT NULL DEFAULT 0,
    activity_xp BIGINT UNSIGNED NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (guild_id,month_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Journal des opérations administratives et des récompenses mensuelles.
CREATE TABLE IF NOT EXISTS xp_audit (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    guild_id VARCHAR(20) NOT NULL,
    actor_id VARCHAR(20) NOT NULL,
    source_id VARCHAR(20) NULL,
    target_id VARCHAR(20) NULL,
    operation VARCHAR(20) NOT NULL,
    amount BIGINT UNSIGNED NOT NULL,
    reason VARCHAR(500) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_xp_audit (guild_id,created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Les rôles XP sont facultatifs et affectés exclusivement par configuration explicite.
CREATE TABLE IF NOT EXISTS xp_reward_roles (
    guild_id VARCHAR(20) NOT NULL,
    level_no TINYINT UNSIGNED NOT NULL,
    role_id VARCHAR(20) NOT NULL,
    PRIMARY KEY (guild_id,level_no),
    UNIQUE KEY uniq_xp_role (guild_id,role_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Les commandes personnalisées sont limitées au serveur qui les a créées.
CREATE TABLE IF NOT EXISTS custom_commands (
    guild_id VARCHAR(20) NOT NULL,
    name VARCHAR(32) NOT NULL,
    description VARCHAR(100) NOT NULL,
    response TEXT NOT NULL,
    discord_id VARCHAR(20) NULL,
    creator_id VARCHAR(20) NOT NULL,
    PRIMARY KEY (guild_id,name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Un identifiant de message Discord ne peut créditer qu'une fois, même en cas de doublon.
CREATE TABLE IF NOT EXISTS xp_message_events (
    guild_id VARCHAR(20) NOT NULL,
    message_id VARCHAR(20) NOT NULL,
    user_id VARCHAR(20) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (guild_id,message_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Les IDs des panneaux sont conservés : le bot édite le message, ne le republie pas.
CREATE TABLE IF NOT EXISTS xp_panels (
    guild_id VARCHAR(20) NOT NULL,
    kind VARCHAR(20) NOT NULL,
    channel_id VARCHAR(20) NOT NULL,
    message_id VARCHAR(20) NULL,
    PRIMARY KEY (guild_id,kind)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
