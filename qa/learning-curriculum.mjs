/* Seeded combat, learning-stage and adaptive AI checks. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

const scope = createContext({ console, performance, setTimeout, clearTimeout });
for (const path of [
    'vendor/gamekit-core.js',
    'math.js',
    'kids.js',
    'adult.js',
    'learning-progress.js',
    'perks.js',
    'ai-solver.js',
    'battle.js',
    'economy.js',
    'match-session.js',
]) {
    runInContext(readFileSync(new URL('../' + path, import.meta.url), 'utf8'), scope, {
        filename: path,
    });
}
const {
    NumoriAdult: A,
    NumoriKids: K,
    NumoriMatch: Match,
    MathCore: M,
    NumoriLearningProgress: P,
} = scope;
const stock = Object.fromEntries([
    ...M.numbers.map((n) => [n, 2]),
    ['add', 2],
    ['sub', 2],
    ['mul', 2],
    ['div', 2],
    ['=', 2],
]);
let generated = 0;
let matches = 0;
let rejected = 0;
const closeTo = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' != ' + b);
const baselineByStage = [
    1.8, 1.5, 1.8, 1.7, 1.5, 1.5, 1.5, 1.5, 1.2, 1, 1.2, 1, 1, 0.9, 0.9, 0.8, 0.8, 0.7, 0.9, 0.6,
    0.8,
];
const secondsByStage = [
    5, 6, 6, 7, 8, 8, 8, 10, 10, 12, 10, 12, 12, 14, 14, 15, 16, 18, 14, 20, 18,
];

for (const [mode, C] of [
    ['kids', K],
    ['adult', A],
]) {
    for (const stage of P.stages
        .filter((lesson) => lesson.mode === mode && !lesson.free)
        .map((lesson) => lesson.number)) {
        for (let i = 0; i < 50; i++) {
            const q = C.chooseGoal(
                stock,
                stage,
                null,
                () => ((i * 37 + stage * 13) % 997) / 997,
                i + 1,
            );
            assert.ok(q, mode + ' stage ' + stage);
            assert.ok(q.op !== 'div' || (String(q.b) !== '1' && q.a !== q.b && q.target > 1));
            if (mode === 'adult') {
                assert.ok(A.evaluateAnswer(q, q.ast).matched);
                const slots = JSON.stringify(A.expression(q)).match(/"slot":[01]/g);
                assert.equal(slots.length, 2);
                assert.equal(new Set(slots).size, 2);
                assert.equal(A.evaluateAnswer({ ...q, id: q.id + 1 }, q.ast), null);
            }
            generated++;
        }
        for (const seed of [1, 193, 500]) {
            const xp = (stage - 1) * P.XP_PER_LEVEL;
            const match = Match.create({
                seed,
                kidsMode: mode === 'adult' ? 'adult' : true,
                learningStage: stage,
                learningProfile: { xp, cleared: [] },
            });
            match.open();
            const economy = match.economy;
            const side = economy.sides[0];
            const battle = match.battle;
            const activeRoutes = C.routes(stage);
            assert.equal(battle.layout.activeRoutes.join('/'), activeRoutes.join('/'));
            assert.equal(battle.defenders.length, 2 + 2 * activeRoutes.length);
            assert.equal(Boolean(battle.station), activeRoutes.includes('supply'));
            assert.equal(battle.mines.length, activeRoutes.includes('supply') ? 1 : 0);
            for (const sideTowers of battle.towers) {
                assert.equal(
                    Object.keys(sideTowers).sort().join('/'),
                    activeRoutes.slice().sort().join('/'),
                );
            }
            for (const locked of ['bridge', 'upper', 'supply'].filter(
                (r) => !activeRoutes.includes(r),
            )) {
                assert.equal(battle.spawn(0, 'archer', 1, false, { route: locked }), 0);
                assert.equal(battle.spawn(1, 'archer', 1, false, { route: locked }), 0);
                assert.equal(
                    economy.preview(1, 'summon', economy.sides[1].summonWitness, {}, locked).ok,
                    false,
                );
            }
            const ast = side.summonWitness;
            assert.ok(ast);
            assert.equal(side.kidStage, stage);
            assert.ok(C.ops(stage).includes(side.kidOp));
            assert.equal(match.learning.progress.level, stage);
            const before = { ...side.inventory };
            const cost =
                mode === 'adult' ? A.evaluateAnswer(side.adultQuestion, ast).cost : M.cost(ast);
            for (const route of ['bridge', 'upper', 'supply']) {
                assert.equal(
                    economy.preview(0, 'summon', ast, {}, route).ok,
                    C.routes(stage).includes(route),
                );
            }
            if (mode === 'adult') {
                const q = side.adultQuestion;
                assert.equal(match.produce({ ...ast, id: q.id + 100 }).ok, false);
                rejected++;
                for (let a = 1; a <= 9; a++) {
                    for (let b = 1; b <= 9; b++) {
                        if (!(before[a] > 0 && before[b] > (a === b ? 1 : 0))) continue;
                        const wrong = A.makeAnswer(q, a, b);
                        const result = A.evaluateAnswer(q, wrong);
                        if (!result || result.matched) continue;
                        assert.equal(match.produce(wrong).ok, false);
                        rejected++;
                    }
                }
            }
            if (side.kidOp === 'div') {
                const invalid =
                    mode === 'adult'
                        ? A.makeAnswer(side.adultQuestion, 2, 1)
                        : M.op('div', M.num(2), M.num(1));
                assert.equal(economy.preview(0, 'summon', invalid, {}, 'bridge').ok, false);
                rejected++;
            }
            const route = C.routes(stage).at(-1);
            const output = match.produce(ast, {}, route);
            assert.ok(output.ok && output.matched);
            assert.equal(output.actual, 24);
            assert.equal(match.learning.profile.xp, xp, 'answers must not grant combat XP');
            assert.equal(side.stats.byRoute[route], 24);
            for (const [key, n] of Object.entries(cost)) {
                if (M.numbers.includes(key)) assert.equal(side.inventory[key], before[key] - n);
            }
            closeTo(economy.learningTempo.baseline, baselineByStage[stage - 1]);
            closeTo(economy.learningTempo.referenceSeconds, secondsByStage[stage - 1]);
            closeTo(economy.learningTempo.observedPerMinute, 1);
            closeTo(economy.learningTempo.playerPerMinute, 4 + 60 / secondsByStage[stage - 1]);
            closeTo(
                economy.learningTempo.targetPerMinute,
                economy.learningTempo.baseline + 0.65 * economy.learningTempo.playerPerMinute,
            );
            const cpu = economy.sides[1];
            const cpuPreview = economy.preview(1, 'summon', cpu.summonWitness);
            assert.ok(cpuPreview.ok && cpuPreview.matched);
            assert.equal(cpuPreview.baseRaw, 24, 'AI exact formula uses the same batch size');
            assert.ok(
                economy.learningTempo.intervalScale >= 0.8 &&
                    economy.learningTempo.intervalScale < 1.2,
            );
            if (mode === 'adult') assert.equal(match.produce(ast).ok, false);
            // Exercise the actual authoritative damage accounting. Allied casualties never reward XP.
            battle.spawn(1, 'archer', 11);
            for (const unit of battle.units.filter((u) => u.side === 1)) {
                battle.damage(unit, battle.bases[0], 1e6, 0);
                battle.damage(unit, battle.bases[0], 1e6, 0);
            }
            battle.damage(
                battle.units.find((u) => u.side === 0),
                battle.bases[1],
                1e6,
                0,
            );
            battle.damage(battle.towers[1].bridge, battle.bases[0], 1e6, 0);
            battle.damage(battle.towers[1].bridge, battle.bases[0], 1e6, 0);
            assert.equal(match.learning.earned.total, 61);
            assert.equal(match.learning.profile.xp, xp + 61);
            assert.equal(match.learning.profile.xp, xp + 61, 'idempotent snapshot');
            assert.equal(match.learning.profile.cleared.length, 0);
            battle.damage(battle.bases[1], battle.bases[0], 1e6, 0);
            assert.equal(battle.winner, 0);
            assert.equal(match.learning.earned.total, 161);
            assert.equal(match.learning.profile.xp, xp + 161);
            assert.ok(match.learning.profile.cleared.includes(stage));
            assert.equal(match.learning.progress.level, Math.min(stage + 1, P.stages.length));
            assert.equal(side.kidStage, stage, 'a running match never changes stages');
            assert.equal(battle.layout.activeRoutes.join('/'), activeRoutes.join('/'));
            match.close();
            matches++;
        }
    }
    assert.throws(
        () => Match.create({ kidsMode: mode === 'adult' ? 'adult' : true, learningStage: 2 }),
        /해금/,
    );
    const first = mode === 'adult' ? A.firstStage : 1;
    const xp = (first - 1) * P.XP_PER_LEVEL;
    const loss = Match.create({
        kidsMode: mode === 'adult' ? 'adult' : true,
        learningStage: first,
        learningProfile: { xp },
    });
    loss.open();
    loss.battle.spawn(1, 'archer', 1);
    loss.battle.damage(loss.battle.units[0], loss.battle.bases[0], 1e6, 0);
    loss.battle.damage(loss.battle.bases[0], loss.battle.bases[1], 1e6, 0);
    assert.equal(loss.battle.winner, 1);
    assert.equal(loss.learning.profile.xp, xp + 1);
    assert.equal(loss.learning.profile.cleared.length, 0);
    loss.close();
}
assert.equal(K.chooseGoal({ 1: 2, 7: 1, div: 1 }, 5), null);
assert.equal(K.chooseGoal({ 4: 2, div: 1 }, 5), null);
assert.equal(K.isTwoDigits(M.op('div', M.num(4), M.num(4)), 'div'), false);
assert.equal(K.isTwoDigits(M.op('div', M.num(8), M.num(4)), 'div'), true);
assert.equal(A.calculate({ op: 'div', fixed: [] }, 4, 4), null);
assert.equal(A.calculate({ op: 'div', fixed: [] }, 8, 4).text, '2');
assert.equal(K.chooseGoal({ 4: 2, mul: 1, div: 1 }, 6)?.op, 'mul');
for (let a = 1; a <= 9; a++) {
    for (let b = a; b <= 9; b++) {
        const inventory = { [a]: a === b ? 2 : 1, div: 1 };
        if (a !== b) inventory[b] = 1;
        const goal = K.chooseGoal(inventory, 5, null, () => 0);
        if (a > 1 && b > a && b % a === 0) {
            assert.equal(goal?.target, b / a);
        } else {
            assert.equal(goal, null);
        }
    }
}
assert.equal(A.chooseGoal({ 1: 3 }, 8), null);
assert.equal(A.chooseGoal({ 7: 2 }, 12, null), null);
assert.equal(A.calculate({ op: 'matmul', fixed: [2, 1, 1, 2, 3, 1] }, 3, 2).text, '[9, 8] [7, 4]');
assert.equal(A.calculate({ op: 'norm', fixed: [] }, 3, 4).text, '5');
assert.equal(A.calculate({ op: 'tan', fixed: [] }, 3, 2).text, '√3');
assert.equal(A.calculate({ op: 'log', fixed: [] }, 2, 8).text, '3');

function tempoScenario(active) {
    const match = Match.create({ seed: 193, kidsMode: true, learningStage: 1 });
    match.open();
    const economy = match.economy;
    const player = economy.sides[0];
    // Isolate pacing from combat defeat, population pressure and resource scarcity.
    for (const side of economy.sides)
        for (const key of [...M.numbers, 'add', 'sub', 'mul', 'div', '='])
            side.inventory[key] = 100;
    // A long initial think does not start the opponent or drain the warm-up prior.
    for (let i = 0; i < 150; i++) economy.tick(0.1);
    assert.equal(economy.sides[1].stats.produced, 0);
    closeTo(economy.learningTempo.playerPerMinute, 12);
    assert.ok(match.produce(player.summonWitness).ok);
    const started = economy.time;
    const launches = [];
    const scales = [];
    let produced = 0;
    for (let i = 1; i <= 1100; i++) {
        if (active && i % 50 === 0 && i <= 600) assert.ok(match.produce(player.summonWitness).ok);
        economy.tick(0.1);
        if (economy.sides[1].stats.produced > produced) {
            produced = economy.sides[1].stats.produced;
            launches.push(economy.time - started);
            scales.push(economy.learningTempo.intervalScale);
        }
        if (i === 600)
            closeTo(
                economy.learningTempo.targetPerMinute,
                1.8 + 0.65 * economy.learningTempo.playerPerMinute,
            );
    }
    assert.ok(new Set(scales).size > 1, 'AI interval must vary by wave');
    assert.ok(scales.every((n) => n >= 0.8 && n < 1.2));
    if (!active) {
        closeTo(economy.learningTempo.playerPerMinute, 0);
        closeTo(economy.learningTempo.targetPerMinute, 1.8);
    }
    const firstMinute = launches.filter((time) => time <= 60).length;
    match.close();
    return { firstMinute, launches: launches.length };
}
const passive = tempoScenario(false);
const active = tempoScenario(true);
assert.ok(
    passive.firstMinute >= 2 && passive.firstMinute <= 6,
    'an idle learner must not face the previous high baseline',
);
assert.ok(active.firstMinute > passive.firstMinute, 'AI adapts to higher player pace');

assert.equal(P.stages.length, 21);
assert.equal(P.stage(8).free, true);
assert.equal(P.stage(9).ops[0], 'pow');
assert.equal(P.stage(20).ops[0], 'matmul');
assert.equal(P.stage(21).ops.length, 12);
assert.equal(P.canPlay({ xp: 1049 }, 8), false);
assert.equal(P.canPlay({ xp: 1050 }, 8), true);
assert.equal(P.canPlay({ xp: 1199 }, 9), false);
assert.equal(P.canPlay({ xp: 1200 }, 9), true);
const migrated = P.migrate({ xp: 900, cleared: [1, 7] }, { xp: 600, cleared: [1, 5] });
assert.equal(P.progress(migrated.xp).level, 11);
assert.equal(migrated.cleared.join('/'), '1/7/9');
assert.equal(P.migrate({ xp: 0 }, { xp: 0 }).xp, 0);
assert.equal(P.progress(P.migrate({ xp: 0 }, { xp: 600 }).xp).level, 9);
const memory = new Map([['numori.kids.progress.v2', JSON.stringify({ xp: 900, cleared: [7] })]]);
const store = {
    getItem: (key) => memory.get(key) ?? null,
    setItem: (key, value) => memory.set(key, value),
};
assert.equal(P.load(store).xp, 900);
assert.equal(P.load(store).xp, 900, 'migration must run once');
const free = Match.create({
    seed: 193,
    kidsMode: 'adult',
    learningStage: 8,
    learningProfile: { xp: 1199, cleared: [7] },
});
const ordinary = Match.create({ seed: 193, difficulty: 'easy' });
free.open();
ordinary.open();
const f = free.economy.sides[0];
const n = ordinary.economy.sides[0];
assert.equal(free.economy.freeCampaign, true);
assert.equal(free.economy.adultMode, false);
assert.equal(free.economy.kidsMode, false);
assert.equal(JSON.stringify(f.inventory), JSON.stringify(n.inventory));
assert.equal(f.targets.summon, n.targets.summon);
assert.equal(JSON.stringify(f.summonWitness), JSON.stringify(n.summonWitness));
assert.equal(free.battle.layout.activeRoutes.length, 3);
assert.ok(free.battle.station);
const witness = f.summonWitness;
const expected = ordinary.economy.preview(0, 'summon', witness, {}, 'upper');
assert.equal(
    JSON.stringify(free.economy.preview(0, 'summon', witness, {}, 'upper')),
    JSON.stringify(expected),
);
assert.equal(free.produce({ type: 'adult-answer', id: 1, args: [M.num(2), M.num(3)] }).ok, false);
const prepared = free.hold(witness);
assert.ok(prepared.ok && prepared.matched);
assert.equal(f.held.length, 1);
assert.equal(free.learning.profile.xp, 1199);
closeTo(free.economy.learningTempo.baseline, 1.5);
closeTo(free.economy.learningTempo.referenceSeconds, 10);
assert.equal(free.economy.learningTempo.observedPerMinute, 1);
const preparedPace = free.economy.learningTempo.playerPerMinute;
assert.ok(free.release(0, 'supply').ok);
assert.equal(
    free.economy.learningTempo.playerPerMinute,
    preparedPace,
    'release must not count a prepared equation twice',
);
free.battle.spawn(1, 'archer', 1);
free.battle.damage(
    free.battle.units.find((u) => u.side === 1),
    free.battle.bases[0],
    1e6,
    0,
);
assert.equal(free.learning.progress.level, 9);
assert.equal(f.kidStage, 8);
free.battle.damage(free.battle.bases[1], free.battle.bases[0], 1e6, 0);
const nextProfile = free.learning.profile;
assert.ok(nextProfile.cleared.includes(8) && nextProfile.cleared.includes(7));
const next = Match.create({
    seed: 193,
    kidsMode: 'adult',
    learningStage: 9,
    learningProfile: nextProfile,
});
next.open();
assert.equal(next.economy.sides[0].kidOp, 'pow');
assert.equal(next.learning.profile.xp, nextProfile.xp);
next.close();
free.close();
ordinary.close();

const normal = Match.create({ seed: 193 });
normal.open();
assert.equal(normal.learning, null);
assert.equal(normal.battle.layout.activeRoutes.length, 3);
assert.equal(normal.battle.defenders.length, 8);
assert.ok(normal.battle.station?.giantKind);
assert.equal(normal.economy.learningTempo, null);
assert.ok(normal.produce(normal.economy.sides[0].summonWitness).ok);
assert.equal(normal.produce({ type: 'adult-answer', id: 1, args: [M.num(2), M.num(3)] }).ok, false);
normal.close();
console.log({ generated, matches, rejected, passive, active, normal: true });
