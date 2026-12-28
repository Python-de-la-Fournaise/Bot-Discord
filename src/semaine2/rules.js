/** Règles métier XP, utilisées à la fois par les commandes, les images et le site. */
export const XP_MESSAGE = 10;
export const XP_VOICE = 25;
// Chaque nouveau message admissible est crédité; remettre 60_000 si le tuteur
// maintient formellement la limitation initiale à un message par minute.
export const COOLDOWN_MS = 0;
export const VOICE_INTERVAL_MS = 300_000;
export const MONTHLY_BONUS = 500;
// Limite technique de précision JavaScript seulement, pas de niveau maximum de jeu.
export const XP_MAX = Number.MAX_SAFE_INTEGER;
export const ADMIN_MAX = 1_000_000_000;

// La courbe cumulative est croissante, sans tableau de niveaux fini.
// L'écart entre deux niveaux augmente avec le niveau : départ facile, suite plus longue.
export function threshold(level) {
    if (!Number.isSafeInteger(level) || level < 0) throw new RangeError('Niveau invalide.');
    return Math.round(100 * level ** 1.65);
}
const titles = ['Connexion','Initialisation','Téléchargement','Byte','Ko','Mo','Go','To','5 To','10 To','50 To','100 To'];
const rewardLevels = [0,1,3,5,10,15,20,30,40,60,80,100];
// Onze paliers de récompense distincts du système de niveaux illimités.
export const LEVELS = Object.freeze(titles.map((title,tier)=>Object.freeze({
    tier, level:rewardLevels[tier], title, xp:threshold(rewardLevels[tier])
})));

export function progress(xp) {
    const total = Math.min(XP_MAX, Math.max(0,Number(xp)||0));
    // Recherche du niveau réel autour de l'inverse mathématique, sans boucle jusqu'au niveau.
    let level=Math.floor((total/100)**(1/1.65));
    while(threshold(level+1)<=total) level++;
    while(level>0&&threshold(level)>total) level--;
    const current=LEVELS.findLast(r=>r.level<=level);
    const next={level:level+1,xp:threshold(level+1)};
    const base=threshold(level);
    return { level,tier:current.tier,title:current.title,xp:base,total,next,
        percent:Math.floor(100*(total-base)/(next.xp-base)) };
}
export function monthKey(ms=Date.now()){return new Date(ms+4*3_600_000).toISOString().slice(0,7);}
export function canEarn(last,now,delay=COOLDOWN_MS){return last===0||now-last>=delay;}
export function adjusted(balance,delta){
    const result=Number(balance)+Number(delta);
    if(!Number.isSafeInteger(result)||result<0||result>XP_MAX)
        throw new RangeError('Solde insuffisant ou limite technique XP dépassée.');
    return result;
}
export function validName(name){return /^[a-z0-9][a-z0-9_-]{0,31}$/.test(name);}
export function eligibleMessage(m){
    return !m.author?.bot&&!m.webhookId&&!m.system&&(
        (typeof m.content==='string'&&m.content.trim().length>0)||Number(m.attachments?.size??0)>0);
}

/** Chronomètre de présence éligible. Aucun gain hors ligne ni crédit rétroactif.
 * La durée repart de zéro si le membre change de salon ou si le groupe passe sous deux.
 */
export class VoiceTracker{
    constructor(){this.sessions=new Map();}
    update(states,now){
        const groups=new Map();
        for(const s of states){
            if(!s.eligible||!s.channelId)continue;
            if(!groups.has(s.channelId))groups.set(s.channelId,[]);
            groups.get(s.channelId).push(s.id);
        }
        const active=new Map();
        for(const [channelId,members] of groups){
            if(members.length<2)continue;
            for(const id of members)active.set(id,channelId);
        }
        for(const [id,s] of this.sessions)if(active.get(id)!==s.channelId)this.sessions.delete(id);
        for(const [id,channelId] of active)if(!this.sessions.has(id))
            this.sessions.set(id,{channelId,since:now});
    }
    due(now){
        return [...this.sessions].filter(([,s])=>now-s.since>=VOICE_INTERVAL_MS).map(([id,s])=>({id,channelId:s.channelId,since:s.since}));
    }
    // Ne décale pas une session qui aurait changé pendant une requête SQL.
    credited(entry,now){
        const s=this.sessions.get(entry.id);
        if(s&&s.channelId===entry.channelId&&s.since===entry.since)s.since=now;
    }
    clear(){this.sessions.clear();}
}
