/** Export JSON atomique, versionné et lisible par le futur site web. */
import { mkdir, writeFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { LEVELS, monthKey, progress } from './rules.js';
import { transaction } from './store.js';

export async function exportXP(db,guild,directory='data/xp') {
    // Une transaction donne un instantané cohérent des trois tableaux.
    const month=monthKey();
    const snapshot=await transaction(db,async c=>{
        const members=await c.query('SELECT user_id,xp FROM xp_members WHERE guild_id=? AND xp>0 ORDER BY xp DESC,user_id ASC',[guild]);
        const monthly=await c.query('SELECT user_id,xp,text_xp,voice_xp FROM xp_monthly WHERE guild_id=? AND month_key=? AND xp>0 ORDER BY xp DESC,user_id ASC',[guild,month]);
        const rewards=await c.query('SELECT month_key,user_id,bonus,activity_xp FROM xp_monthly_rewards WHERE guild_id=? ORDER BY month_key DESC',[guild]);
        return { schemaVersion:2, guildId:guild, generatedAt:new Date().toISOString(), month,
            rewardTiers:LEVELS,
            permanent:members.map((r,i)=>({userId:r.user_id,rank:i+1,xp:Number(r.xp),level:progress(r.xp).level,title:progress(r.xp).title})),
            monthly:monthly.map((r,i)=>({userId:r.user_id,rank:i+1,xp:Number(r.xp),textXP:Number(r.text_xp??0),voiceXP:Number(r.voice_xp??0)})),
            rewards:rewards.map(r=>({month:r.month_key,userId:r.user_id,bonus:Number(r.bonus),activityXP:Number(r.activity_xp)})) };
    });
    // Les identifiants Discord restent des chaînes : aucune perte de précision JSON.
    // Ne jamais exporter les messages, tokens, mots de passe ou motifs d'administration.
    await mkdir(directory,{recursive:true,mode:0o700});
    const tmp=join(directory,'.'+guild+'.'+randomUUID()+'.tmp'), dest=join(directory,guild+'.json');
    try {
        await writeFile(tmp,JSON.stringify(snapshot,null,2)+'\n',{mode:0o600,flag:'wx'});
        await rename(tmp,dest);
    } finally { await rm(tmp,{force:true}); }
    return dest;
}
