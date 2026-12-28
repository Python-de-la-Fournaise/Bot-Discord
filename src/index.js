/**
 * Bot Discord PDLF — point d’entrée.
 * Configuration, commandes, modération et cycle de vie du service.
 */
import { Client, GatewayIntentBits, PermissionFlagsBits as P, SlashCommandBuilder, ChannelType, Events, EmbedBuilder } from 'discord.js';
import mariadb from 'mariadb';
import { detect, suspicious } from './rules.js';
import { createWeek2 } from './semaine2/index.js';
import { announcementCommands, createAnnouncements } from './semaine2/annonces.js';
import { brandEmbed } from './semaine2/boards.js';
// Configuration : les identifiants sont lus dans l’environnement, jamais inscrits dans le code.
const env = process.env;
// Vérification des variables obligatoires avant toute connexion.
for (const k of ['DISCORD_TOKEN', 'DISCORD_CLIENT_ID', 'DISCORD_GUILD_ID', 'DB_HOST', 'DB_NAME', 'DB_USER', 'DB_PASSWORD'])
    if (!env[k])
        throw new Error(`Variable manquante : ${k}`);
// Pool MariaDB limité à cinq connexions simultanées.
const db = mariadb.createPool({ host: env.DB_HOST, port: Number(env.DB_PORT || 3306), user: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_NAME, connectionLimit: 5 });
// Les intents permettent de recevoir les événements des serveurs, messages et membres.
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildVoiceStates] });
// Le bot limite ses interactions au serveur configuré.
const guildId = env.DISCORD_GUILD_ID;
// Historique temporaire des messages, indexé par serveur et utilisateur.
const histories = new Map();
// Construit une commande réservée par défaut aux membres pouvant gérer le serveur.
const admin = (name, description) => new SlashCommandBuilder().setName(name).setDescription(description).setDefaultMemberPermissions(P.ManageGuild);
// Construit une commande sans restriction de permission par défaut.
const user = (name, description) => new SlashCommandBuilder().setName(name).setDescription(description);
// Option obligatoire : motif limité à 500 caractères.
const reason = o => o.setName('motif').setDescription('Motif détaillé').setRequired(true).setMaxLength(500);
// Option obligatoire permettant de sélectionner le membre concerné.
const member = o => o.setName('membre').setDescription('Membre concerné').setRequired(true);
// Catalogue des commandes : protections, configuration, demandes et sanctions.
const commands = [user('ping', 'Vérifier la disponibilité du bot'), ...['antiflood', 'antispam', 'antilink'].map(n => admin(n, 'Configurer la protection ' + n).addBooleanOption(o => o.setName('actif').setDescription('Activer la protection').setRequired(true)).addIntegerOption(o => o.setName('seuil').setDescription('Nombre de messages (flood ou spam)').setMinValue(2).setMaxValue(30)).addIntegerOption(o => o.setName('secondes').setDescription('Fenêtre de détection').setMinValue(2).setMaxValue(60))), ...['signalements', 'tickets'].map(n => admin('config-' + n, 'Configurer le salon de réception').addChannelOption(o => o.setName('salon').setDescription('Salon privé de réception').addChannelTypes(ChannelType.GuildText).setRequired(true))), user('signaler', 'Signaler un problème').addStringOption(reason), user('ticket', 'Créer un ticket').addStringOption(reason), ...['warn', 'kick', 'ban'].map(n => user(n, 'Sanction : ' + n).setDefaultMemberPermissions(n === 'ban' ? P.BanMembers : n === 'kick' ? P.KickMembers : P.ModerateMembers).addUserOption(member).addStringOption(reason)),
    // Contribution Irham : consultation paginée des sanctions.
    admin('historique-sanctions', 'Consulter toutes les sanctions d’un membre')
        .addUserOption(o => o.setName('membre').setDescription('Membre dont consulter les sanctions').setRequired(true))
        .addIntegerOption(o => o.setName('page').setDescription('Numéro de page').setMinValue(1))];
