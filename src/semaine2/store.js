/** Persistance XP : aucune modification des tables historiques de modération. */
import { readFile } from 'node:fs/promises';
import { adjusted, canEarn, monthKey, progress, XP_MESSAGE, XP_VOICE, XP_MAX, MONTHLY_BONUS, VOICE_INTERVAL_MS } from './rules.js';

// Toutes les opérations à plusieurs écritures passent par une transaction InnoDB.
export async function transaction(db, fn) {
    const c = await db.getConnection();
    try {
        await c.beginTransaction();
        const result = await fn(c);
        await c.commit();
        return result;
    } catch (e) {
        await c.rollback().catch(() => {});
        throw e;
    } finally { c.release(); }
}

// Le script SQL est partagé entre la migration manuelle et celle du démarrage.
export async function migrateWeek2(db) {
    const sql = await readFile(new URL('../../database/migrations/002_semaine2_xp.sql', import.meta.url), 'utf8');
    // Le fichier contient uniquement du DDL sans chaînes contenant un point-virgule.
    for (const statement of sql.replace(/^\s*--.*$/gm, '').split(';').map(s=>s.trim()).filter(Boolean))
        await db.query(statement);
}

// Crée au besoin la ligne du membre puis verrouille son solde jusqu'au commit.
async function lockMember(c, guild, id) {
    await c.query('INSERT IGNORE INTO xp_members(guild_id,user_id) VALUES (?,?)', [guild,id]);
    const [row] = await c.query('SELECT xp,last_award_ms,last_voice_ms FROM xp_members WHERE guild_id=? AND user_id=? FOR UPDATE', [guild,id]);
    return { xp: Number(row.xp), last: Number(row.last_award_ms), voice: Number(row.last_voice_ms) };
}
async function setXP(c,guild,id,xp) {
    await c.query('UPDATE xp_members SET xp=? WHERE guild_id=? AND user_id=?', [xp,guild,id]);
}
async function audit(c,guild,actor,source,target,operation,amount,reason) {
    await c.query('INSERT INTO xp_audit(guild_id,actor_id,source_id,target_id,operation,amount,reason) VALUES (?,?,?,?,?,?,?)',
        [guild,actor,source,target,operation,amount,reason]);
}

// Le verrou du membre sérialise les gains texte et voix. L'identifiant de message
// et le crédit sont dans la même transaction, donc les doublons ne rapportent rien.
export function award(db,guild,id,{source='text',messageId=null,clock=Date.now}={}) {
    if(!['text','voice'].includes(source)|| (source==='text'&&!messageId))
        throw new RangeError('Source XP invalide.');
    return transaction(db, async c=>{
        const old=await lockMember(c,guild,id);
        const now=clock(), vocal=source==='voice';
        if(!canEarn(vocal?old.voice:old.last,now,vocal?VOICE_INTERVAL_MS:undefined))return null;
        if(!vocal){
            const inserted=await c.query('INSERT IGNORE INTO xp_message_events(guild_id,message_id,user_id) VALUES (?,?,?)',[guild,messageId,id]);
            if(Number(inserted.affectedRows)!==1)return null;
        }
        const gain=vocal?XP_VOICE:XP_MESSAGE;
        const xp=Math.min(XP_MAX,old.xp+gain);
        // Le nom de colonne ne vient jamais d'une entrée externe.
        const column=vocal?'last_voice_ms':'last_award_ms';
        await c.query(`UPDATE xp_members SET xp=?,${column}=? WHERE guild_id=? AND user_id=?`,[xp,now,guild,id]);
        await c.query(`INSERT INTO xp_monthly(guild_id,month_key,user_id,xp,text_xp,voice_xp) VALUES (?,?,?,?,?,?)
            ON DUPLICATE KEY UPDATE xp=LEAST(?,xp+VALUES(xp)),
            text_xp=LEAST(?,text_xp+VALUES(text_xp)),voice_xp=LEAST(?,voice_xp+VALUES(voice_xp))`,
            [guild,monthKey(now),id,gain,vocal?0:gain,vocal?gain:0,XP_MAX,XP_MAX,XP_MAX]);
        return {xp,oldXP:old.xp,gain,source};
    });
}

