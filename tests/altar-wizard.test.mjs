import assert from 'node:assert/strict';
import test from 'node:test';
import '../vendor/gamekit-core.js';
import '../battle.js';

const dt = 1 / Battle.settings.tickRate;
const stationary = {
    ...Battle.types.shield,
    hp: 5000,
    damage: 0,
    speed: 0,
    radius: 10,
    impactMass: 10000,
};

function recruit(seed = 193) {
    const battle = Battle.create(seed);
    const altar = battle.tacticalStation;
    // Isolate the altar and spell targets from the distant defensive structures.
    battle.fireDefenses = () => {};
    battle.deployUnit(0, 'shield', stationary, altar.x, altar.y, { route: 'upper', waypoint: 3 });
    for (let tick = 1; tick < 120; tick++) {
        battle.step(dt);
        assert.equal(altar.wizard, null);
    }
    battle.step(dt);
    return { battle, altar, unit: altar.wizard, bornTick: battle.tick };
}

function opponent(battle, x, y) {
    return battle.deployUnit(1, 'shield', stationary, x, y, { route: 'upper', waypoint: 2 });
}

function elapsed({ battle, bornTick }) {
    return battle.tickTime.tickToMs(battle.tick - bornTick);
}

function observe(scene, beforeTick = () => {}) {
    const { battle, altar } = scene;
    const casts = [];
    for (let tick = 1; tick <= 150; tick++) {
        beforeTick(tick);
        const serial = altar.serial;
        battle.step(dt);
        if (serial !== altar.serial) casts.push({ at: elapsed(scene), kind: altar.last.kind });
    }
    return casts;
}

test('upper ownership recruits at 12 seconds with a full gauge', () => {
    const { battle, altar, unit } = recruit();
    assert.equal(unit.type, 'wizard');
    assert.equal(unit.route, 'upper');
    assert.equal(unit.hp, 120);
    assert.ok(battle.tickTime.charged(unit.timing.attackCharge, Battle.wizard.periodMs));
    assert.equal(altar.lastRecruit.id, unit.id);
    assert.equal(altar.nextSpawn, battle.time + 28);
    assert.equal(altar.last, null);
    assert.equal(battle.count(0), 2);
});

test('a healthy wizard with a nearby enemy casts on its first tick and every five seconds', () => {
    const scene = recruit();
    const { battle, altar, unit } = scene;
    opponent(battle, unit.x + 125, unit.y);
    const spells = observe(scene, (tick) => {
        if (tick === 26) assert.equal(unit.hp, 100);
        if (tick === 51) assert.equal(unit.hp, 80);
    });
    assert.deepEqual(
        spells.map((spell) => spell.at),
        [100, 5100, 10100],
    );
    assert.ok(spells.every(({ kind }) => Battle.tactics[kind]));
    assert.equal(altar.last.casterId, unit.id);
    assert.equal(unit.hp, 0);
    assert.equal(altar.wizard, null);
    assert.ok(battle.fallen.includes(unit));
    assert.equal(battle.stats.deaths[0], 0);
});

test('a wizard that first casts at 5 seconds sustains its last spell through natural expiration', () => {
    const scene = recruit();
    const { battle, altar, unit } = scene;
    const casts = observe(scene, (tick) => {
        if (tick === 50) opponent(battle, unit.x + 125, unit.y);
    });
    assert.deepEqual(
        casts.map((spell) => spell.at),
        [5000, 10000, 15000],
    );
    assert.ok(altar.active);
    assert.equal(unit.hp, 0);
});

test('one point of enemy damage costs a spell scheduled for natural expiration', () => {
    const scene = recruit();
    const { battle, unit } = scene;
    let enemy;
    const casts = observe(scene, (tick) => {
        if (tick === 50) enemy = opponent(battle, unit.x + 125, unit.y);
        if (tick === 60) battle.damage(unit, enemy, 1, 0);
    });
    assert.deepEqual(
        casts.map((spell) => spell.at),
        [5000, 10000],
    );
    assert.equal(Math.round((unit.deathAt - unit.born) * 1000), 14900);
});

test('a hit on the last tick settles before the third spell', () => {
    const scene = recruit();
    const { battle, unit, bornTick } = scene;
    let enemy;
    battle.fireDefenses = () => {
        if (battle.tick - bornTick === 150) battle.damage(unit, enemy, 1, 0);
    };
    const casts = observe(scene, (tick) => {
        if (tick === 50) enemy = opponent(battle, unit.x + 125, unit.y);
    });
    assert.deepEqual(
        casts.map((spell) => spell.at),
        [5000, 10000],
    );
    assert.equal(battle.stats.deaths[0], 1);
});

test('a full gauge waits for a target while life continues to drain', () => {
    const scene = recruit();
    const { battle, unit } = scene;
    const casts = observe(scene, (tick) => {
        if (tick === 70) {
            assert.ok(battle.tickTime.charged(unit.timing.attackCharge, Battle.wizard.periodMs));
            assert.ok(unit.hp < 80);
            opponent(battle, unit.x + 120, unit.y);
        }
    });
    assert.deepEqual(
        casts.map((spell) => spell.at),
        [7000, 12000],
    );
    assert.equal(Math.round((unit.deathAt - unit.born) * 1000), 15000);
});

test('draws from the original spell pool deterministically on each cast', () => {
    const kinds = new Set();
    function sample(seed) {
        const scene = recruit(seed);
        opponent(scene.battle, scene.unit.x + 125, scene.unit.y);
        return observe(scene);
    }
    assert.deepEqual(sample(123), sample(123));
    for (let seed = 1; seed <= 12; seed++) {
        for (const { kind } of sample(seed)) kinds.add(kind);
    }
    assert.deepEqual([...kinds].sort(), Object.keys(Battle.tactics).sort());
});