// Ajoute les modules de la semaine 2 sans écraser les commandes historiques.
const announcements = createAnnouncements({ db, client, guildId });
commands.push(...announcementCommands);
const week2 = createWeek2({ db, client, guildId, baseCommands: commands });
commands.push(...week2.commands);
// Les changements vocaux actualisent les sessions immédiatement.
client.on(Events.VoiceStateUpdate, (_old, state) => week2.voiceChanged(state.guild));
client.on(Events.ShardDisconnect, () => week2.voiceReset());
client.on(Events.ShardReconnecting, () => week2.voiceReset());
// Crée les tables absentes sans supprimer les données existantes.
async function migrate() {
    // Paramètres de modération propres à chaque serveur ; protections désactivées par défaut.
    await db.query(`CREATE TABLE IF NOT EXISTS guild_settings (guild_id VARCHAR(20) PRIMARY KEY, antiflood BOOLEAN DEFAULT FALSE, antispam BOOLEAN DEFAULT FALSE, antilink BOOLEAN DEFAULT FALSE, flood_limit INT DEFAULT 6, spam_limit INT DEFAULT 3, flood_seconds INT DEFAULT 8, spam_seconds INT DEFAULT 15, signalements_channel VARCHAR(20), tickets_channel VARCHAR(20))`);
    // Journal des sanctions, avec index de recherche par serveur et membre.
    await db.query(`CREATE TABLE IF NOT EXISTS sanctions (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, guild_id VARCHAR(20) NOT NULL, user_id VARCHAR(20) NOT NULL, moderator_id VARCHAR(20) NOT NULL, type VARCHAR(20) NOT NULL, reason VARCHAR(500) NOT NULL, status VARCHAR(20) NOT NULL DEFAULT 'pending', created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, INDEX idx_member(guild_id,user_id))`);
    // Historique des signalements et tickets, utilisé également pour limiter leur fréquence.
    await db.query(`CREATE TABLE IF NOT EXISTS requests (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, guild_id VARCHAR(20) NOT NULL, user_id VARCHAR(20) NOT NULL, type VARCHAR(20) NOT NULL, reason VARCHAR(500) NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`);
}
// Initialise les paramètres si nécessaire, puis retourne la configuration du serveur.
async function settings(id) { await db.query('INSERT IGNORE INTO guild_settings(guild_id) VALUES (?)', [id]); return (await db.query('SELECT * FROM guild_settings WHERE guild_id=?', [id]))[0]; }
// Modifie la réponse différée sans déclencher de mentions Discord.
const reply = (i, content) => i.editReply({ content, allowedMentions: { parse: [] } });
// Traitement des commandes slash et contrôle des permissions côté serveur.
client.on(Events.InteractionCreate, async (i) => {
    // Ignore les autres interactions et les serveurs non configurés.
    if (!i.isChatInputCommand() || i.guildId !== guildId)
        return;
    try {
        // Accuse réception immédiatement ; le drapeau 64 rend la réponse éphémère.
        await i.deferReply({ flags: 64 });
        const n = i.commandName;
        // Les nouvelles commandes réutilisent la réponse privée déjà différée.
        if (await announcements.handle(i) || await week2.handle(i))
            return;
        // Charge les réglages nécessaires au traitement de la commande.
        const s = await settings(i.guildId);
        // Retourne la latence de la connexion Discord.
        if (n === 'ping')
            return await reply(i, `Bot opérationnel — ${client.ws.ping} ms`);
        // Historique des sanctions : contrôle d’accès, pagination et présentation.
        if (n === 'historique-sanctions') {
            if (!i.memberPermissions.has(P.ManageGuild)) {
                return await reply(i, 'Permission insuffisante.');
            }
            // Récupère le membre choisi et calcule le décalage SQL pour six résultats par page.
            const target = i.options.getUser('membre', true);
            const page = i.options.getInteger('page') ?? 1;
            const limit = 6;
            const offset = (page - 1) * limit;
            // Compte uniquement les sanctions du membre dans le serveur courant ; valeurs SQL paramétrées.
            const countRows = await db.query('SELECT COUNT(*) AS total FROM sanctions WHERE guild_id=? AND user_id=?', [i.guildId, target.id]);
            // Calcule le nombre de pages à partir du total retourné par MariaDB.
            const total = Number(countRows[0].total);
            const totalPages = Math.ceil(total / limit);
            // Traite séparément le cas où aucun résultat n’existe.
            if (total === 0) {
                return await reply(i, `Aucune sanction enregistrée pour ${target.tag}.`);
            }
            // Refuse une page située au-delà du dernier résultat.
            if (page > totalPages) {
                return await reply(i, `Page invalide. Ce membre possède ${total} sanction(s), répartie(s) sur ${totalPages} page(s).`);
            }
            // Sélectionne la page demandée ; le second tri par identifiant stabilise l’ordre en cas de dates identiques.
            const rows = await db.query(`SELECT id,type,reason,moderator_id,status,created_at
      FROM sanctions
      WHERE guild_id=? AND user_id=?
      ORDER BY created_at DESC,id DESC
      LIMIT ? OFFSET ?`, [i.guildId, target.id, limit, offset]);
            // Associe les types techniques aux libellés français.
            const typeLabels = {
                warn: 'Avertissement',
                kick: 'Expulsion',
                ban: 'Bannissement',
                delete: 'Suppression automatique'
            };
            // Traduit les états de traitement enregistrés en base.
            const statusLabels = {
                applied: 'Appliquée',
                pending: 'En attente',
                failed: 'Échouée'
            };
            // Construit le résumé de la page avec le nombre total de sanctions.
            const embed = brandEmbed('moderation')
                .setTitle(`Historique des sanctions de ${target.tag}`)
                .setThumbnail(target.displayAvatarURL())
                .setColor(0xCC5749)
                .setDescription(`Nombre total de sanctions : **${total}**\nPage **${page}/${totalPages}**`);
            // Ajoute un champ par sanction, sans dépasser six entrées.
            for (const sanction of rows) {
                const date = new Date(sanction.created_at).toLocaleString('fr-FR');
                // Limite le motif affiché à 350 caractères ; le motif complet reste en base.
                const reasonText = String(sanction.reason).slice(0, 350);
                embed.addFields({
                    name: `Sanction #${sanction.id} — ${typeLabels[sanction.type] ?? sanction.type}`,
                    value: `**Motif :** ${reasonText}\n**Modérateur :** <@${sanction.moderator_id}>\n**Statut :** ${statusLabels[sanction.status] ?? sanction.status}\n**Date :** ${date}`,
                    inline: false
                });
            }
            // Envoie le résultat dans la réponse privée, sans notification de mention.
            return await i.editReply({
                embeds: [embed],
                allowedMentions: { parse: [] }
            });
        }
        // Configuration des protections et des salons réservée à la gestion du serveur.
        if (['antiflood', 'antispam', 'antilink', 'config-signalements', 'config-tickets'].includes(n)) {
            if (!i.memberPermissions.has(P.ManageGuild))
                return await reply(i, 'Permission insuffisante.');
            // Vérifie que le salon n’est pas visible par le rôle @everyone et que le bot peut y écrire.
            if (n.startsWith('config-')) {
                const c = i.options.getChannel('salon', true);
                if (c.permissionsFor(i.guild.roles.everyone)?.has(P.ViewChannel))
                    return await reply(i, 'Choisissez un salon privé réservé à la modération.');
                if (!c.permissionsFor(i.guild.members.me)?.has([P.ViewChannel, P.SendMessages, P.EmbedLinks]))
                    return await reply(i, 'Permissions du bot insuffisantes dans ce salon.');
                // Sélectionne une colonne parmi les deux noms de configuration autorisés.
                const col = n === 'config-tickets' ? 'tickets_channel' : 'signalements_channel';
                await db.query(`UPDATE guild_settings SET ${col}=? WHERE guild_id=?`, [c.id, i.guildId]);
            }
            else {
                // Le nom de colonne provient du catalogue fermé des commandes de protection.
                await db.query(`UPDATE guild_settings SET ${n}=? WHERE guild_id=?`, [i.options.getBoolean('actif', true), i.guildId]);
                if (n !== 'antilink') {
                    // COALESCE conserve les seuils précédents lorsque les options sont absentes.
                    const prefix = n === 'antiflood' ? 'flood' : 'spam';
                    await db.query(`UPDATE guild_settings SET ${prefix}_limit=COALESCE(?,${prefix}_limit), ${prefix}_seconds=COALESCE(?,${prefix}_seconds) WHERE guild_id=?`, [i.options.getInteger('seuil'), i.options.getInteger('secondes'), i.guildId]);
                }
            }
            return await reply(i, 'Configuration enregistrée.');
        }
        // Les tickets et signalements suivent le même circuit de réception privée.
        if (n === 'signaler' || n === 'ticket') {
            // Sélectionne le salon correspondant au type de demande.
            const channelId = n === 'ticket' ? s.tickets_channel : s.signalements_channel;
            const c = channelId && await i.guild.channels.fetch(channelId);
            if (!c?.isTextBased() || c.permissionsFor(i.guild.roles.everyone)?.has(P.ViewChannel))
                return await reply(i, 'Salon privé de réception non configuré.');
            const r = i.options.getString('motif', true);
            // Limite les demandes à une par minute et par membre du serveur.
            const recent = await db.query('SELECT id FROM requests WHERE guild_id=? AND user_id=? AND created_at > NOW() - INTERVAL 1 MINUTE', [i.guildId, i.user.id]);
            if (recent.length)
                return await reply(i, 'Attendez une minute avant une nouvelle demande.');
            // Enregistre la demande avant sa transmission ; l’identifiant sert de référence.
            const result = await db.query('INSERT INTO requests(guild_id,user_id,type,reason) VALUES (?,?,?,?)', [i.guildId, i.user.id, n, r]);
            // Transmet le motif et l’identifiant de l’auteur dans un embed sans mention active.
            await c.send({ embeds: [brandEmbed('service').setTitle(`${n === 'ticket' ? 'Ticket' : 'Signalement'} · #${result.insertId}`).addFields({ name: 'Auteur', value: i.user.id }, { name: 'Motif', value: r }).setTimestamp()], allowedMentions: { parse: [] } });
            return await reply(i, `Demande #${result.insertId} transmise.`);
        }
        // Sanctions manuelles : permission spécifique, hiérarchie et traçabilité.
        if (['warn', 'kick', 'ban'].includes(n)) {
            // Sélectionne la permission Discord correspondant à la sanction.
            const perm = n === 'ban' ? P.BanMembers : n === 'kick' ? P.KickMembers : P.ModerateMembers;
            if (!i.memberPermissions.has(perm))
                return await reply(i, 'Permission insuffisante.');
            const target = await i.guild.members.fetch(i.options.getUser('membre', true).id);
            // Récupère le modérateur pour comparer les positions des rôles.
            const actor = await i.guild.members.fetch(i.user.id);
            // Interdit notamment l’auto-sanction, la sanction du propriétaire et les cibles de rang supérieur ou égal.
            if (target.id === actor.id || target.id === i.guild.ownerId || target.id === client.user.id || (actor.id !== i.guild.ownerId && actor.roles.highest.comparePositionTo(target.roles.highest) <= 0))
                return await reply(i, 'Hiérarchie des rôles incompatible.');
            // Vérifie que le bot peut effectivement expulser ou bannir la cible.
            if ((n === 'kick' && !target.kickable) || (n === 'ban' && !target.bannable))
                return await reply(i, 'Le bot ne peut pas sanctionner ce membre.');
            const r = i.options.getString('motif', true);
            // Crée une entrée au statut pending avant de tenter l’action Discord.
            const result = await db.query('INSERT INTO sanctions(guild_id,user_id,moderator_id,type,reason) VALUES (?,?,?,?,?)', [i.guildId, target.id, i.user.id, n, r]);
            try {
                if (n === 'kick')
                    await target.kick(r);
                if (n === 'ban')
                    await target.ban({ reason: r });
                // Tente d’envoyer un rappel privé ; un DM fermé ne bloque pas son enregistrement.
                if (n === 'warn')
                    await target.send({ content: `Rappel à l’ordre sur ${i.guild.name} : ${r}`, allowedMentions: { parse: [] } }).catch(() => { });
                // Marque la sanction comme appliquée après le traitement prévu.
                await db.query("UPDATE sanctions SET status='applied' WHERE id=?", [result.insertId]);
            }
            catch (e) {
                // Conserve une trace de l’échec avant de propager l’erreur.
                await db.query("UPDATE sanctions SET status='failed' WHERE id=?", [result.insertId]);
                throw e;
            }
            return await reply(i, `Sanction #${result.insertId} enregistrée.`);
        }
        await reply(i, 'Commande inconnue.');
    }
    catch (e) {
        console.error('Interaction :', e.code || e.name);
        if (i.deferred)
            await reply(i, 'Une erreur est survenue.').catch(() => { });
    }
});
// Modération automatique des messages entrants.
client.on(Events.MessageCreate, async (m) => {
    // Ignore les bots et les autres serveurs ; les modérateurs peuvent aussi gagner des XP.
    if (m.guildId !== guildId || m.author.bot || !m.member)
        return;
    try {
        // Conserve l'exemption de modération des membres habilités, sans exemption XP.
        if (m.member.permissions.has(P.ManageMessages)) {
            await week2.awardMessage(m);
            return;
        }
        const s = await settings(m.guildId);
        // Sépare les historiques par serveur et utilisateur.
        const key = `${m.guildId}:${m.author.id}`;
        const now = Date.now();
        const old = histories.get(key) || [];
        // Calcule le flood et le spam sur leurs fenêtres temporelles respectives.
        const f = detect(old, m.content, now, s.flood_seconds, s.flood_limit, s.spam_limit);
        const p = detect(old, m.content, now, s.spam_seconds, s.flood_limit, s.spam_limit);
        // Conserve au maximum 100 messages récents sur une durée de 60 secondes.
        histories.set(key, [...old.filter(x => now - x.time < 60000), { time: now, text: p.recent.at(-1).text }].slice(-100));
        // Priorité des protections : lien suspect, spam, puis flood.
        const why = s.antilink && suspicious(m.content) ? 'Lien suspect' : s.antispam && p.spam ? 'Spam' : s.antiflood && f.flood ? 'Flood' : null;
        // Ne crédite que les messages qui n'ont déclenché aucune protection active.
        if (!why) {
            await week2.awardMessage(m);
            return;
        }
        // Un message interdit mais non supprimable ne rapporte pas d'XP.
        if (!m.deletable)
            return;
        // Supprime le message avant de journaliser la sanction automatique.
        await m.delete();
        await db.query("INSERT INTO sanctions(guild_id,user_id,moderator_id,type,reason,status) VALUES (?,?,?,?,?,'applied')", [m.guildId, m.author.id, client.user.id, 'delete', why]);
    }
    catch (e) {
        console.error('Modération :', e.code || e.name);
    }
});
// Nettoyage périodique des historiques inactifs ; unref ne retient pas le processus.
setInterval(() => { const now = Date.now(); for (const [k, v] of histories)
    if (now - v.at(-1).time > 60000)
        histories.delete(k); }, 60000).unref();
