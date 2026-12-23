import {Client,GatewayIntentBits,PermissionFlagsBits as P,SlashCommandBuilder,ChannelType,Events,EmbedBuilder} from 'discord.js';
import mariadb from 'mariadb';
import {detect,suspicious} from './rules.js';
const env=process.env;
for(const k of ['DISCORD_TOKEN','DISCORD_CLIENT_ID','DISCORD_GUILD_ID','DB_HOST','DB_NAME','DB_USER','DB_PASSWORD']) if(!env[k]) throw new Error(`Variable manquante : ${k}`);
const db=mariadb.createPool({host:env.DB_HOST,port:Number(env.DB_PORT||3306),user:env.DB_USER,password:env.DB_PASSWORD,database:env.DB_NAME,connectionLimit:5});
const client=new Client({intents:[GatewayIntentBits.Guilds,GatewayIntentBits.GuildMessages,GatewayIntentBits.MessageContent,GatewayIntentBits.GuildMembers]});
const guildId=env.DISCORD_GUILD_ID;
const histories=new Map();
const admin=(name,description)=>new SlashCommandBuilder().setName(name).setDescription(description).setDefaultMemberPermissions(P.ManageGuild);
const user=(name,description)=>new SlashCommandBuilder().setName(name).setDescription(description);
const reason=o=>o.setName('motif').setDescription('Motif détaillé').setRequired(true).setMaxLength(500);
const member=o=>o.setName('membre').setDescription('Membre concerné').setRequired(true);
const commands=[user('ping','Vérifier la disponibilité du bot'),...['antiflood','antispam','antilink'].map(n=>admin(n,'Configurer la protection '+n).addBooleanOption(o=>o.setName('actif').setDescription('Activer la protection').setRequired(true)).addIntegerOption(o=>o.setName('seuil').setDescription('Nombre de messages (flood ou spam)').setMinValue(2).setMaxValue(30)).addIntegerOption(o=>o.setName('secondes').setDescription('Fenêtre de détection').setMinValue(2).setMaxValue(60))),...['signalements','tickets'].map(n=>admin('config-'+n,'Configurer le salon de réception').addChannelOption(o=>o.setName('salon').setDescription('Salon privé de réception').addChannelTypes(ChannelType.GuildText).setRequired(true))),user('signaler','Signaler un problème').addStringOption(reason),user('ticket','Créer un ticket').addStringOption(reason),...['warn','kick','ban'].map(n=>user(n,'Sanction : '+n).setDefaultMemberPermissions(n==='ban'?P.BanMembers:n==='kick'?P.KickMembers:P.ModerateMembers).addUserOption(member).addStringOption(reason)),
admin('historique-sanctions','Consulter toutes les sanctions d’un membre')
  .addUserOption(o=>o.setName('membre').setDescription('Membre dont consulter les sanctions').setRequired(true))
  .addIntegerOption(o=>o.setName('page').setDescription('Numéro de page').setMinValue(1))];
