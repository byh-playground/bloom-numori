/* Deterministic checks for the five solo collectible perks and persistent rewards. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const root = join(__dirname, '..');
class SeededPRNG {
    constructor(seed) {
        this.seed = seed >>> 0 || 1;
    }
    nextUint32() {
        this.seed = (Math.imul(1664525, this.seed) + 1013904223) >>> 0;
        return this.seed;
    }
}
const Battle = {
    settings: { armyLimit: 1000 },
    types: Object.fromEntries(
        ['archer', 'shield', 'charger', 'spear', 'thrower'].map((type) => [type, { name: type }]),
    ),
    routes: { upper: [], bridge: [], supply: [] },
};
Battle.allTypes = Battle.types;
Battle.specialKeys = [];
const context = vm.createContext({ Battle, NumoriGameKit: { SeededPRNG } });
for (const name of ['math.js', 'formula-modes.js', 'perks.js', 'economy.js'])
    vm.runInContext(readFileSync(join(root, name), 'utf8'), context, { filename: name });
const { MathCore: M, NumoriPerks: Perks, Economy } = context;
const num = (n) => M.num(String(n));
const op = (kind, a, b) => M.op(kind, a, b);
const mul = () => op('mul', num(8), num(4));
const long = () => op('add', mul(), op('sub', num(2), num(2)));
const inventory = () => {
    const stock = { add: 12, sub: 12, mul: 12, div: 12, '=': 12 };
    for (let n = 1; n <= 9; n++) stock[n] = 12;
    return stock;
};
function make(equipped = [], computerOpponent = true) {
    const battle = {
        bases: [
            { x: 360, y: 900 },
            { x: 2640, y: 900 },
        ],
        layout: { routes: Battle.routes },
        winner: -1,
        totals: [0, 0],
        waves: [],
        count(side) {
            return this.totals[side];
        },
        spawn(side, type, count, bonus, options) {
            assert.ok(Number.isInteger(count) && count > 0);
            const actual = Math.min(count, 1000 - this.totals[side]);
            this.waves.push({ side, type, actual, bonus, options });
            this.totals[side] += actual;
            return actual;
        },
    };
    const economy = new Economy({ battle, seed: 31, computerOpponent, perks: equipped });
    economy.sides[0].inventory = inventory();
    const summon = (ast = mul(), goal = 32, route = 'bridge') => {
        economy.sides[0].targets.summon = goal;
        return economy.produce(0, 'summon', ast, {}, route);
    };
    return { battle, economy, side: economy.sides[0], summon };
}

test('exact-answer baseline and side-isolated no-perk multiplayer', () => {
    const baseline = make();
    assert.equal(baseline.summon().actual, 24);
    const network = make(['division', 'clone'], false);
    assert.equal(network.economy.activePerks.length, 0);
    assert.equal(network.summon(long()).actual, 24);
    assert.equal(network.battle.waves.length, 1);
});
test('two operations +20%, real division +100%, division by one never triggers', () => {
    const artisan = make(['artisan']);
    const art = op('add', mul(), num(2));
    assert.equal(artisan.summon(art, 34).actual, 29);
    const division = make(['division']);
    assert.equal(division.summon(op('div', num(8), num(2)), 4).actual, 48);
    assert.equal(division.summon(op('div', num(8), num(1)), 8).actual, 24);
    assert.equal(division.summon(op('div', num(4), num(4)), 1).actual, 24);
});
test('all-even input produces a 25% bonus without blocking odd input', () => {
    const match = make(['even']);
    assert.equal(match.summon(mul()).actual, 30);
    assert.equal(match.summon(op('add', num(3), num(5)), 8).actual, 24);
});
test('four-number copy sends baseline-sized waves to other lanes', () => {
    const top = make(['clone']);
    const out = top.summon(long(), 32, 'upper');
    assert.equal(out.actual, 48);
    assert.equal(top.side.stats.byRoute.upper, 24);
    assert.equal(top.side.stats.byRoute.supply, 24);
    assert.equal(top.battle.waves.length, 2);
    const center = make(['clone']);
    assert.equal(center.summon(long(), 32).actual, 48);
    assert.deepEqual([...center.battle.waves.map((wave) => wave.actual)], [24, 12, 12]);
});
test('copy never duplicates another perk bonus and never exceeds army cap', () => {
    const combo = make(['even', 'clone']);
    const result = combo.summon(long(), 32, 'upper');
    assert.equal(result.actual, 54);
    assert.equal(combo.battle.waves[0].actual, 30);
    assert.equal(combo.battle.waves[1].actual, 24);
    const cap = make(['clone']);
    cap.battle.totals[0] = 975;
    const capped = cap.summon(long());
    assert.equal(capped.actual, 25);
    assert.equal(capped.waste, 23);
    assert.equal(cap.battle.count(0), 1000);
});
test('three distinct routes reward only the third and reset the sequence', () => {
    const match = make(['flank']);
    assert.equal(match.summon(mul(), 32, 'upper').actual, 24);
    assert.equal(match.summon(mul(), 32, 'bridge').actual, 24);
    assert.equal(match.summon(mul(), 32, 'supply').actual, 36);
    assert.equal(match.summon(mul(), 32, 'supply').actual, 24);
});
test('prepared cloned wave reserves population and single release preserves copies', () => {
    const m = make(['clone']);
    m.side.targets.summon = 32;
    const held = m.economy.hold(0, 'summon', long());
    assert.equal(held.prepared, 48);
    assert.equal(m.economy.heldCount(0, 0), 48);
    assert.equal(m.economy.release(0, 0, 'bridge').actual, 48);
    assert.deepEqual(
        m.battle.waves.map((wave) => wave.actual),
        [24, 12, 12],
    );
    m.side.targets.summon = 32;
    assert.equal(m.economy.hold(0, 'summon', long()).ok, true);
    m.side.targets.summon = 32;
    assert.equal(m.economy.hold(0, 'summon', long()).ok, false);
    const single = m.economy.release(0, 0, 'upper');
    assert.equal(single.ok, true);
    assert.equal(single.actual, 48);
    assert.equal(m.side.held.length, 0);
});
test('first solo victory guarantees a new perk; bad luck gets a pity reward', () => {
    const saved = Perks.normalize();
    const first = Perks.recordWin(saved, 0.99, 0.1);
    assert.equal(first.profile.wins, 1);
    assert.equal(first.rewarded, 'artisan');
    assert.equal(first.profile.equipped.length, 1);
    const second = Perks.recordWin(first.profile, 0.99, 0.9);
    const third = Perks.recordWin(second.profile, 0.99, 0.9);
    assert.equal(second.rewarded, null);
    assert.equal(third.rewarded, null);
    const fourth = Perks.recordWin(third.profile, 0.99, 0.3);
    assert.ok(fourth.rewarded, '3 consecutive no-prize wins are not allowed');
    const fake = {
        bag: new Map(),
        getItem(key) {
            return this.bag.get(key) ?? null;
        },
        setItem(key, value) {
            this.bag.set(key, value);
        },
    };
    assert.equal(Perks.save(fake, fourth.profile), true);
    assert.deepEqual([...Perks.load(fake).unlocked], [...fourth.profile.unlocked]);
    assert.equal(
        Perks.equip(fourth.profile, 'not-real').equipped.length,
        fourth.profile.equipped.length,
    );
    fake.setItem(Perks.storageKey, '{bad-json');
    assert.equal(Perks.load(fake).unlocked.length, 0);
});
test('only two collected perks can be equipped at once', () => {
    const profile = Perks.normalize({
        unlocked: ['artisan', 'division', 'even'],
        equipped: ['artisan', 'division'],
    });
    const full = Perks.equip(profile, 'even');
    assert.deepEqual([...full.equipped], ['artisan', 'division']);
    const reduced = Perks.equip(profile, 'artisan');
    assert.deepEqual([...reduced.equipped], ['division']);
    const changed = Perks.equip(reduced, 'even');
    assert.deepEqual([...changed.equipped], ['division', 'even']);
});