// À la connexion, vérifie l’application et enregistre les commandes du serveur configuré.
client.once(Events.ClientReady, async (c) => { try {
    if (c.application.id !== env.DISCORD_CLIENT_ID)
        throw new Error('Application incorrecte');
    const g = await c.guilds.fetch(guildId);
    // Enregistre chaque commande sans effacer les autres commandes existantes.
    for (const command of commands)
        await g.commands.create(command.toJSON());
    // Synchronise les commandes persistantes et démarre les tâches XP.
    await week2.ready(g);
    announcements.ready(g);
    c.user.setActivity('PDLF | Développement V1.0');
    console.log(`Connecté : ${c.user.tag}`);
}
catch (e) {
    console.error('Initialisation Discord :', e.code || e.message);
    await shutdown();
    process.exitCode = 1;
} });
// Ferme la connexion Discord et le pool MariaDB lors de l’arrêt.
// Mémorise la procédure d'arrêt pour éviter une double fermeture.
let shutdownPromise;

async function shutdown() {
    // Réutilise la procédure si un arrêt est déjà en cours.
    if (!shutdownPromise) {
        shutdownPromise = (async () => {
            await announcements.stop();
            await week2.stop();
            client.destroy();
            await db.end();
        })();
    }

    return shutdownPromise;
}
// Intercepte les signaux d’arrêt habituels, notamment ceux du gestionnaire de processus.
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
try {
    // Prépare la base avant la connexion à Discord.
    await migrate();
    await week2.migrate();
    await announcements.migrate();
    await client.login(env.DISCORD_TOKEN);
}
catch (e) {
    console.error('Démarrage :', e.code || e.name);
    await shutdown();
    process.exitCode = 1;
}