// Ajout/retrait/transfert affectent uniquement le classement permanent.
// Deux comptes sont toujours verrouillés dans le même ordre (évite les interblocages).
export async function adjustXP(db,guild,actor,operation,source,target,amount,reason) {
    if (!['ajout','retrait','transfert'].includes(operation) || !Number.isInteger(amount) || amount<=0 || amount>XP_MAX)
        throw new RangeError('Opération ou montant invalide.');
    if (operation==='transfert' && source===target) throw new RangeError('Les deux membres doivent être différents.');
    return transaction(db,async c=>{
        const ids=[...new Set([source,target].filter(Boolean))].sort();
        const balances=new Map();
        for(const id of ids) balances.set(id,(await lockMember(c,guild,id)).xp);
        if(source) balances.set(source,adjusted(balances.get(source),-amount));
        if(target) balances.set(target,adjusted(balances.get(target),amount));
        for(const [id,xp] of balances) await setXP(c,guild,id,xp);
        await audit(c,guild,actor,source,target,operation,amount,reason);
        return { balances:Object.fromEntries(balances), oldXP: target ? balances.get(target)-amount : null };
    });
}

// Classement déterministe : XP décroissant puis identifiant Discord croissant.
export async function profile(db,guild,id,month=monthKey()) {
    const [row] = await db.query('SELECT xp FROM xp_members WHERE guild_id=? AND user_id=?',[guild,id]);
    const xp=Number(row?.xp??0);
    const [rankRow]=await db.query('SELECT COUNT(*) AS n FROM xp_members WHERE guild_id=? AND (xp>? OR (xp=? AND user_id<?))',
        [guild,xp,xp,id]);
    const [monthly]=await db.query('SELECT xp,text_xp,voice_xp FROM xp_monthly WHERE guild_id=? AND month_key=? AND user_id=?',[guild,month,id]);
    const mxp=Number(monthly?.xp??0);
    const [mr]=await db.query('SELECT COUNT(*) AS n FROM xp_monthly WHERE guild_id=? AND month_key=? AND (xp>? OR (xp=? AND user_id<?))',
        [guild,month,mxp,mxp,id]);
    return { ...progress(xp), rank:xp>0?Number(rankRow.n)+1:null, monthlyXP:mxp,
        monthlyRank:mxp>0?Number(mr.n)+1:null, textXP:Number(monthly?.text_xp??0),voiceXP:Number(monthly?.voice_xp??0) };
}
export async function leaders(db,guild,monthly=false,page=1,month=monthKey()) {
    const args=monthly?[guild,month]:[guild];
    const table=monthly?'xp_monthly':'xp_members';
    const where=monthly?'guild_id=? AND month_key=? AND xp>0':'guild_id=? AND xp>0';
    const [count]=await db.query(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`,args);
    const pages=Math.max(1,Math.ceil(Number(count.n)/10));
    if(page>pages) return {rows:[],pages,invalid:true};
    const rows=await db.query(`SELECT user_id,xp FROM ${table} WHERE ${where} ORDER BY xp DESC,user_id ASC LIMIT 10 OFFSET ?`,[...args,(page-1)*10]);
    return { rows,pages,invalid:false };
}

// Un mois clos est réglé une seule fois. Le bonus et la ligne de récompense
// sont atomiques : un redémarrage ne peut pas attribuer le bonus deux fois.
export async function settleMonths(db,guild,botId,now=Date.now()) {
    // Attend deux minutes à la frontière du mois pour laisser finir les crédits en cours.
    const cutoff=monthKey(now-120_000);
    const months=await db.query(`SELECT DISTINCT m.month_key FROM xp_monthly m
        LEFT JOIN xp_monthly_rewards r ON r.guild_id=m.guild_id AND r.month_key=m.month_key
        WHERE m.guild_id=? AND m.month_key<? AND r.month_key IS NULL ORDER BY m.month_key`,[guild,cutoff]);
    const results=[];
    for(const {month_key:month} of months){
        const result=await transaction(db,async c=>{
            const [winner]=await c.query('SELECT user_id,xp FROM xp_monthly WHERE guild_id=? AND month_key=? ORDER BY xp DESC,user_id ASC LIMIT 1',[guild,month]);
            if(!winner) return null;
            const prev=await lockMember(c,guild,winner.user_id);
            const bonus=Math.min(MONTHLY_BONUS,XP_MAX-prev.xp);
            const inserted=await c.query('INSERT IGNORE INTO xp_monthly_rewards(guild_id,month_key,user_id,bonus,activity_xp) VALUES (?,?,?,?,?)',
                [guild,month,winner.user_id,bonus,Number(winner.xp)]);
            if(Number(inserted.affectedRows)!==1) return null;
            await setXP(c,guild,winner.user_id,prev.xp+bonus);
            await audit(c,guild,botId,null,winner.user_id,'mensuel',bonus,'Récompense du mois '+month);
            return {month,id:winner.user_id,xp:prev.xp+bonus,oldXP:prev.xp,bonus};
        });
        if(result) results.push(result);
    }
    return results;
}
