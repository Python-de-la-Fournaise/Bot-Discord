import test from 'node:test';
import assert from 'node:assert/strict';
import {reunionDate,validateAnnouncement} from '../src/semaine2/embeds-rules.js';
test('Heure Réunion convertie en UTC',()=>assert.equal(reunionDate('2027-01-01 08:00'),Date.parse('2027-01-01T04:00:00Z')));
test('Dates impossibles refusées',()=>assert.throws(()=>reunionDate('2027-02-30 08:00')));
test('Couleur et URL contrôlées',()=>{const d={title:'Annonce',description:'Bonjour',color:'#50B1DF'};assert.equal(validateAnnouncement(d),d);assert.throws(()=>validateAnnouncement({...d,color:'bleu'}));assert.throws(()=>validateAnnouncement({...d,image:'file:///etc/passwd'}));});
let discord;try{discord=await import('discord.js');}catch(e){if(e.code!=='ERR_MODULE_NOT_FOUND')throw e;}
test('Builders des annonces et du répertoire',{skip:!discord},async()=>{const {announcementCommands}=await import('../src/semaine2/annonces.js');assert.equal(announcementCommands.map(c=>c.toJSON()).length,3);});
