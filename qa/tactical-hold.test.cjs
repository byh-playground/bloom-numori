/* Real simulation: one prepared material, paid combinations and delayed deployment. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const context = vm.createContext({});
for (const name of [
    'vendor/gamekit-core.js',
    'math.js',
    'formula-modes.js',
    'perks.js',
    'ai-solver.js',
    'battle.js',
    'economy.js',
])
    vm.runInContext(readFileSync(join(__dirname, '..', name), 'utf8'), context, { filename: name });
const { Battle, Economy, MathCore } = context;
const expectedCount = {
    blast: 4,
    flame: 4,
    electric: 4,
    gunner: 6,
    roller: 2,
    leaper: 4,
    sweeper: 2,
    bowler: 2,
};
const expression = () => MathCore.op('mul', MathCore.num('8'), MathCore.num('4'));
function create(seed = 19) {
    const battle = Battle.create(seed),
        economy = new Economy({ battle, seed, computerOpponent: false }),
        side = economy.sides[0];
    side.inventory = { 8: 8, 4: 8, mul: 8, '=': 5 };
    side.targets.summon = 32;
    const hold = (type = 'archer') => {
        side.targets.summon = 32;
        return economy.hold(0, 'summon', expression(), {}, type);
    };
    const produce = (type = 'archer', route = 'bridge') => {
        side.targets.summon = 32;
        return economy.produce(0, 'summon', expression(), {}, route, type);
    };
    const step = (n) => {
        for (let i = 0; i < n; i++) {
            economy.tick(0.1);
            battle.step(0.1);
        }
    };
    return { battle, economy, side, hold, produce, step };
}
test('zero equals can hold; duplicate hold rejected; single release pays once', () => {
    const m = create();
    m.side.inventory['='] = 0;
    const h = m.hold();
    assert.equal(h.prepared, 24);
    assert.equal(m.side.inventory['8'], 7);
    assert.equal(m.side.inventory['4'], 7);
    assert.equal(m.side.inventory.mul, 7);
    assert.equal(m.side.stats.spent['='] ?? 0, 0);
    assert.equal(m.battle.count(0), 0);
    assert.equal(m.battle.reservedPopulation(0), 24);
    assert.equal(m.hold().ok, false);
    assert.equal(m.side.inventory['='], 0);
    assert.equal(m.economy.release(0, 0, 'supply').ok, false);
    assert.equal(m.side.held.length, 1);
    m.side.inventory['='] = 1;
    m.economy.time = 120;
    assert.equal(m.economy.heldCount(0, 0), 24);
    const out = m.economy.release(0, 0, 'supply');
    assert.equal(out.actual, 24);
    assert.equal(m.side.inventory['='], 0);
    assert.equal(m.side.stats.spent['='], 1);
    assert.equal(m.economy.release(0, 0, 'supply').ok, false);
    assert.equal(m.battle.count(0), 24);
});
test('all fifteen material pairs, all eight results; no ordinary leftovers; eight ticks to release', () => {
    const seen = new Set(),
        types = Object.keys(Battle.types);
    for (let seed = 1; seed <= 16; seed++)
        for (let i = 0; i < types.length; i++)
            for (let j = i; j < types.length; j++) {
                const m = create(seed);
                assert.equal(m.hold(types[i]).ok, true);
                assert.equal(m.side.inventory['='], 5);
                m.side.targets.summon = 32;
                const preview = m.economy.preview(
                    0,
                    'summon',
                    expression(),
                    {},
                    'upper',
                    false,
                    types[j],
                );
                assert.equal(preview.actual, 6);
                assert.equal(preview.raw, 6);
                assert.equal(Math.min(...preview.pool.map((entry) => entry.count)), 2);
                const out = m.produce(types[j], 'upper');
                assert.equal(out.ok, true);
                assert.equal(out.combination, true);
                assert.equal(out.actual, expectedCount[out.unitType]);
                assert.equal(m.side.inventory['='], 4);
                assert.equal(m.side.stats.spent['='], 1);
                assert.equal(m.side.held.length, 0);
                assert.equal(m.battle.reservedPopulation(0), out.actual);
                m.step(7);
                assert.equal(m.battle.count(0), 0);
                m.step(1);
                assert.equal(m.battle.count(0), out.actual);
                assert.equal(m.battle.reservedPopulation(0), 0);
                assert.ok(
                    m.battle.units
                        .filter((u) => u.side === 0)
                        .every((u) => u.type === out.unitType && u.route === 'upper'),
                );
                seen.add(out.unitType);
            }
    assert.equal(seen.size, 8);
});
test('failed second equation keeps prepared material; fixed squad ignores exact-answer multiplier', () => {
    const m = create();
    m.hold('shield');
    m.side.inventory['='] = 0;
    const failed = m.produce('spear');
    assert.equal(failed.ok, false);
    assert.equal(m.side.held.length, 1);
    m.side.inventory['='] = 3;
    const out = m.produce('spear');
    assert.equal(out.actual, Battle.specialTypes[out.unitType].count);
    assert.equal(out.copyActual, 0);
});
test('population check reserves the largest possible result and rejected combinations pay nothing', () => {
    for (const space of [5, 6]) {
        const m = create();
        m.battle.spawn(0, 'archer', Battle.settings.armyLimit - space);
        assert.equal(m.hold().prepared, space);
        const stock = JSON.stringify(m.side.inventory);
        const result = m.produce('charger');
        assert.equal(result.ok, space === 6);
        if (!result.ok) {
            assert.equal(JSON.stringify(m.side.inventory), stock);
            assert.equal(m.side.held.length, 1);
            assert.equal(m.side.pendingCombinations.length, 0);
        } else {
            assert.equal(m.side.held.length, 0);
            assert.equal(result.actual, expectedCount[result.unitType]);
            assert.equal(m.battle.reservedPopulation(0), result.actual);
            assert.ok(
                m.battle.count(0) + m.battle.reservedPopulation(0) <= Battle.settings.armyLimit,
            );
        }
    }
});
test('ordinary production retains accuracy and elite', () => {
    const m = create();
    for (let i = 0; i < 3; i++) assert.equal(m.produce().ok, true);
    assert.equal(m.side.eliteReady, true);
    assert.equal(m.produce().elite, true);
});
test('a near answer resets accuracy', () => {
    const m = create();
    m.produce();
    m.side.targets.summon = 31;
    const out = m.economy.produce(0, 'summon', expression());
    assert.equal(out.actual, 16);
    assert.equal(m.side.accuracy, 0);
});
