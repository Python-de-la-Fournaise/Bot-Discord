/** Présentation PDLF et panneaux de classement durables.
 * Un panneau désigne un message unique, pas une annonce à réémettre.
 */
import {EmbedBuilder,AttachmentBuilder,PermissionFlagsBits as P} from 'discord.js';
import {monthKey,progress,MONTHLY_BONUS} from './rules.js';
import {leaders} from './store.js';
import {boardBanner,xpCard} from './card.js';
import {panelMarker as marker,isOwnedPanel as hasMarker,findPanelMessage} from './panel-core.js';

const COLORS={permanent:0x50B1DF,mensuel:0xFF864D,niveau:0xFFC04D,moderation:0xCC5749,service:0x50B1DF};
const number=n=>Number(n).toLocaleString('fr-FR');
export function brandEmbed(kind='service'){
    return new EmbedBuilder().setColor(COLORS[kind]??COLORS.service)
        .setAuthor({name:'PYTHON DE LA FOURNAISE • PDLF'})
        .setFooter({text:'PDLF  •  Communauté informatique'});
}
function bannerName(kind){return 'pdlf-'+kind+'.png';}
function monthLabel(key){
    return new Intl.DateTimeFormat('fr-FR',{month:'long',year:'numeric',timeZone:'UTC'})
        .format(new Date(key+'-01T00:00:00Z'));
}

// Les dix premières places restent lisibles sur mobile ; les trois premières sont distinguées.
export function leaderboardEmbed(kind,rows,month=monthKey(),isPanel=false,page=1,pages=1){
    const monthly=kind==='mensuel',e=brandEmbed(kind)
        .setTitle(monthly?'🏆  Challenge mensuel — '+monthLabel(month):'🏅  Temple de la renommée')
        .setDescription(monthly?
            'L’activité du mois en texte et en vocal. Le vainqueur reçoit **'+MONTHLY_BONUS+' XP** permanents à la clôture.'
            :'Le classement de référence de la communauté, conservé sans remise à zéro.');
    const medals=['🥇','🥈','🥉'];
    const top=rows.map((r,j)=>{
        const n=(page-1)*10+j+1,p=progress(r.xp);
        return (n<=3?medals[n-1]:('**'+String(n).padStart(2,'0')+'.**'))+'  <@'+r.user_id+'>\n'+
            '     **'+number(r.xp)+' XP**'+(monthly?'':'  ·  Niveau '+number(p.level)+' · '+p.title);
    });
    e.addFields({name:monthly?'CLASSEMENT DU MOIS':'LES MEMBRES LES PLUS ACTIFS',value:top.slice(0,3).join('\n\n')||'Aucun membre classé pour le moment.'});
    if(top.length>3)e.addFields({name:'SUITE DU CLASSEMENT',value:top.slice(3).join('\n\n')});
    e.addFields({name:'Actualisation',value:isPanel?'Automatique · même message conservé':'Page '+page+' / '+pages,inline:true},
        {name:'Mode',value:monthly?'Texte + vocal':'Permanent',inline:true});
    if(isPanel)e.setFooter({text:marker(kind)});
    return e;
}
const availableChannel=(channel,guild)=>channel?.isTextBased()&&typeof channel.send==='function'&&
    channel.permissionsFor(guild.members.me)?.has([P.ViewChannel,P.SendMessages,P.EmbedLinks,P.AttachFiles,P.ReadMessageHistory]);

