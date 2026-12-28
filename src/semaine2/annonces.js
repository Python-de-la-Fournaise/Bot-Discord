/** Annonces personnalisées : création immédiate (base d'Irham), planification et aide.
 * Les annonces sont persistées avant leur envoi. Un envoi interrompu reste à vérifier
 * manuellement plutôt que d'être renvoyé automatiquement et de créer un doublon.
 */
import {SlashCommandBuilder,PermissionFlagsBits as P,ChannelType,PermissionsBitField,AttachmentBuilder} from 'discord.js';
import {announcementBanner} from './card.js';
import {brandEmbed} from './boards.js';
import {reunionDate,validateAnnouncement} from './embeds-rules.js';
const admin=(n,d)=>new SlashCommandBuilder().setName(n).setDescription(d).setDefaultMemberPermissions(P.ManageGuild);
const id=o=>o.setName('id').setDescription('Identifiant de l’annonce').setMinValue(1).setRequired(true);
const date=o=>o.setName('date').setDescription('Heure Réunion : AAAA-MM-JJ HH:mm');
const content=c=>c.addChannelOption(o=>o.setName('salon').setDescription('Salon de destination').addChannelTypes(ChannelType.GuildText,ChannelType.GuildAnnouncement).setRequired(true))
    .addStringOption(o=>o.setName('titre').setDescription('Titre').setMaxLength(256).setRequired(true))
    .addStringOption(o=>o.setName('description').setDescription('Contenu').setMaxLength(4000).setRequired(true))
    .addStringOption(o=>o.setName('couleur').setDescription('Couleur hexadécimale').setMaxLength(7))
    .addStringOption(o=>o.setName('image').setDescription('URL de l’image').setMaxLength(500))
    .addStringOption(o=>o.setName('pied-de-page').setDescription('Pied de page').setMaxLength(1500));
export const announcementCommands=[content(admin('embed-creer','Créer et envoyer ou programmer un embed')).addStringOption(date),
    admin('embed-programmes','Gérer les annonces programmées')
        .addSubcommand(s=>s.setName('liste').setDescription('Afficher les annonces récentes'))
        .addSubcommand(s=>s.setName('annuler').setDescription('Annuler une annonce en attente').addIntegerOption(id))
        .addSubcommand(s=>content(s.setName('modifier').setDescription('Modifier une annonce en attente').addIntegerOption(id).addStringOption(o=>date(o).setRequired(true)))),
    new SlashCommandBuilder().setName('commandes').setDescription('Consulter les commandes accessibles dans ce salon').addIntegerOption(o=>o.setName('page').setDescription('Page').setMinValue(1))];
