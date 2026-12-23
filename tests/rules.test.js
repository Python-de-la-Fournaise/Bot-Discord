// Tests unitaires des règles de modération, sans accès réseau.
import test from 'node:test';
import assert from 'node:assert/strict';
import { detect, suspicious, normalize } from '../src/rules.js';
// Vérifie la neutralisation de la casse et des espaces.
test('normalisation', () => assert.equal(normalize(' A  B '), 'a b'));
// Vérifie que deux contenus identiques après normalisation déclenchent le spam.
test('spam', () => assert.equal(detect([{ time: 1, text: 'abc' }], 'ABC', 2, 10, 5, 2).spam, true));
// Vérifie que deux messages distincts peuvent déclencher le flood.
test('flood', () => assert.equal(detect([{ time: 1, text: 'a' }], 'b', 2, 10, 2, 3).flood, true));
// Vérifie qu’un message hors de la fenêtre temporelle ne compte plus.
test('expiration', () => assert.equal(detect([{ time: 1, text: 'a' }], 'a', 20000, 10, 2, 2).spam, false));
// Vérifie un domaine officiel et une imitation suspecte.
test('liens', () => { assert.equal(suspicious('https://discord.com'), false); assert.equal(suspicious('https://discord-fake.example'), true); });
