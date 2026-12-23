import test from 'node:test';import assert from 'node:assert/strict';import {detect,suspicious,normalize} from '../src/rules.js';
test('normalisation',()=>assert.equal(normalize(' A  B '),'a b'));
test('spam',()=>assert.equal(detect([{time:1,text:'abc'}],'ABC',2,10,5,2).spam,true));
test('flood',()=>assert.equal(detect([{time:1,text:'a'}],'b',2,10,2,3).flood,true));
test('expiration',()=>assert.equal(detect([{time:1,text:'a'}],'a',20000,10,2,2).spam,false));
test('liens',()=>{assert.equal(suspicious('https://discord.com'),false);assert.equal(suspicious('https://discord-fake.example'),true);});
