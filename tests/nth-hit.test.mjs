import assert from 'node:assert/strict';
import test from 'node:test';
import '../vendor/gamekit-core.js';
import '../battle.js';

const step = 1 / Battle.settings.tickRate;

function testField(type, opponentCount = 3) {
    const field = Battle.create(23);
    field.spawn(0, type, 1);
    const [attacker] = field.units;
    Object.assign(attacker, { x: 1470, y: 900 });
    const opponents = [];
    if (opponentCount) {
        field.spawn(1, 'shield', opponentCount, false, { hpMultiplier: 20 });
        opponents.push(...field.units.slice(1));
        opponents.forEach((unit, i) => Object.assign(unit, { x: 1520, y: 900 + i * 22 }));
    }
    // Hold the dummies in place so travel and retaliation do not alter cadence.
    const advanceUnit = field.advanceUnit.bind(field);
    field.advanceUnit = (unit, dt) => {
        if (unit === attacker) advanceUnit(unit, dt);
    };
    field.impactPhysics.hit = () => {};
    field.fireDefenses = () => {};
    const hits = [];
    const recordDamage = field.recordDamage.bind(field);
    field.recordDamage = (target, source, amount, style, ...detail) => {
        if ((source === attacker || source?.sourceId === attacker.id) && amount > 0)
            hits.push({ target, tick: field.tick, amount, style });
        recordDamage(target, source, amount, style, ...detail);
    };
    return { field, attacker, opponents, hits };
}

function until(field, condition) {
    for (let tick = 0; tick < 40 && !condition(); tick++) field.step(step);
    assert.ok(condition());
}

test('sweeper lands two attacks 300 ms apart and prepares the sweep on the third beat', () => {
    const { field, attacker, hits } = testField('sweeper');
    until(field, () => attacker.special.phase === 'sweep');
    const ticks = [...new Set(hits.filter((hit) => hit.style === 'melee').map((hit) => hit.tick))];
    assert.equal(ticks.length, 2);
    assert.deepEqual(
        [...ticks.slice(1), attacker.special.startTick].map((tick, i) => tick - ticks[i]),
        [3, 3],
    );
});

test('a bowler rolls its first attack at a close enemy and keeps rolling every 1.5 seconds', () => {
    const {
        field,
        attacker,
        opponents: [target],
        hits,
    } = testField('bowler', 1);
    const arrivalDistance = attacker.radius + (target.radius ?? 6.5) + 1;
    const rolls = [];
    for (let tick = 0; tick < 40 && rolls.length < 3; tick++) {
        Object.assign(target, {
            x: attacker.x + arrivalDistance,
            y: attacker.y,
            vx: 0,
            vy: 0,
            z: 0,
            vz: 0,
        });
        field.step(step);
        if (field.specialBalls.some((ball) => ball.bornTick === field.tick)) rolls.push(field.tick);
    }
    assert.equal(rolls.length, 3);
    assert.ok(rolls[0] <= 7);
    assert.deepEqual(
        rolls.slice(1).map((tick, i) => tick - rolls[i]),
        [15, 15],
    );
    assert.equal(hits[0]?.target, target);
    assert.equal(hits[0]?.tick, rolls[0]);
    assert.ok(hits.every((hit) => hit.style === 'giantBlast'));
});

test('sweep hits each opponent once with one effect through the entire active window', () => {
    const { field, attacker, opponents, hits } = testField('sweeper');
    const sweepEffects = () => field.effects.filter((effect) => effect.kind === 'specialSweep');
    until(field, () => sweepEffects().length > 0);
    const [effect] = sweepEffects();
    assert.equal(effect.life, attacker.spec.ability.activeMs / 1000);
    for (let tick = 0; tick < effect.life / step; tick++) {
        const effects = sweepEffects();
        assert.equal(effects.length, 1);
        assert.strictEqual(effects[0], effect);
        field.step(step);
    }
    assert.equal(sweepEffects().length, 0);
    assert.deepEqual(
        hits
            .filter((hit) => hit.style === 'giantBlast')
            .map((hit) => hit.target.id)
            .sort((a, b) => a - b),
        opponents.map((unit) => unit.id),
    );
});

for (const kind of ['tower', 'base']) {
    test('sweep deals one normal strike of damage to the targeted ' + kind, () => {
        const { field, attacker, hits } = testField('sweeper', 0);
        const tower = field.towers[1].bridge;
        const target = kind === 'tower' ? tower : field.bases[1];
        const bystander = field.towers[1].upper;
        if (target.isBase) tower.hp = 0;
        Object.assign(attacker, { x: target.x - 75, y: target.y });
        Object.assign(bystander, { x: target.x, y: target.y + 65 });
        until(field, () => attacker.special.phase === 'sweep');
        until(field, () => attacker.special.phase === 'idle');
        const sweep = hits.filter((hit) => hit.style === 'giantBlast');
        assert.equal(sweep.length, 1);
        assert.strictEqual(sweep[0].target, target);
        assert.equal(sweep[0].amount, hits[0].amount);
        assert.equal(bystander.hp, bystander.maxHp);
    });
}

test('knockback on the first active tick preserves the charged sweep', () => {
    const { field, attacker, hits } = testField('sweeper');
    until(field, () => attacker.special.phase === 'sweep');
    const wind = field.tickTime.ceilTicks(attacker.spec.ability.windupMs);
    for (let tick = 1; tick < wind; tick++) field.step(step);
    attacker.vx = 120;
    field.step(step);
    assert.equal(attacker.special.phase, 'idle');
    assert.equal(attacker.special.gauge, attacker.spec.ability.every - 1);
    assert.ok(!hits.some((hit) => hit.style === 'giantBlast'));
    until(field, () => hits.some((hit) => hit.style === 'giantBlast'));
});

test('knockback after sweep starts ends its effect without a second charge', () => {
    const { field, attacker } = testField('sweeper');
    const sweeping = () => field.effects.some((effect) => effect.kind === 'specialSweep');
    until(field, sweeping);
    attacker.vx = 120;
    field.step(step);
    assert.equal(attacker.special.phase, 'idle');
    assert.equal(attacker.special.gauge, 0);
    assert.equal(sweeping(), false);
});
