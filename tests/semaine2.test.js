/** Recette métier automatisée : sans token, sans base réelle et sans serveur Discord. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {inflateSync} from 'node:zlib';
import {LEVELS,threshold,progress,monthKey,canEarn,adjusted,validName,eligibleMessage,VoiceTracker,VOICE_INTERVAL_MS} from '../src/semaine2/rules.js';
import {xpCard,boardBanner} from '../src/semaine2/card.js';
import {transaction,award,adjustXP,settleMonths} from '../src/semaine2/store.js';
import {findPanelMessage,panelMarker} from '../src/semaine2/panel-core.js';

test('niveaux sans plafond de jeu, difficulté croissante et onze grades',()=>{
    assert.equal(LEVELS.length,12);assert.equal(threshold(1),100);
    for(let i=1;i<200;i++){
        assert.ok(threshold(i+1)-threshold(i)>threshold(i)-threshold(i-1));
        assert.equal(progress(threshold(i)).level,i);
    }
    assert.equal(progress(threshold(5000)).level,5000);
    for(const tier of LEVELS)assert.equal(progress(tier.xp).tier,tier.tier);
});
test('délai du texte configurable, XP par message par défaut',()=>{
    assert.equal(canEarn(1000,1001),true);
    assert.equal(canEarn(1000,60999,60000),false);
    assert.equal(canEarn(1000,61000,60000),true);
    assert.equal(canEarn(1000,300999,VOICE_INTERVAL_MS),false);
    assert.equal(canEarn(1000,301000,VOICE_INTERVAL_MS),true);
});
test('progression vers le niveau suivant, même après le dernier grade',()=>{
    assert.equal(progress(99).level,0);
    assert.equal(progress(100).level,1);
    assert.equal(progress(threshold(10000)).next.level,10001);
    assert.equal(progress(threshold(10000)).title,'100 To');
});
test('changement de mois à La Réunion',()=>{
    assert.equal(monthKey(Date.parse('2026-12-31T19:59:59Z')),'2026-12');
    assert.equal(monthKey(Date.parse('2026-12-31T20:00:00Z')),'2027-01');
});
test('contrôle des soldes',()=>{
    assert.equal(adjusted(50,-50),0);assert.equal(adjusted(50,20),70);
    assert.throws(()=>adjusted(5,-6),RangeError);
    assert.throws(()=>adjusted(Number.MAX_SAFE_INTEGER,1),RangeError);
    assert.throws(()=>adjusted(5,.5),RangeError);
});
test('commandes personnalisées : noms valides',()=>{
    for(const n of ['absence','edt','moyenne','info-stage','info_2'])assert.ok(validName(n));
    for(const n of ['','/edt','avec espace','École','A','a'.repeat(33)])assert.equal(validName(n),false);
});
test('messages admissibles et pièces jointes',()=>{
    const m={author:{bot:false},content:'Bonjour'};
    assert.ok(eligibleMessage(m));
    assert.equal(eligibleMessage({...m,author:{bot:true}}),false);
    assert.equal(eligibleMessage({...m,system:true}),false);
    assert.equal(eligibleMessage({...m,webhookId:'x'}),false);
    assert.equal(eligibleMessage({...m,content:'   '}),false);
    assert.ok(eligibleMessage({...m,content:'',attachments:{size:1}}));
});
const voiceState=(id,channel='a',eligible=true)=>({id,channelId:channel,eligible});
test('vocal : deux membres, cinq minutes, puis nouveau cycle',()=>{
    const v=new VoiceTracker();v.update([voiceState('a')],0);
    assert.deepEqual(v.due(400000),[]);
    v.update([voiceState('a'),voiceState('b')],400000);
    assert.deepEqual(v.due(699999),[]);
    const due=v.due(700000);assert.equal(due.length,2);
    due.forEach(s=>v.credited(s,700000));
    assert.deepEqual(v.due(999999),[]);assert.equal(v.due(1000000).length,2);
});
test('vocal : départ, changement de salon, sourd, reprise après arrêt',()=>{
    const v=new VoiceTracker();v.update([voiceState('a'),voiceState('b')],0);
    v.update([voiceState('a'),voiceState('b','a',false)],299000);
    assert.deepEqual(v.due(300000),[]);
    v.update([voiceState('a','b'),voiceState('b','b')],300000);
    assert.deepEqual(v.due(599999),[]);assert.equal(v.due(600000).length,2);
    v.clear();v.update([voiceState('a','b'),voiceState('b','b')],700000);
    assert.deepEqual(v.due(700000),[]);
});
function validatePNG(png,w,h){
    assert.deepEqual([...png.subarray(0,8)],[137,80,78,71,13,10,26,10]);
    assert.equal(png.readUInt32BE(16),w);assert.equal(png.readUInt32BE(20),h);
    const len=png.readUInt32BE(33);assert.equal(png.toString('ascii',37,41),'IDAT');
    assert.equal(inflateSync(png.subarray(41,41+len)).length,(w*3+1)*h);
}
test('carte de montée de niveau et deux bannières PNG réelles',()=>{
    validatePNG(xpCard(progress(threshold(123)),122,'Rafaël'),1040,400);
    validatePNG(boardBanner('mensuel'),1040,250);validatePNG(boardBanner('permanent'),1040,250);
});
test('transaction : rollback et libération en cas d’erreur',async()=>{
    const operations=[];
    const c={beginTransaction:async()=>operations.push('begin'),commit:async()=>operations.push('commit'),rollback:async()=>operations.push('rollback'),release:()=>operations.push('release')};
    await assert.rejects(transaction({getConnection:async()=>c},async()=>{throw Error('test');}),/test/);
    assert.deepEqual(operations,['begin','rollback','release']);
});
test('crédit texte unique par message et crédit vocal indépendant, simulation SQL',async()=>{
    let row={xp:0,last_award_ms:0,last_voice_ms:0},monthly=0,text=0,voice=0;
    const seen=new Set();
    const c={beginTransaction:async()=>{},commit:async()=>{},rollback:async()=>{},release:()=>{},
        query:async(sql,args)=>{
            if(sql.startsWith('INSERT IGNORE INTO xp_members'))return {};
            if(sql.startsWith('SELECT xp,last_award_ms'))return [row];
            if(sql.startsWith('INSERT IGNORE INTO xp_message_events')){
                if(seen.has(args[1]))return {affectedRows:0};seen.add(args[1]);return {affectedRows:1};
            }
            if(sql.startsWith('UPDATE xp_members')){
                row.xp=args[0];row[sql.includes('last_voice_ms')?'last_voice_ms':'last_award_ms']=args[1];return {};
            }
            if(sql.startsWith('INSERT INTO xp_monthly')){monthly+=args[3];text+=args[4];voice+=args[5];return {};}
            throw Error(sql);
        }};
    const db={getConnection:async()=>c};
    const m=(id,now)=>award(db,'g','u',{messageId:id,clock:()=>now});
    const v=now=>award(db,'g','u',{source:'voice',clock:()=>now});
    assert.equal((await m('m1',1000)).xp,10);
    assert.equal((await m('m2',1001)).xp,20);
    assert.equal(await m('m1',1002),null);
    assert.equal((await v(301000)).xp,45);
    assert.equal(await v(600999),null);
    assert.equal((await v(601000)).xp,70);
    assert.equal(monthly,70);assert.equal(text,20);assert.equal(voice,50);
});
test('transfert atomique, conservation du total et solde insuffisant simulés',async()=>{
    const values={a:100,b:40},locks=[],audits=[];
    const c={beginTransaction:async()=>{},commit:async()=>{},rollback:async()=>{},release:()=>{},
        query:async(sql,args)=>{
            if(sql.startsWith('INSERT IGNORE INTO xp_members'))return {};
            if(sql.startsWith('SELECT xp,last_award_ms')){locks.push(args[1]);return [{xp:values[args[1]],last_award_ms:0,last_voice_ms:0}];}
            if(sql.startsWith('UPDATE xp_members')){values[args[2]]=args[0];return {};}
            if(sql.startsWith('INSERT INTO xp_audit')){audits.push(args);return {};}
            throw Error(sql);
        }};
    const db={getConnection:async()=>c};
    assert.deepEqual(await adjustXP(db,'g','mod','transfert','a','b',30,'test'),{balances:{a:70,b:70},oldXP:40});
    assert.deepEqual(locks,['a','b']);assert.equal(audits.length,1);
    await assert.rejects(adjustXP(db,'g','mod','transfert','a','b',500,'test'),RangeError);
    assert.deepEqual(values,{a:70,b:70});await assert.rejects(adjustXP(db,'g','mod','transfert','a','a',1,'test'),RangeError);
});
test('prime mensuelle accordée une seule fois après clôture, simulation SQL',async()=>{
    let xp=100,claimed=false,auditCount=0;
    const c={beginTransaction:async()=>{},commit:async()=>{},rollback:async()=>{},release:()=>{},query:async(sql,args)=>{
        if(sql.startsWith('SELECT user_id,xp FROM xp_monthly'))return [{user_id:'winner',xp:200}];
        if(sql.startsWith('INSERT IGNORE INTO xp_members'))return {};
        if(sql.startsWith('SELECT xp,last_award_ms'))return [{xp,last_award_ms:0,last_voice_ms:0}];
        if(sql.startsWith('INSERT IGNORE INTO xp_monthly_rewards')){if(claimed)return {affectedRows:0};claimed=true;return {affectedRows:1};}
        if(sql.startsWith('UPDATE xp_members')){xp=args[0];return {};}
        if(sql.startsWith('INSERT INTO xp_audit')){auditCount++;return {};}
        throw Error(sql);
    }};
    const db={getConnection:async()=>c,query:async(sql,args)=>!claimed&&'2026-12'<args[1]?[{month_key:'2026-12'}]:[]};
    assert.deepEqual(await settleMonths(db,'g','bot',Date.parse('2026-12-31T20:01:00Z')),[]);
    assert.equal((await settleMonths(db,'g','bot',Date.parse('2026-12-31T20:03:00Z')))[0].bonus,500);
    assert.equal(xp,600);assert.equal(auditCount,1);
    assert.deepEqual(await settleMonths(db,'g','bot',Date.parse('2027-01-02T00:00:00Z')),[]);
});
test('export JSON : identifiants intacts et ventilation texte/vocal',async()=>{
    const {exportXP}=await import('../src/semaine2/export.js');
    const {mkdtemp,readFile,rm,stat}=await import('node:fs/promises');
    const {tmpdir}=await import('node:os');const {join}=await import('node:path');
    const dir=await mkdtemp(join(tmpdir(),'pdlf-test-')),id='1234567890123456789';
    const c={beginTransaction:async()=>{},commit:async()=>{},rollback:async()=>{},release:()=>{},query:async(sql)=>{
        if(sql.includes('FROM xp_members'))return [{user_id:id,xp:threshold(2)}];
        if(sql.includes('FROM xp_monthly_rewards'))return [{month_key:'2026-12',user_id:id,bonus:500,activity_xp:100}];
        if(sql.includes('FROM xp_monthly'))return [{user_id:id,xp:35,text_xp:10,voice_xp:25}];
        throw Error(sql);
    }};
    try{
        const file=await exportXP({getConnection:async()=>c},'guild',dir),data=JSON.parse(await readFile(file,'utf8'));
        assert.equal(data.permanent[0].userId,id);assert.equal(data.permanent[0].level,2);
        assert.equal(data.monthly[0].voiceXP,25);assert.equal(data.schemaVersion,2);
        assert.equal((await stat(file)).mode&0o777,0o600);
    }finally{await rm(dir,{recursive:true,force:true});}
});
const panel={id:'123',author:{id:'bot'},embeds:[{footer:{text:panelMarker('mensuel')}}]};
test('panneau existant : récupère le même message au redémarrage',async()=>{
    let requests=0;
    const channel={messages:{fetch:async opts=>{requests++;assert.equal(opts.message,'123');return panel;}}};
    assert.equal(await findPanelMessage(channel,{kind:'mensuel',message_id:'123'},'bot'),panel);
    assert.equal(requests,1);
});
test('panneau : récupération après interruption entre envoi et écriture SQL',async()=>{
    const channel={messages:{fetch:async()=>[panel]}};
    assert.equal(await findPanelMessage(channel,{kind:'mensuel',message_id:null},'bot'),panel);
});
test('panneau : erreur réseau ou permission ne déclenche pas de republication',async()=>{
    const channel={messages:{fetch:async()=>{throw Object.assign(Error('Missing Access'),{code:50001});}}};
    await assert.rejects(findPanelMessage(channel,{kind:'mensuel',message_id:'123'},'bot'),/Missing Access/);
});
test('panneau : disparition confirmée autorise la récupération/recréation',async()=>{
    const channel={messages:{fetch:async opts=>{if(opts.message)throw Object.assign(Error('Unknown Message'),{code:10008});return [];} }};
    assert.equal(await findPanelMessage(channel,{kind:'mensuel',message_id:'123'},'bot'),null);
});
