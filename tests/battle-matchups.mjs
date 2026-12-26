import assert from 'node:assert/strict';
import '../vendor/gamekit-core.js';
import '../battle.js';

import '../math.js';
import '../formula-modes.js';
import '../ai-solver.js';
import '../economy.js';
const ticksPerSecond = Battle.settings.tickRate;

function clash(left, right, gap = 230, seed = 9) {
    const field = Battle.create(seed);
    [left, right].forEach((composition, side) => {
        for (const [type, count] of composition) field.spawn(side, type, count);
        const units = field.units.filter((unit) => unit.side === side);
        const columns = Math.min(8, Math.ceil(Math.sqrt(units.length) * 1.2));
        units.forEach((unit, index) => {
            const row = Math.floor(index / columns);
            const lateral = (index % columns) - (columns - 1) / 2;
            unit.x = 1500 + (2 * side - 1) * (gap / 2 + row * 19);
            unit.y = 900 + lateral * 19;
            unit.offset = lateral * 18;
        });
    });
    for (let tick = 0; tick < 56 * ticksPerSecond && field.count(0) && field.count(1); tick++) {
        field.step(1 / ticksPerSecond);
    }
    return field;
}

for (const gap of [160, 230, 300]) {
    const spears = [['spear', 16]];
    const chargers = [['charger', 24]];
    const left = clash(spears, chargers, gap);
    const right = clash(chargers, spears, gap);
    assert.ok(left.count(0) >= 8 && left.count(1) === 0 && left.stats.braces[0] > 0);
    assert.ok(right.count(1) >= 8 && right.count(0) === 0 && right.stats.braces[1] > 0);
    console.log({
        gap,
        spearsLeft: left.count(0),
        spearsRight: right.count(1),
        braces: [left.stats.braces[0], right.stats.braces[1]],
    });
}
const ranged = [['archer', 24]];
const guarded = clash(
    [
        ['shield', 8],
        ['archer', 16],
    ],
    ranged,
);
assert.equal(guarded.count(1), 0);
assert.ok(guarded.count(0) >= 16 && guarded.stats.blocks[0] > 0);
assert.equal(guarded.stats.blocks[1], 0);
// Equal production opportunities, mirrored formations. A single crit must not decide the contract.
const counters = {
    archer: 'spear',
    spear: 'charger',
    charger: 'thrower',
    thrower: 'shield',
    shield: 'archer',
};
const wave = (type) => [[type, Economy.config.baseBatch[type] * Economy.config.troopMultiplier]];
for (const [type, opponent] of Object.entries(counters)) {
    const wins = [0, 0];
    let trials = 0;
    let charges = 0;
    for (const gap of [160, 230, 300]) {
        for (let seed = 1; seed <= 5; seed++) {
            trials++;
            for (const side of [0, 1]) {
                const teams = [wave(type), wave(opponent)];
                if (side) teams.reverse();
                const field = clash(...teams, gap, seed);
                if (field.count(side) > 0 && field.count(1 - side) === 0) wins[side]++;
                if (type === 'charger') charges += field.stats.charges[side];
            }
        }
    }
    if (type === 'charger') assert.ok(charges > 0);
    for (const side of [0, 1])
        assert.ok(
            wins[side] > trials / 2,
            `${type} vs ${opponent}, side ${side}: ${wins[side]}/${trials}`,
        );
    console.log(type, opponent, wins);
}
