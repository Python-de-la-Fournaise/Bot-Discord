# PDLF V0.7 — prototype de développement
Copier src et tests dans le projet existant. Node 24, discord.js 14, mariadb 3. Utiliser uniquement un serveur de test. Les protections sont désactivées par défaut. npm test puis npm start. Les commandes sont enregistrées dans le serveur configuré uniquement, sans effacer les autres commandes. Les tables sont créées au démarrage.

## Commandes
/ping, /antiflood, /antispam, /antilink, /config-signalements, /config-tickets, /signaler, /ticket, /warn, /kick, /ban.
Les tickets sont des demandes numérotées transmises au salon privé, pas des salons individuels. Les liens suspects sont détectés par heuristique locale, sans garantie de réputation. Les protections suppriment les messages détectés; configurer les seuils en test. Permissions requises : lecture/envoi/embeds, gestion des messages, expulsion et bannissement selon fonctionnalité. Ne pas donner Administrateur au bot.

## Contrat Irham
Table sanctions : id, guild_id, user_id, moderator_id, type (warn/kick/ban/delete), reason, status (pending/applied/failed), created_at. Filtrer par guild_id et user_id, et afficher le statut. Ne pas publier les données ou secrets. Les avertissements sont enregistrés même si les DM sont fermés.

## Validation
Tests unitaires des règles uniquement. Tester sur Discord les permissions, hiérarchie, seuils, réception privée, sanctions et redémarrage. Pas de validation tuteur implicite. Aucun push automatique.