const allowedMentions={parse:[]};
const reply=(i,content,embeds=[])=>i.editReply({content,embeds,allowedMentions});
function build(data){const e=brandEmbed('service').setTitle(data.title).setDescription(data.description).setColor(parseInt(data.color.replace('#',''),16)).setTimestamp();if(data.image)e.setImage(data.image);if(data.footer)e.setFooter({text:'PDLF • '+data.footer});return e;}
// Un bandeau PDLF est ajouté par défaut ; une image choisie par l'administrateur prime.
let banner;
function publication(data){
    const embed=build(data);
    if(data.image)return {embeds:[embed],allowedMentions};
    banner??=announcementBanner();
    embed.setImage('attachment://communication-pdlf.png');
    return {embeds:[embed],files:[new AttachmentBuilder(banner,{name:'communication-pdlf.png'})],allowedMentions};
}
const sendPerms=[P.ViewChannel,P.SendMessages,P.EmbedLinks,P.AttachFiles];
async function channelFor(guild,channelId,actorId){
    const channel=await guild.channels.fetch(channelId),actor=await guild.members.fetch(actorId);
    if(!channel?.isTextBased()||!channel.permissionsFor(guild.members.me)?.has(sendPerms)||!channel.permissionsFor(actor)?.has(sendPerms)||!actor.permissions.has(P.ManageGuild))throw new RangeError('Permissions insuffisantes dans le salon de destination.');
    return channel;
}
export function createAnnouncements({db,client,guildId}){
    let timer,active,stopping=false;
    // Le verrou SQL sur le statut empêche deux traitements de la même annonce.
    async function tick(guild){
        if(stopping||active)return;
        active=(async()=>{
            const rows=await db.query("SELECT * FROM scheduled_embeds WHERE guild_id=? AND status='pending' AND due_ms<=? ORDER BY due_ms LIMIT 10",[guildId,Date.now()]);
            for(const row of rows){
                const claimed=await db.query("UPDATE scheduled_embeds SET status='sending' WHERE guild_id=? AND id=? AND status='pending'",[guildId,row.id]);
                if(!claimed.affectedRows)continue;
                let channel,payload;
                try{channel=await channelFor(guild,row.channel_id,row.actor_id);payload=publication(validateAnnouncement(JSON.parse(row.payload)));}catch(e){await db.query("UPDATE scheduled_embeds SET status='failed' WHERE guild_id=? AND id=?",[guildId,row.id]);continue;}
                try{const sent=await channel.send(payload);await db.query("UPDATE scheduled_embeds SET status='sent',message_id=? WHERE guild_id=? AND id=?",[sent.id,guildId,row.id]);}
                catch(e){console.error('[Annonces] Envoi à vérifier :',String(row.id),e.code||e.name); /* statut sending conservé : résultat potentiellement ambigu */}
            }
        })();
        try{await active;}finally{active=null;}
    }
    async function handle(i){
        if(!announcementCommands.some(c=>c.name===i.commandName))return false;
        try{
            if(i.commandName==='commandes'){
                // Les permissions de base sont filtrées dans le salon courant. Les restrictions
                // d'intégration personnalisées peuvent encore réduire la liste côté Discord.
                if(!i.memberPermissions?.has(P.UseApplicationCommands)){await reply(i,'Commandes non autorisées dans ce salon.');return true;}
                const registered=await i.guild.commands.fetch();
                const globals=await client.application.commands.fetch();
                const unique=new Map([...globals.values(),...registered.values()].filter(c=>c.type===1).map(c=>[c.name,c]));
                const list=[...unique.values()].filter(c=>!c.defaultMemberPermissions||(c.defaultMemberPermissions.bitfield===0n?i.memberPermissions.has(P.Administrator):i.memberPermissions.has(new PermissionsBitField(c.defaultMemberPermissions.bitfield)))).sort((a,b)=>a.name.localeCompare(b.name));
                const page=i.options.getInteger('page')??1,pages=Math.max(1,Math.ceil(list.length/10));
                if(page>pages)throw new RangeError('Page inexistante.');
                const e=brandEmbed('service').setTitle('📚  Répertoire des commandes').setDescription('Commandes compatibles avec vos permissions de base. Discord peut appliquer des restrictions supplémentaires par rôle ou salon.');
                for(const c of list.slice((page-1)*10,page*10))e.addFields({name:'/'+c.name,value:c.description||'Commande disponible'});
                e.setFooter({text:`PDLF • Page ${page}/${pages}`});await reply(i,'',[e]);return true;
            }
            if(!i.memberPermissions?.has(P.ManageGuild)){await reply(i,'Permission insuffisante.');return true;}
            const op=i.commandName==='embed-creer'?'creer':i.options.getSubcommand();
            if(op==='liste'){
                const rows=await db.query('SELECT id,status,due_ms,channel_id,message_id FROM scheduled_embeds WHERE guild_id=? ORDER BY id DESC LIMIT 10',[guildId]);
                const e=brandEmbed('service').setTitle('🗓️  Agenda des publications').setDescription(rows.map(r=>`**#${r.id}** · ${r.status==='sending'?'À vérifier (envoi incertain)':r.status} · <#${r.channel_id}>\n<t:${Math.floor(Number(r.due_ms)/1000)}:F>${r.message_id?' · [Message](https://discord.com/channels/'+guildId+'/'+r.channel_id+'/'+r.message_id+')':''}`).join('\n\n')||'Aucune annonce.');await reply(i,'',[e]);return true;
            }
            if(op==='annuler'){
                const r=await db.query("UPDATE scheduled_embeds SET status='cancelled' WHERE guild_id=? AND id=? AND status='pending'",[guildId,i.options.getInteger('id',true)]);await reply(i,r.affectedRows?'Annonce annulée.':'Annonce absente ou déjà traitée.');return true;
            }
            const channel=await channelFor(i.guild,i.options.getChannel('salon',true).id,i.user.id);
            const data=validateAnnouncement({title:i.options.getString('titre',true),description:i.options.getString('description',true),color:i.options.getString('couleur')||'#50B1DF',image:i.options.getString('image'),footer:i.options.getString('pied-de-page')});
            const raw=i.options.getString('date');
            if(!raw){const sent=await channel.send(publication(data));await reply(i,'Annonce publiée : '+sent.url);return true;}
            const due=reunionDate(raw);if(due<=Date.now())throw new RangeError('La date doit être dans le futur.');
            if(op==='modifier'){
                const r=await db.query("UPDATE scheduled_embeds SET channel_id=?,actor_id=?,payload=?,due_ms=? WHERE guild_id=? AND id=? AND status='pending'",[channel.id,i.user.id,JSON.stringify(data),due,guildId,i.options.getInteger('id',true)]);await reply(i,r.affectedRows?'Annonce modifiée.':'Annonce absente ou déjà traitée.');
            }else{const r=await db.query('INSERT INTO scheduled_embeds(guild_id,channel_id,actor_id,payload,due_ms) VALUES (?,?,?,?,?)',[guildId,channel.id,i.user.id,JSON.stringify(data),due]);await reply(i,`Annonce #${r.insertId} programmée pour <t:${Math.floor(due/1000)}:F>.`);}
        }catch(e){if(e instanceof RangeError)await reply(i,e.message);else throw e;}
        return true;
    }
    return {handle,async migrate(){await db.query(`CREATE TABLE IF NOT EXISTS scheduled_embeds (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,guild_id VARCHAR(20) NOT NULL,channel_id VARCHAR(20) NOT NULL,actor_id VARCHAR(20) NOT NULL,payload TEXT NOT NULL,due_ms BIGINT UNSIGNED NOT NULL,status VARCHAR(20) NOT NULL DEFAULT 'pending',message_id VARCHAR(20),INDEX idx_due(guild_id,status,due_ms))`);},ready(guild){const run=()=>tick(guild).catch(e=>console.error('[Annonces]',e.code||e.name));run();timer=setInterval(run,15000);timer.unref();},async stop(){stopping=true;clearInterval(timer);await active;}};
}