export function createPanels({db,client,guildId}){
    let queue=Promise.resolve(), stopped=false;
    const cache=new Map();
    const serial=fn=>{const task=queue.then(fn,fn);queue=task.catch(()=>{});return task;};
    async function getChannel(guild,id){
        const c=await guild.channels.fetch(id);
        if(!availableChannel(c,guild))throw new Error('Salon indisponible ou permissions insuffisantes.');
        return c;
    }
    async function refreshOne(guild,row){
        const channel=await getChannel(guild,row.channel_id);
        const result=await leaders(db,guildId,row.kind==='mensuel',1);
        const data=leaderboardEmbed(row.kind,result.rows,monthKey(),true);
        const signature=JSON.stringify(data.toJSON());
        let message=await findPanelMessage(channel,row,client.user.id);
        const filename=bannerName(row.kind);
        data.setImage('attachment://'+filename);
        const embeds=[data],allowedMentions={parse:[]};
        const image=()=>new AttachmentBuilder(boardBanner(row.kind),{name:filename});
        if(!message){
            message=await channel.send({embeds,files:[image()],allowedMentions});
        }else if(cache.get(row.kind)!==signature||!message.attachments.some(a=>a.name===filename)){
            // Si la bannière existe, conserve exactement la pièce jointe du message.
            if(message.attachments.some(a=>a.name===filename)){
                await message.edit({embeds,attachments:message.attachments.map(a=>({id:a.id})),allowedMentions});
            }else{
                await message.edit({embeds,attachments:[],files:[image()],allowedMentions});
            }
        }
        // Enregistre le message réel, y compris si une récupération après arrêt l'a retrouvé.
        if(row.message_id!==message.id)
            await db.query('UPDATE xp_panels SET message_id=? WHERE guild_id=? AND kind=? AND channel_id=?',[message.id,guildId,row.kind,row.channel_id]);
        cache.set(row.kind,signature);
        return message;
    }
    async function refresh(guild){
        if(stopped)return;
        return serial(async()=>{
            const rows=await db.query("SELECT * FROM xp_panels WHERE guild_id=? AND kind IN ('permanent','mensuel')",[guildId]);
            for(const row of rows){
                try{await refreshOne(guild,row);}catch(e){console.error('[XP] Panneau '+row.kind+' :',e.code??e.message);}
            }
        });
    }
    async function configure(guild,kind,channel){
        if(!['permanent','mensuel','niveau'].includes(kind))throw new RangeError('Type de panneau invalide.');
        if(!availableChannel(channel,guild))throw new RangeError('Permissions du bot insuffisantes dans ce salon.');
        return serial(async()=>{
            const [old]=await db.query('SELECT * FROM xp_panels WHERE guild_id=? AND kind=?',[guildId,kind]);
            if(old?.channel_id===channel.id){
                if(kind!=='niveau')await refreshOne(guild,old);
                return;
            }
            // Configure le nouveau salon avant la publication ; les échecs restent récupérables.
            await db.query('INSERT INTO xp_panels(guild_id,kind,channel_id,message_id) VALUES (?,?,?,NULL) ON DUPLICATE KEY UPDATE channel_id=VALUES(channel_id),message_id=NULL',[guildId,kind,channel.id]);
            cache.delete(kind);
            if(kind!=='niveau'){
                await refreshOne(guild,{guild_id:guildId,kind,channel_id:channel.id,message_id:null});
                // Un changement de salon volontaire supprime seulement l'ancien panneau signé du bot.
                if(old?.message_id){
                    try{
                        const c=await guild.channels.fetch(old.channel_id),m=await c?.messages?.fetch(old.message_id);
                        if(hasMarker(m,kind,client.user.id))await m.delete();
                    }catch(e){if(Number(e.code)!==10008)console.warn('[XP] Ancien panneau à retirer manuellement.');}
                }
            }
        });
    }
    async function announce(guild,id,before,after,source){
        const previous=progress(before),next=progress(after);
        if(next.level<=previous.level)return false;
        const [row]=await db.query("SELECT channel_id FROM xp_panels WHERE guild_id=? AND kind='niveau'",[guildId]);
        if(!row)return false; // Ne pas encombrer un salon arbitraire.
        const channel=await getChannel(guild,row.channel_id);
        const member=await guild.members.fetch(id);
        const e=brandEmbed('niveau').setTitle('✨  Nouveau niveau débloqué !')
            .setDescription('Félicitations <@'+id+'>, tu as atteint le **niveau '+number(next.level)+'** !')
            .addFields({name:'Niveau précédent',value:number(previous.level),inline:true},
                {name:'Nouveau niveau',value:number(next.level),inline:true},
                {name:'Expérience totale',value:number(next.total)+' XP',inline:true})
            .setThumbnail(member.displayAvatarURL()).setImage('attachment://niveau-pdlf.png').setTimestamp()
            .setFooter({text:'PDLF • '+next.title+' · '+(source==='voice'?'Activité vocale':source==='text'?'Messages':source==='mensuel'?'Récompense mensuelle':'Crédit XP')});
        await channel.send({embeds:[e],files:[new AttachmentBuilder(xpCard(next,previous.level,member.displayName),{name:'niveau-pdlf.png'})],allowedMentions:{parse:[]}});
        return true;
    }
    return {refresh,configure,announce,async stop(){stopped=true;await queue;}};
}
