/** Extension PDLF semaine 2 : XP, récompenses et commandes personnalisées.
 * Les annonces et le répertoire sont gérés dans annonces.js.
 */
import { SlashCommandBuilder, PermissionFlagsBits as P, ChannelType } from 'discord.js';
import { LEVELS, ADMIN_MAX, XP_MESSAGE, XP_VOICE, MONTHLY_BONUS, eligibleMessage, progress, monthKey, validName, VoiceTracker } from './rules.js';
import { brandEmbed, leaderboardEmbed, createPanels } from './boards.js';
import { migrateWeek2, award, adjustXP, profile, leaders, settleMonths } from './store.js';
import { exportXP } from './export.js';

const user = (name,description)=>new SlashCommandBuilder().setName(name).setDescription(description);
const admin = (name,description)=>user(name,description).setDefaultMemberPermissions(P.ManageGuild);
const member=(o,name='membre')=>o.setName(name).setDescription('Membre concerné').setRequired(true);
const amount=o=>o.setName('montant').setDescription('Nombre de points XP').setMinValue(1).setMaxValue(ADMIN_MAX).setRequired(true);
const reason=o=>o.setName('motif').setDescription('Justification de l’opération').setMaxLength(500).setRequired(true);
const name=o=>o.setName('nom').setDescription('Nom sans barre oblique').setMinLength(1).setMaxLength(32).setRequired(true);
const desc=o=>o.setName('description').setDescription('Description dans Discord').setMinLength(1).setMaxLength(100).setRequired(true);
const response=o=>o.setName('reponse').setDescription('Texte renvoyé par la commande').setMinLength(1).setMaxLength(1800).setRequired(true);
const page=o=>o.setName('page').setDescription('Numéro de page').setMinValue(1).setMaxValue(10000);
const level=o=>o.setName('niveau').setDescription('Numéro du grade (1 à 11)').setMinValue(1).setMaxValue(11).setRequired(true);
const msg=(i,content,extra={})=>i.editReply({content,allowedMentions:{parse:[]},...extra});

// La définition des commandes reste indépendante des commandes de la V0.7.
export const commands=[
    user('niveau','Voir ton niveau, ton rang et ta progression XP')
        .addUserOption(o=>o.setName('membre').setDescription('Consulter un autre membre')),
    user('classement-xp','Consulter le classement XP permanent ou mensuel')
        .addStringOption(o=>o.setName('periode').setDescription('Classement à afficher').addChoices(
            {name:'Permanent',value:'permanent'},{name:'Mensuel',value:'mensuel'})).addIntegerOption(page),
    user('paliers-xp','Consulter les grades et leurs seuils XP'),
    admin('xp-gerer','Administrer les points XP permanents')
        .addSubcommand(s=>s.setName('ajout').setDescription('Ajouter des XP').addUserOption(o=>member(o)).addIntegerOption(amount).addStringOption(reason))
        .addSubcommand(s=>s.setName('retrait').setDescription('Retirer des XP').addUserOption(o=>member(o)).addIntegerOption(amount).addStringOption(reason))
        .addSubcommand(s=>s.setName('transfert').setDescription('Transférer des XP entre deux membres')
            .addUserOption(o=>member(o,'source')).addUserOption(o=>member(o,'destination')).addIntegerOption(amount).addStringOption(reason)),
    admin('xp-recompense','Configurer les rôles facultatifs des paliers XP')
        .addSubcommand(s=>s.setName('definir').setDescription('Associer un rôle sans permissions à un palier')
            .addIntegerOption(level).addRoleOption(o=>o.setName('role').setDescription('Rôle XP dédié').setRequired(true)))
        .addSubcommand(s=>s.setName('retirer').setDescription('Enlever une association (sans retirer les rôles acquis)').addIntegerOption(level))
        .addSubcommand(s=>s.setName('liste').setDescription('Afficher les associations'))
        .addSubcommand(s=>s.setName('synchroniser').setDescription('Attribuer les rôles acquis à un membre').addUserOption(o=>member(o))),
    admin('commande-personnalisee','Créer et administrer des commandes propres au serveur')
        .addSubcommand(s=>s.setName('creer').setDescription('Créer une commande slash personnalisée').addStringOption(name).addStringOption(desc).addStringOption(response))
        .addSubcommand(s=>s.setName('modifier').setDescription('Modifier une commande personnalisée').addStringOption(name).addStringOption(desc).addStringOption(response))
        .addSubcommand(s=>s.setName('supprimer').setDescription('Supprimer une commande personnalisée').addStringOption(name))
        .addSubcommand(s=>s.setName('liste').setDescription('Lister uniquement les commandes personnalisées').addIntegerOption(page)),
    admin('xp-salons','Configurer les salons des classements et des montées de niveau')
        .addSubcommand(s=>s.setName('definir').setDescription('Associer un type de publication à un salon')
            .addStringOption(o=>o.setName('type').setDescription('Type de publication').setRequired(true).addChoices(
                {name:'Classement permanent',value:'permanent'},{name:'Classement mensuel',value:'mensuel'},{name:'Montées de niveau',value:'niveau'}))
            .addChannelOption(o=>o.setName('salon').setDescription('Salon dédié').addChannelTypes(ChannelType.GuildText,ChannelType.GuildAnnouncement).setRequired(true)))
        .addSubcommand(s=>s.setName('etat').setDescription('Consulter les salons configurés')),
    user('recompenses-mensuelles','Consulter les derniers vainqueurs du classement mensuel')
];

