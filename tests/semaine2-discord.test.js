/** Vérifie aussi les builders Discord.js lorsque les dépendances du bot sont installées.
 * Ces tests n'ouvrent aucune connexion Discord ; seule l'API JavaScript locale est utilisée.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
let discord;
try{discord=await import('discord.js');}
catch(e){if(e.code!=='ERR_MODULE_NOT_FOUND')throw e;}
const skip=discord?false:'discord.js absent de cet environnement de préparation ; à exécuter sur Debian';

test('Discord.js : sérialisation des huit nouvelles commandes', {skip},async()=>{
    const {commands}=await import('../src/semaine2/index.js');
    const definitions=commands.map(c=>c.toJSON());
    assert.equal(definitions.length,8);
    assert.equal(new Set(definitions.map(c=>c.name)).size,8);
    assert.ok(definitions.some(c=>c.name==='xp-salons'));
});

test('Discord.js : embeds de classement compatibles avec les limites Discord', {skip},async()=>{
    const {leaderboardEmbed}=await import('../src/semaine2/boards.js');
    const rows=Array.from({length:10},(_,i)=>({user_id:String(123456789012345678n+BigInt(i)),xp:9_000_000_000_000-i}));
    for(const kind of ['mensuel','permanent']){
        const e=leaderboardEmbed(kind,rows,'2027-01',true).toJSON();
        assert.ok(e.title.length<=256);
        assert.ok(e.fields.every(f=>f.value.length<=1024));
        for(const row of rows)assert.ok(e.fields.some(f=>f.value.includes(row.user_id)));
    }
});

test('Discord.js : panneau simulé créé une fois, édité après redémarrage', {skip},async()=>{
    const {createPanels}=await import('../src/semaine2/boards.js');
    let row={guild_id:'g',kind:'mensuel',channel_id:'c',message_id:null},message=null,sends=0,edits=0;
    const db={query:async(sql,args)=>{
        if(sql.startsWith('SELECT * FROM xp_panels'))return [row];
        if(sql.startsWith('SELECT COUNT(*)'))return [{n:1}];
        if(sql.startsWith('SELECT user_id,xp'))return [{user_id:'123456789012345678',xp:100}];
        if(sql.startsWith('UPDATE xp_panels SET message_id')){row.message_id=args[0];return {};}
        throw Error(sql);
    }};
    const attachments=[{id:'attachment-id',name:'pdlf-mensuel.png'}];
    const channel={id:'c',isTextBased:()=>true,permissionsFor:()=>({has:()=>true}),
        messages:{fetch:async opts=>opts.message?message:(message?[message]:[])},
        send:async opts=>{sends++;message={id:'m',author:{id:'bot'},embeds:opts.embeds.map(e=>e.toJSON()),attachments,
            edit:async data=>{edits++;message.embeds=data.embeds.map(e=>e.toJSON());return message;}};
            return message;}};
    const guild={id:'g',members:{me:{}},channels:{fetch:async()=>channel}};
    const client={user:{id:'bot'}};
    const p=createPanels({db,client,guildId:'g'});
    await p.refresh(guild);assert.equal(sends,1);assert.equal(row.message_id,'m');
    const resumed=createPanels({db,client,guildId:'g'});
    await resumed.refresh(guild);assert.equal(sends,1);assert.equal(edits,1);
});