async function migrate(){
 await db.query(`CREATE TABLE IF NOT EXISTS guild_settings (guild_id VARCHAR(20) PRIMARY KEY, antiflood BOOLEAN DEFAULT FALSE, antispam BOOLEAN DEFAULT FALSE, antilink BOOLEAN DEFAULT FALSE, flood_limit INT DEFAULT 6, spam_limit INT DEFAULT 3, flood_seconds INT DEFAULT 8, spam_seconds INT DEFAULT 15, signalements_channel VARCHAR(20), tickets_channel VARCHAR(20))`);
 await db.query(`CREATE TABLE IF NOT EXISTS sanctions (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, guild_id VARCHAR(20) NOT NULL, user_id VARCHAR(20) NOT NULL, moderator_id VARCHAR(20) NOT NULL, type VARCHAR(20) NOT NULL, reason VARCHAR(500) NOT NULL, status VARCHAR(20) NOT NULL DEFAULT 'pending', created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, INDEX idx_member(guild_id,user_id))`);
 await db.query(`CREATE TABLE IF NOT EXISTS requests (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, guild_id VARCHAR(20) NOT NULL, user_id VARCHAR(20) NOT NULL, type VARCHAR(20) NOT NULL, reason VARCHAR(500) NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`);
}
async function settings(id){await db.query('INSERT IGNORE INTO guild_settings(guild_id) VALUES (?)',[id]); return (await db.query('SELECT * FROM guild_settings WHERE guild_id=?',[id]))[0];}
const reply=(i,content)=>i.editReply({content,allowedMentions:{parse:[]}});
client.on(Events.InteractionCreate,async i=>{
 if(!i.isChatInputCommand()||i.guildId!==guildId) return;
 try {
 await i.deferReply({flags:64}); const n=i.commandName; const s=await settings(i.guildId);
 if(n==='ping') return await reply(i,`Bot opérationnel — ${client.ws.ping} ms`);
 if(n==='historique-sanctions'){
   if(!i.memberPermissions.has(P.ManageGuild)){
     return await reply(i,'Permission insuffisante.');
   }

   const target=i.options.getUser('membre',true);
   const page=i.options.getInteger('page')??1;
   const limit=6;
   const offset=(page-1)*limit;

   const countRows=await db.query(
     'SELECT COUNT(*) AS total FROM sanctions WHERE guild_id=? AND user_id=?',
     [i.guildId,target.id]
   );

   const total=Number(countRows[0].total);
   const totalPages=Math.ceil(total/limit);

   if(total===0){
     return await reply(i,`Aucune sanction enregistrée pour ${target.tag}.`);
   }

   if(page>totalPages){
     return await reply(i,`Page invalide. Ce membre possède ${total} sanction(s), répartie(s) sur ${totalPages} page(s).`);
   }

   const rows=await db.query(
     `SELECT id,type,reason,moderator_id,status,created_at
      FROM sanctions
      WHERE guild_id=? AND user_id=?
      ORDER BY created_at DESC,id DESC
      LIMIT ? OFFSET ?`,
     [i.guildId,target.id,limit,offset]
   );

   const typeLabels={
     warn:'Avertissement',
     kick:'Expulsion',
     ban:'Bannissement',
     delete:'Suppression automatique'
   };

   const statusLabels={
     applied:'Appliquée',
     pending:'En attente',
     failed:'Échouée'
   };

   const embed=new EmbedBuilder()
     .setTitle(`Historique des sanctions de ${target.tag}`)
     .setThumbnail(target.displayAvatarURL())
     .setColor(0x3498DB)
     .setDescription(`Nombre total de sanctions : **${total}**\nPage **${page}/${totalPages}**`);

   for(const sanction of rows){
     const date=new Date(sanction.created_at).toLocaleString('fr-FR');
     const reasonText=String(sanction.reason).slice(0,350);

     embed.addFields({
       name:`Sanction #${sanction.id} — ${typeLabels[sanction.type]??sanction.type}`,
       value:`**Motif :** ${reasonText}\n**Modérateur :** <@${sanction.moderator_id}>\n**Statut :** ${statusLabels[sanction.status]??sanction.status}\n**Date :** ${date}`,
       inline:false
     });
   }

   return await i.editReply({
     embeds:[embed],
     allowedMentions:{parse:[]}
   });
 }

 if(['antiflood','antispam','antilink','config-signalements','config-tickets'].includes(n)){
 if(!i.memberPermissions.has(P.ManageGuild)) return await reply(i,'Permission insuffisante.');
 if(n.startsWith('config-')){const c=i.options.getChannel('salon',true); if(c.permissionsFor(i.guild.roles.everyone)?.has(P.ViewChannel)) return await reply(i,'Choisissez un salon privé réservé à la modération.'); if(!c.permissionsFor(i.guild.members.me)?.has([P.ViewChannel,P.SendMessages,P.EmbedLinks])) return await reply(i,'Permissions du bot insuffisantes dans ce salon.'); const col=n==='config-tickets'?'tickets_channel':'signalements_channel'; await db.query(`UPDATE guild_settings SET ${col}=? WHERE guild_id=?`,[c.id,i.guildId]);}
 else {await db.query(`UPDATE guild_settings SET ${n}=? WHERE guild_id=?`,[i.options.getBoolean('actif',true),i.guildId]); if(n!=='antilink'){const prefix=n==='antiflood'?'flood':'spam'; await db.query(`UPDATE guild_settings SET ${prefix}_limit=COALESCE(?,${prefix}_limit), ${prefix}_seconds=COALESCE(?,${prefix}_seconds) WHERE guild_id=?`,[i.options.getInteger('seuil'),i.options.getInteger('secondes'),i.guildId]);}}
 return await reply(i,'Configuration enregistrée.');}
 if(n==='signaler'||n==='ticket'){
 const channelId=n==='ticket'?s.tickets_channel:s.signalements_channel; const c=channelId&&await i.guild.channels.fetch(channelId); if(!c?.isTextBased()||c.permissionsFor(i.guild.roles.everyone)?.has(P.ViewChannel)) return await reply(i,'Salon privé de réception non configuré.');
 const r=i.options.getString('motif',true); const recent=await db.query('SELECT id FROM requests WHERE guild_id=? AND user_id=? AND created_at > NOW() - INTERVAL 1 MINUTE',[i.guildId,i.user.id]); if(recent.length) return await reply(i,'Attendez une minute avant une nouvelle demande.');
 const result=await db.query('INSERT INTO requests(guild_id,user_id,type,reason) VALUES (?,?,?,?)',[i.guildId,i.user.id,n,r]); await c.send({embeds:[new EmbedBuilder().setTitle(`${n} #${result.insertId}`).addFields({name:'Auteur',value:i.user.id},{name:'Motif',value:r}).setTimestamp()],allowedMentions:{parse:[]}}); return await reply(i,`Demande #${result.insertId} transmise.`);}
 if(['warn','kick','ban'].includes(n)){
 const perm=n==='ban'?P.BanMembers:n==='kick'?P.KickMembers:P.ModerateMembers; if(!i.memberPermissions.has(perm)) return await reply(i,'Permission insuffisante.'); const target=await i.guild.members.fetch(i.options.getUser('membre',true).id); const actor=await i.guild.members.fetch(i.user.id); if(target.id===actor.id||target.id===i.guild.ownerId||target.id===client.user.id||(actor.id!==i.guild.ownerId&&actor.roles.highest.comparePositionTo(target.roles.highest)<=0)) return await reply(i,'Hiérarchie des rôles incompatible.');
 if((n==='kick'&&!target.kickable)||(n==='ban'&&!target.bannable)) return await reply(i,'Le bot ne peut pas sanctionner ce membre.');
 const r=i.options.getString('motif',true); const result=await db.query('INSERT INTO sanctions(guild_id,user_id,moderator_id,type,reason) VALUES (?,?,?,?,?)',[i.guildId,target.id,i.user.id,n,r]);
 try {if(n==='kick') await target.kick(r); if(n==='ban') await target.ban({reason:r}); if(n==='warn') await target.send({content:`Rappel à l’ordre sur ${i.guild.name} : ${r}`,allowedMentions:{parse:[]}}).catch(()=>{}); await db.query("UPDATE sanctions SET status='applied' WHERE id=?",[result.insertId]);} catch(e){await db.query("UPDATE sanctions SET status='failed' WHERE id=?",[result.insertId]);throw e;}
 return await reply(i,`Sanction #${result.insertId} enregistrée.`);}
 await reply(i,'Commande inconnue.');
 } catch(e){console.error('Interaction :',e.code||e.name); if(i.deferred) await reply(i,'Une erreur est survenue.').catch(()=>{});}
});
client.on(Events.MessageCreate,async m=>{
 if(m.guildId!==guildId||m.author.bot||!m.member||m.member.permissions.has(P.ManageMessages)) return;
 try {const s=await settings(m.guildId); const key=`${m.guildId}:${m.author.id}`; const now=Date.now(); const old=histories.get(key)||[]; const f=detect(old,m.content,now,s.flood_seconds,s.flood_limit,s.spam_limit); const p=detect(old,m.content,now,s.spam_seconds,s.flood_limit,s.spam_limit); histories.set(key,[...old.filter(x=>now-x.time<60000),{time:now,text:p.recent.at(-1).text}].slice(-100));
 const why=s.antilink&&suspicious(m.content)?'Lien suspect':s.antispam&&p.spam?'Spam':s.antiflood&&f.flood?'Flood':null; if(!why||!m.deletable) return; await m.delete(); await db.query("INSERT INTO sanctions(guild_id,user_id,moderator_id,type,reason,status) VALUES (?,?,?,?,?,'applied')",[m.guildId,m.author.id,client.user.id,'delete',why]);
 } catch(e){console.error('Modération :',e.code||e.name);}
});
setInterval(()=>{const now=Date.now();for(const [k,v] of histories) if(now-v.at(-1).time>60000) histories.delete(k);},60000).unref();
client.once(Events.ClientReady,async c=>{try {if(c.application.id!==env.DISCORD_CLIENT_ID) throw new Error('Application incorrecte');const g=await c.guilds.fetch(guildId);for(const command of commands) await g.commands.create(command.toJSON());c.user.setActivity('PDLF | Développement V0.7');console.log(`Connecté : ${c.user.tag}`);}catch(e){console.error('Initialisation Discord :',e.code||e.message);await shutdown();process.exitCode=1;}});
async function shutdown(){client.destroy();await db.end();}
process.once('SIGINT',shutdown);process.once('SIGTERM',shutdown);
try {await migrate();await client.login(env.DISCORD_TOKEN);} catch(e){console.error('Démarrage :',e.code||e.name);await shutdown();process.exitCode=1;}