// Ne jamais accorder de permissions via le système de récompenses.
// Seuls des rôles dédiés, non gérés par une intégration, sans permission et sous le bot sont admis.
function safeRole(guild,role) {
    return role && role.id!==guild.id && !role.managed && role.permissions.bitfield===0n &&
        guild.members.me?.permissions.has(P.ManageRoles) && role.editable;
}
async function resolveMember(guild,id) {
    const member=await guild.members.fetch(id);
    if(member.user.bot) throw new RangeError('Les bots ne participent pas au système XP.');
    return member;
}

export function createWeek2({db,client,guildId,baseCommands}) {
    // Réserve les commandes existantes et les nouvelles commandes statiques :
    // une commande personnalisée ne doit jamais les écraser.
    const panels=createPanels({db,client,guildId});
    const voice=new VoiceTracker();
    const reserved=new Set([...baseCommands,...commands].map(c=>c.name));
    let timer=null, running=false, stopping=false, dirty=true, lastExport=0,lastPanelRefresh=0;
    let currentGuild=null, customQueue=Promise.resolve();

    // Sérialise la création, la modification et la suppression de commandes sur cette instance.
    function serialize(fn) {
        const run=customQueue.then(fn,fn);
        customQueue=run.catch(()=>{});
        return run;
    }
    function logError(label,e){ console.error('[Semaine 2] '+label+':',e.code||e.name||'Erreur'); }

    // Attribution additive : pas de suppression de rôles universitaires ou déjà obtenus.
    async function applyRoles(guild,id,xp) {
        const rows=await db.query('SELECT level_no,role_id FROM xp_reward_roles WHERE guild_id=? AND level_no<=?',[guild.id,progress(xp).tier]);
        if(!rows.length) return 0;
        const member=await resolveMember(guild,id);
        let count=0;
        for(const row of rows){
            const role=await guild.roles.fetch(row.role_id);
            if(!safeRole(guild,role)) continue;
            if(!member.roles.cache.has(role.id)){
                await member.roles.add(role,'Récompense XP PDLF');
                count++;
            }
        }
        return count;
    }
    // Une défaillance Discord n'annule pas les points déjà enregistrés.
    async function tryRoles(guild,id,xp){
        try { return await applyRoles(guild,id,xp); } catch(e){ logError('Rôles XP',e); return 0; }
    }

    // Réenregistre uniquement les commandes détenues par ce module.
    // Ne jamais utiliser un remplacement global de toutes les commandes du serveur.
    async function syncCustom(guild) {
        const rows=await db.query('SELECT * FROM custom_commands WHERE guild_id=?',[guild.id]);
        const live=await guild.commands.fetch();
        const global=await client.application.commands.fetch();
        for(const row of rows){
            if(reserved.has(row.name) || global.some(c=>c.name===row.name)){
                console.warn('[Semaine 2] Nom personnalisé réservé : '+row.name); continue;
            }
            const existing=live.find(c=>c.name===row.name);
            if(existing && existing.id!==row.discord_id){
                console.warn('[Semaine 2] Collision de commande : '+row.name); continue;
            }
            try {
                const definition={name:row.name,description:row.description};
                const registered=existing
                    ? (existing.description===row.description ? existing : await guild.commands.edit(existing.id,definition))
                    : await guild.commands.create(definition);
                await db.query('UPDATE custom_commands SET discord_id=? WHERE guild_id=? AND name=?',[registered.id,guild.id,row.name]);
            } catch(e){ logError('Synchronisation '+row.name,e); }
        }
    }

    // Les opérations personnalisées utilisent des paramètres SQL et contrôlent les noms.
    async function customAdmin(i) {
        const op=i.options.getSubcommand();
        if(op==='liste'){
            const p=i.options.getInteger('page')??1;
            const rows=await db.query('SELECT name,description,discord_id FROM custom_commands WHERE guild_id=? ORDER BY name LIMIT 10 OFFSET ?',[guildId,(p-1)*10]);
            await msg(i,rows.length?rows.map(r=>'/'+r.name+' — '+r.description).join('\n'):'Aucune commande personnalisée sur cette page.');
            return;
        }
        const n=i.options.getString('nom',true).trim().toLowerCase();
        if(!validName(n)||reserved.has(n)) {await msg(i,'Nom invalide ou réservé.');return;}
        await serialize(async()=>{
            const [row]=await db.query('SELECT * FROM custom_commands WHERE guild_id=? AND name=?',[guildId,n]);
            const live=await i.guild.commands.fetch(), existing=live.find(c=>c.name===n);
            if(op==='creer'){
                const global=await client.application.commands.fetch();
                if(row||existing||global.some(c=>c.name===n)){await msg(i,'Ce nom est déjà utilisé.');return;}
                const d=i.options.getString('description',true), r=i.options.getString('reponse',true);
                // Persiste d'abord le contenu, puis enregistre l'identifiant de la commande Discord.
                await db.query('INSERT INTO custom_commands(guild_id,name,description,response,creator_id) VALUES (?,?,?,?,?)',[guildId,n,d,r,i.user.id]);
                let registered;
                try{
                    registered=await i.guild.commands.create({name:n,description:d});
                    await db.query('UPDATE custom_commands SET discord_id=? WHERE guild_id=? AND name=?',[registered.id,guildId,n]);
                }catch(e){
                    // Si Discord a déjà créé l'objet, tente d'annuler cette création, jamais un objet tiers.
                    if(registered) await i.guild.commands.delete(registered.id).catch(()=>{});
                    await db.query('DELETE FROM custom_commands WHERE guild_id=? AND name=?',[guildId,n]);
                    throw e;
                }
                await msg(i,'Commande /'+n+' créée.');return;
            }
            if(!row){await msg(i,'Commande personnalisée introuvable.');return;}
            if(existing && existing.id!==row.discord_id){await msg(i,'Collision avec une autre commande : aucune modification.');return;}
            if(op==='modifier'){
                if(!existing){await msg(i,'Commande Discord absente : redémarrer le bot pour la resynchroniser.');return;}
                const d=i.options.getString('description',true), r=i.options.getString('reponse',true);
                await i.guild.commands.edit(existing.id,{description:d});
                try { await db.query('UPDATE custom_commands SET description=?,response=? WHERE guild_id=? AND name=?',[d,r,guildId,n]); }
                catch(e){await i.guild.commands.edit(existing.id,{description:row.description}).catch(()=>{});throw e;}
                await msg(i,'Commande /'+n+' modifiée.');return;
            }
            if(existing) await i.guild.commands.delete(existing.id);
            await db.query('DELETE FROM custom_commands WHERE guild_id=? AND name=?',[guildId,n]);
            await msg(i,'Commande /'+n+' supprimée.');
        });
    }

    // Les annonces sont déclenchées uniquement quand un solde franchit un vrai niveau.
    // Les rôles restent liés aux onze grades, indépendamment du nombre de niveaux.
    async function onLevel(guild,id,oldXP,xp,source){
        const before=progress(oldXP),after=progress(xp);
        if(after.tier>before.tier)await tryRoles(guild,id,xp);
        if(after.level>before.level){
            try{await panels.announce(guild,id,oldXP,xp,source);}
            catch(e){logError('Annonce de niveau',e);}
        }
    }

    // Aucun inspecteur audio, aucune capture de voix : seulement les états Discord.
    // Deux humains non sourds dans un salon vocal non AFK sont nécessaires.
    function scanVoice(guild){
        voice.update([...guild.voiceStates.cache.values()].map(s=>({
            id:s.id,channelId:s.channelId,
            eligible:!!s.member&&!s.member.user.bot&&!s.selfDeaf&&!s.serverDeaf&&
                s.channelId!==guild.afkChannelId&&s.channel?.type===ChannelType.GuildVoice
        })),performance.now());
    }
    async function voiceTick(guild){
        // Une coupure du gateway ne doit pas compter comme présence supervisée.
        if(!client.isReady()){voice.clear();return;}
        scanVoice(guild);
        for(const entry of voice.due(performance.now())){
            if(stopping)break;
            // Une mise à jour vocale peut avoir invalidé la session pendant une requête.
            if(!voice.due(performance.now()).some(s=>s.id===entry.id&&s.since===entry.since&&s.channelId===entry.channelId))continue;
            try{
                const result=await award(db,guildId,entry.id,{source:'voice'});
                if(result){
                    voice.credited(entry,performance.now());
                    dirty=true;
                    await onLevel(guild,entry.id,result.oldXP,result.xp,'voice');
                }
            }catch(e){logError('Gain vocal',e);}
        }
    }

    // Une seule tâche d'arrière-plan à la fois, sans spam de nouveaux messages Discord.
    async function tick(){
        if(stopping||running||!currentGuild)return;
        running=true;
        try{
            await voiceTick(currentGuild);
            const settled=await settleMonths(db,guildId,client.user.id);
            for(const result of settled){
                dirty=true;
                console.log('[XP] Mois '+result.month+' : récompense de '+result.bonus+' XP enregistrée.');
                await onLevel(currentGuild,result.id,result.oldXP,result.xp,'mensuel');
            }
            if(dirty||Date.now()-lastExport>=60_000){
                dirty=false;
                try{await exportXP(db,guildId);lastExport=Date.now();}catch(e){dirty=true;throw e;}
            }
            if(Date.now()-lastPanelRefresh>=60_000){
                await panels.refresh(currentGuild);lastPanelRefresh=Date.now();
            }
        }catch(e){logError('Tâche périodique',e);}finally{running=false;}
    }

    async function handle(i){
        const n=i.commandName;
        const known=commands.some(c=>c.name===n);
        if(!known){
            // Le code de la V0.7 (et celui d'Irham) garde la priorité pour ses commandes.
            if(reserved.has(n))return false;
            const [row]=await db.query('SELECT response,discord_id FROM custom_commands WHERE guild_id=? AND name=?',[guildId,n]);
            if(!row||row.discord_id!==i.commandId)return false;
            await msg(i,'',{embeds:[brandEmbed('service').setTitle('/'+n).setDescription(row.response)]});return true;
        }
        if(['xp-gerer','xp-recompense','xp-salons','commande-personnalisee'].includes(n)&&!i.memberPermissions?.has(P.ManageGuild)){
            await msg(i,'Permission insuffisante.');return true;
        }
        try{
            if(n==='commande-personnalisee'){await customAdmin(i);return true;}
            if(n==='niveau'){
                const target=i.options.getUser('membre')??i.user;
                if(target.bot){await msg(i,'Les bots ne participent pas au classement.');return true;}
                const p=await profile(db,guildId,target.id);
                const fmt=n=>Number(n).toLocaleString('fr-FR');
                const e=brandEmbed('niveau').setTitle('Profil XP · '+target.username)
                    .setThumbnail(target.displayAvatarURL()).setDescription('**Niveau '+fmt(p.level)+'** · '+p.title)
                    .addFields({name:'Expérience permanente',value:fmt(p.total)+' XP',inline:true},
                        {name:'Rang permanent',value:p.rank?'#'+fmt(p.rank):'Non classé',inline:true},
                        {name:'Prochain niveau',value:fmt(p.next.xp-p.total)+' XP restants',inline:true},
                        {name:'XP du mois',value:fmt(p.monthlyXP)+' XP',inline:true},
                        {name:'Messages',value:fmt(p.textXP)+' XP',inline:true},
                        {name:'Vocal',value:fmt(p.voiceXP)+' XP',inline:true})
                    .setFooter({text:'PDLF • Niveau évolutif · '+monthKey()});
                // La carte PNG est exclusivement une célébration de montée de niveau,
                // jamais une image de barre de progression dans cette commande.
                await msg(i,'',{embeds:[e]});
            }else if(n==='classement-xp'){
                const monthly=i.options.getString('periode')==='mensuel', p=i.options.getInteger('page')??1;
                const result=await leaders(db,guildId,monthly,p);
                if(result.invalid)await msg(i,'Page inexistante.');
                else await msg(i,'',{embeds:[leaderboardEmbed(monthly?'mensuel':'permanent',result.rows,monthKey(),false,p,result.pages)]});
            }else if(n==='paliers-xp'){
                const e=brandEmbed('niveau').setTitle('Les grades PDLF')
                    .setDescription('Les niveaux ne sont pas plafonnés à onze. Les onze récompenses sont débloquées à des niveaux précis.\n\n'+
                        LEVELS.map(l=>'**Niveau '+l.level+'** · '+l.title+' — '+l.xp.toLocaleString('fr-FR')+' XP').join('\n'))
                    .addFields({name:'Messages',value:XP_MESSAGE+' XP par message admissible',inline:true},
                        {name:'Vocal',value:XP_VOICE+' XP / 5 min à deux ou plus',inline:true});
                await msg(i,'',{embeds:[e]});
            }else if(n==='xp-salons'){
                if(i.options.getSubcommand()==='etat'){
                    const rows=await db.query('SELECT kind,channel_id,message_id FROM xp_panels WHERE guild_id=? ORDER BY kind',[guildId]);
                    const e=brandEmbed('service').setTitle('Configuration des salons XP')
                        .setDescription(rows.map(r=>'**'+r.kind+'** · <#'+r.channel_id+'>'+(r.message_id?' — panneau enregistré':'')).join('\n')||'Aucun salon configuré.');
                    await msg(i,'',{embeds:[e]});
                }else{
                    const kind=i.options.getString('type',true),channel=i.options.getChannel('salon',true);
                    await panels.configure(i.guild,kind,channel);
                    await msg(i,'Salon configuré : <#'+channel.id+'>. Les classements seront modifiés dans le même message.');
                }
            }else if(n==='xp-gerer'){
                const op=i.options.getSubcommand(), quantity=i.options.getInteger('montant',true), why=i.options.getString('motif',true);
                const source=op==='transfert'?i.options.getUser('source',true):op==='retrait'?i.options.getUser('membre',true):null;
                const target=op==='transfert'?i.options.getUser('destination',true):op==='ajout'?i.options.getUser('membre',true):null;
                for(const u of [source,target].filter(Boolean)) await resolveMember(i.guild,u.id);
                const change=await adjustXP(db,guildId,i.user.id,op,source?.id??null,target?.id??null,quantity,why);
                dirty=true;
                const balances=change.balances;
                if(target)await onLevel(i.guild,target.id,change.oldXP,balances[target.id],'admin');
                await msg(i,'Opération enregistrée dans le journal XP.\n'+Object.entries(balances).map(([id,xp])=>`<@${id}> : **${xp} XP**`).join('\n'));
            }else if(n==='xp-recompense'){
                const op=i.options.getSubcommand();
                if(op==='liste'){
                    const rows=await db.query('SELECT level_no,role_id FROM xp_reward_roles WHERE guild_id=? ORDER BY level_no',[guildId]);
                    await msg(i,rows.map(r=>`Grade ${r.level_no} : <@&${r.role_id}>`).join('\n')||'Aucun rôle configuré.');
                }else{
                    if(!i.memberPermissions?.has(P.ManageRoles)){await msg(i,'Permission Gérer les rôles requise.');return true;}
                    if(op==='synchroniser'){
                        const member=await resolveMember(i.guild,i.options.getUser('membre',true).id);
                        const p=await profile(db,guildId,member.id);
                        const count=await applyRoles(i.guild,member.id,p.total);
                        await msg(i,count+' nouveau(x) rôle(s) XP attribué(s).');
                    }else{
                        const lv=i.options.getInteger('niveau',true);
                        if(op==='retirer'){
                            await db.query('DELETE FROM xp_reward_roles WHERE guild_id=? AND level_no=?',[guildId,lv]);
                            await msg(i,'Association retirée. Les rôles déjà obtenus sont conservés.');
                        }else{
                            const role=i.options.getRole('role',true), actor=await i.guild.members.fetch(i.user.id);
                            if(!safeRole(i.guild,role)||(actor.id!==i.guild.ownerId&&actor.roles.highest.comparePositionTo(role)<=0)){
                                await msg(i,'Choisissez un rôle dédié sans permissions, sous votre rôle et celui du bot.');return true;
                            }
                            const [other]=await db.query('SELECT level_no FROM xp_reward_roles WHERE guild_id=? AND role_id=?',[guildId,role.id]);
                            if(other&&Number(other.level_no)!==lv){await msg(i,'Ce rôle est déjà associé à un autre palier.');return true;}
                            // Une collision concurrente sur un rôle échoue au lieu de modifier un autre palier.
                            const [previous]=await db.query('SELECT level_no FROM xp_reward_roles WHERE guild_id=? AND level_no=?',[guildId,lv]);
                            if(previous) await db.query('UPDATE xp_reward_roles SET role_id=? WHERE guild_id=? AND level_no=?',[role.id,guildId,lv]);
                            else await db.query('INSERT INTO xp_reward_roles(guild_id,level_no,role_id) VALUES (?,?,?)',[guildId,lv,role.id]);
                            await msg(i,'Association enregistrée. Utilisez synchroniser pour un membre déjà éligible.');
                        }
                    }
                }
            }else if(n==='recompenses-mensuelles'){
                const rows=await db.query('SELECT month_key,user_id,bonus,activity_xp FROM xp_monthly_rewards WHERE guild_id=? ORDER BY month_key DESC LIMIT 10',[guildId]);
                await msg(i,'',{embeds:[brandEmbed('mensuel').setTitle('🏆 Panthéon des vainqueurs').setDescription('Récompense mensuelle : jusqu’à '+MONTHLY_BONUS+' XP permanents.\n\n'+(rows.map(r=>'**'+r.month_key+'** · <@'+r.user_id+'> — '+r.activity_xp+' XP ; bonus '+r.bonus).join('\n')||'Aucun mois clôturé.'))]});
            }
        }catch(e){if(e instanceof RangeError){await msg(i,e.message);}else{throw e;}}
        return true;
    }

    return {
        commands, handle,
        migrate:()=>migrateWeek2(db),
        // Appelé uniquement après le filtrage des messages de la modération existante.
        async awardMessage(m){
            if(stopping||m.guildId!==guildId||!eligibleMessage(m))return;
            try{
                const result=await award(db,guildId,m.author.id,{source:'text',messageId:m.id});
                if(!result)return;
                dirty=true;
                await onLevel(m.guild,m.author.id,result.oldXP,result.xp,'text');
            }catch(e){logError('Gain XP',e);}
        },
        voiceChanged(guild){if(!stopping&&currentGuild?.id===guild.id)scanVoice(guild);},
        voiceReset(){voice.clear();},
        async ready(guild){
            currentGuild=guild;
            voice.clear();scanVoice(guild);
            await serialize(()=>syncCustom(guild)).catch(e=>logError('Commandes personnalisées',e));
            await tick();
            if(!stopping&&!timer) {timer=setInterval(tick,15_000);timer.unref();}
        },
        // Empêche les nouvelles tâches avant la fermeture du pool MariaDB.
        async stop(){
            stopping=true;
            if(timer)clearInterval(timer);
            while(running)await new Promise(r=>setTimeout(r,25));
            voice.clear();
            await customQueue;
            await panels.stop();
        }
    };
}
