import assert from 'node:assert/strict';
import '../vendor/gamekit-core.js';
import '../battle.js';
import '../combat-fx.js';

const almost = (actual, expected) =>
    assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} ≠ ${expected}`);

// Arrow release is not a hit. A bodyguard receives the mitigated damage when the arrow arrives.
const b = Battle.create(42);
b.spawn(0, 'archer', 1);
b.spawn(1, 'shield', 1);
b.spawn(1, 'thrower', 1);
const [archer, shield, target] = b.units;
Object.assign(archer, { x: 100, y: 500 });
Object.assign(shield, { x: 162, y: 500, facing: -1 });
Object.assign(target, { x: 180, y: 500 });
b.grid.insert(shield, shield.x, shield.y, 1);
const shieldHp = shield.hp,
    protectedHp = target.hp;
b.strike(archer, target);
assert.equal(b.damageFx.size, 0);
b.advanceShots(1 / 60);
assert.equal(b.damageFx.size, 0);
b.advanceShots(1);
const blocked = [...b.damageFx.values()][0];
assert.equal(blocked.style, 'blocked');
assert.equal(blocked.targetId, shield.id);
almost(blocked.amount, shieldHp - shield.hp);
assert.equal(shield.spec.arrowGuard, 0.05);
assert.equal(blocked.amount, 1);
assert.equal(target.hp, protectedHp);
archer.spec = { ...archer.spec, damage: 100, criticalChance: 0 };
const remaining = shield.hp;
b.strike(archer, target);
b.advanceShots(1);
assert.equal(remaining - shield.hp, 5);
assert.equal(target.hp, protectedHp);

// Each victim gets one record capped by its remaining HP.
const area = Battle.create(7);
area.spawn(0, 'thrower', 1);
area.spawn(1, 'spear', 3);
const [thrower, ...victims] = area.units;
Object.assign(thrower, { x: 100, y: 500 });
victims.forEach((victim, i) => {
    Object.assign(victim, { x: 120 + i * 3, y: 500 });
    area.grid.insert(victim, victim.x, victim.y, 1);
});
victims[1].hp = 1;
const hp = victims.map((v) => v.hp);
const before = victims.reduce((hp, v) => hp + v.hp, 0);
area.strike(thrower, victims[0]);
assert.equal(area.damageFx.size, 0);
area.advanceShots(1);
const hits = [...area.damageFx.values()];
assert.equal(hits.length, 3);
for (const [i, v] of victims.entries()) {
    const hit = hits.find((h) => h.targetId === v.id);
    assert.equal(hit.style, 'blast');
    assert.equal(hit.kills, Number(i === 1));
    assert.equal(hit.amount, hp[i] - v.hp);
    assert.ok(Number.isInteger(hit.amount) && hit.amount > 0);
}
almost(
    hits.reduce((sum, h) => sum + h.amount, 0),
    before - victims.reduce((sum, v) => sum + v.hp, 0),
);
const hq = area.bases[1];
hq.hp = 2;
area.damage(hq, thrower, 500, 0, 'blast');
const siege = [...area.damageFx.values()].find((n) => n.base);
almost(siege.amount, 2);
assert.equal(siege.kills, 1);
assert.equal(NumoriCombatFx.numberText(siege.amount), '2');

// A real charge stopped by a planted spear produces measured counter damage.
const f = Battle.create(4);
f.spawn(0, 'charger', 1);
f.spawn(1, 'spear', 1);
const [ram, pike] = f.units;
Object.assign(ram, { x: 100, y: 100, travel: 70 });
Object.assign(pike, { x: 120, y: 100, facing: -1, braced: true });
const ramHp = ram.hp;
f.strike(ram, pike);
const counter = [...f.damageFx.values()].find((n) => n.style === 'brace');
assert.equal(counter.targetId, ram.id);
almost(counter.amount, ramHp - ram.hp);
assert.equal(f.stats.braces[1], 1);

// Presentation records neither accumulate indefinitely nor keep processing dead targets.
const stress = Battle.create(17);
stress.spawn(0, 'spear', 1);
stress.spawn(1, 'shield', 250);
for (const victim of stress.units.slice(1)) stress.damage(victim, stress.units[0], 1, 0, 'thrust');
assert.equal(stress.damageFx.size, 250);
for (let i = 0; i < Battle.settings.tickRate; i++) stress.step(1 / Battle.settings.tickRate);
assert.equal(stress.damageFx.size, 0);
console.log(
    'PASS causal projectile timing, blocked/overkill/area/HQ/brace damage numbers, per-target records and expiry',
);
