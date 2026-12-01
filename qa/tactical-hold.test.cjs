/* Deterministic local test for the two-slot order and exact-answer economy.
   Run with: node --test qa/tactical-hold.test.cjs */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const root = join(__dirname, '..');
class SeededPRNG {
    constructor(seed) {
        this.value = seed >>> 0 || 1;
    }
    nextUint32() {
        this.value = (Math.imul(1664525, this.value) + 1013904223) >>> 0;
        return this.value;
    }
}
const Battle = {
    settings: { armyLimit: 1000 },
    types: Object.fromEntries(
        ['archer', 'shield', 'charger', 'spear', 'thrower'].map((kind) => [kind, { name: kind }]),
    ),
    routes: { bridge: [], supply: [] },
};
const sandbox = vm.createContext({ Battle, NumoriGameKit: { SeededPRNG } });
for (const file of ['math.js', 'economy.js']) {
    vm.runInContext(readFileSync(join(root, file), 'utf8'), sandbox, { filename: file });
}
const { Economy, MathCore } = sandbox;
const expression = () => MathCore.op('mul', MathCore.num('8'), MathCore.num('4'));
function create() {
    const battle = {
        bases: [
            { x: 360, y: 900 },
            { x: 2640, y: 900 },
        ],
        layout: { routes: Battle.routes },
        winner: -1,
        totals: [0, 0],
        count(side) {
            return this.totals[side];
        },
        spawn(side, type, amount, matched, options) {
            this.lastSpawn = { side, type, amount, matched, options };
            this.totals[side] += amount;
            return amount;
        },
    };
    const economy = new Economy({ battle, seed: 19, computerOpponent: false });
    return { battle, economy, side: economy.sides[0] };
}
test('holds prepay blocks and equals, reserving at most two slots', () => {
    const { battle, economy, side } = create();
    side.targets.summon = 32;
    const first = economy.hold(0, 'summon', expression());
    assert.equal(first.ok, true);
    assert.equal(first.actual, 0);
    assert.equal(first.prepared, 24);
    assert.equal(battle.count(0), 0);
    assert.equal(side.inventory['='], 3);
    side.targets.summon = 32;
    const second = economy.hold(0, 'summon', expression());
    assert.equal(second.ok, true);
    assert.equal(side.held.length, 2);
    assert.equal(economy.hold(0, 'summon', expression()).ok, false);
    const before = side.inventory['='];
    const firstWave = economy.release(0, 0, 'bridge');
    assert.equal(firstWave.ok, true);
    assert.equal(side.inventory['='], before);
    economy.time += 1;
    const secondWave = economy.release(0, 0, 'supply');
    assert.equal(secondWave.overclock, true);
    assert.equal(secondWave.actual, 24);
    assert.equal(secondWave.route, 'supply');
    assert.equal(side.held.length, 0);
    assert.equal(battle.count(0), 48);
});
test('held troops never decay, even after a long tactical pause', () => {
    const { economy, side } = create();
    side.targets.summon = 32;
    economy.hold(0, 'summon', expression());
    economy.time = 120;
    assert.equal(economy.heldCount(0, 0), 24);
    const result = economy.release(0, 0, 'bridge');
    assert.equal(result.ok, true);
    assert.equal(result.actual, 24);
    assert.equal(result.waste, 0);
    assert.equal(result.value, 32);
});
test('two prepared waves deploy with one atomic command and automatic same-kind overclock', () => {
    const { economy, battle, side } = create();
    assert.equal(economy.releaseAll(0, 'bridge').ok, false);
    side.targets.summon = 32;
    assert.equal(economy.hold(0, 'summon', expression()).ok, true);
    side.targets.summon = 32;
    assert.equal(economy.hold(0, 'summon', expression()).ok, true);
    const before = side.inventory['='];
    const result = economy.releaseAll(0, 'supply');
    assert.equal(result.ok, true);
    assert.equal(result.waves.length, 2);
    assert.equal(result.actual, 48);
    assert.equal(result.route, 'supply');
    assert.equal(result.waves[0].overclock, false);
    assert.equal(result.waves[1].overclock, true);
    assert.equal(side.held.length, 0);
    assert.equal(side.inventory['='], before);
    assert.equal(battle.count(0), 48);
    assert.equal(economy.releaseAll(0, 'supply').ok, false);
});
test('three consecutive exact answers earn one elite wave', () => {
    const { economy, battle, side } = create();
    side.inventory = { 8: 8, 4: 8, mul: 8, '=': 8 };
    for (let i = 0; i < 3; i++) {
        side.targets.summon = 32;
        assert.equal(economy.produce(0, 'summon', expression()).ok, true);
    }
    assert.equal(side.eliteReady, true);
    assert.equal(side.accuracy, 0);
    assert.equal(side.stats.comboPeak, 3);
    side.targets.summon = 32;
    const result = economy.produce(0, 'summon', expression());
    assert.equal(result.elite, true);
    assert.equal(side.eliteReady, false);
    assert.equal(battle.lastSpawn.options.hpMultiplier, 1.12);
    assert.equal(battle.lastSpawn.options.attackMultiplier, 1.08);
});
test('a non-exact result resets the accuracy chain', () => {
    const { economy, side } = create();
    side.inventory = { 8: 8, 4: 8, mul: 8, '=': 8 };
    side.targets.summon = 32;
    economy.produce(0, 'summon', expression());
    assert.equal(side.accuracy, 1);
    side.targets.summon = 31;
    const near = economy.produce(0, 'summon', expression());
    assert.equal(near.ok, true);
    assert.equal(near.actual, 16);
    assert.equal(side.accuracy, 0);
});
