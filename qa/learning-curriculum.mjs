/* Seeded combat, learning-stage and adaptive AI checks. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

const scope = createContext({ console, performance, setTimeout, clearTimeout });
for (const path of [
    'vendor/gamekit-core.js',
    'math.js',
    'formula-modes.js',
    'kids.js',
    'adult.js',
    'learning-progress.js',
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
            if (q.op === 'mul') assert.ok(String(q.a) !== '1' && String(q.b) !== '1');
            if (mode === 'adult') {
                assert.ok(A.evaluateAnswer(q, q.ast).matched);
                assert.ok(A.meaningful(q, q.a, q.b));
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
            const expected =
                economy.config.baseBatch[output.unitType] * economy.config.troopMultiplier;
            assert.equal(output.actual, expected);
            assert.equal(match.learning.profile.xp, xp, 'answers must not grant combat XP');
            assert.equal(side.stats.byRoute[route], expected);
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
            assert.equal(
                cpuPreview.raw,
                economy.config.baseBatch[cpuPreview.unitType] * economy.config.troopMultiplier,
                'AI exact formula uses the same reward multiplier',
            );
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
assert.equal(A.calculate({ op: 'tan', fixed: [2] }, 3, 2).text, '2√3');
assert.equal(A.calculate({ op: 'log', fixed: [] }, 2, 8).text, '3');

assert.equal(K.chooseGoal({ 1: 2, 7: 1, mul: 1 }, 4), null);
assert.equal(K.isTwoDigits(M.op('mul', M.num(1), M.num(7)), 'mul'), false);
assert.equal(K.isTwoDigits(M.op('mul', M.num(3), M.num(3)), 'mul'), true);
assert.equal(A.calculate({ op: 'root', fixed: [] }, 4, 8).text, '4√3');
assert.equal(A.meaningful({ op: 'root', fixed: [] }, 6, 7), false);
assert.equal(A.meaningful({ op: 'root', fixed: [] }, 2, 5), true);
assert.equal(A.meaningful({ op: 'pow', fixed: [] }, 7, 1), false);
assert.equal(A.meaningful({ op: 'pow', fixed: [] }, 2, 3), true);
assert.equal(A.meaningful({ op: 'log', fixed: [] }, 2, 2), false);
assert.equal(A.calculate({ op: 'log', fixed: [] }, 4, 4), null);
assert.equal(A.calculate({ op: 'log', form: 'two-digit', fixed: [2] }, 3, 2).text, '5');
assert.equal(A.calculate({ op: 'log', form: 'two-digit', fixed: [3] }, 8, 1).text, '4');
assert.equal(A.calculate({ op: 'log', form: 'two-digit', fixed: [4] }, 1, 6), null);
assert.equal(A.meaningful({ op: 'sin', fixed: [] }, 5, 3), false);
assert.equal(A.meaningful({ op: 'cos', fixed: [] }, 8, 4), true);
assert.equal(A.meaningful({ op: 'tan', fixed: [2] }, 6, 3), false);
assert.equal(A.calculate({ op: 'tan', fixed: [2] }, 6, 2).text, '4√3');
assert.equal(A.meaningful({ op: 'norm', fixed: [] }, 5, 5), false);
assert.equal(A.meaningful({ op: 'norm', fixed: [] }, 1, 7), false);
assert.equal(A.meaningful({ op: 'norm', fixed: [] }, 2, 5), true);
assert.equal(A.meaningful({ op: 'dot', fixed: [2, 3] }, 1, 1), false);
assert.equal(A.meaningful({ op: 'dot', fixed: [1, 2] }, 1, 2), false);
assert.equal(A.meaningful({ op: 'dot', fixed: [2, 3] }, 4, 5), true);
for (const angle of [2, 3, 4]) {
    for (let a = 1; a <= 9; a++) {
        for (let b = 1; b <= 9; b++) {
            const question = { op: 'angleDot', fixed: [angle] };
            const expected = a * b > 9 && !((a * b) % 2 === 0 && a * b <= 18);
            assert.equal(
                A.meaningful(question, a, b),
                expected,
                'angle ' + angle + ': ' + a + ',' + b,
            );
        }
    }
}
assert.equal(
    A.chooseGoal({ 2: 1, 7: 1 }, 17, null, () => 0),
    null,
);
assert.equal(A.meaningful({ op: 'angleDot', fixed: [2] }, 4, 6), true);
assert.equal(A.meaningful({ op: 'angleDot', fixed: [3] }, 3, 5), true);
assert.equal(A.meaningful({ op: 'angleDot', fixed: [4] }, 4, 6), true);
assert.equal(A.meaningful({ op: 'matvec', fixed: [1, 1, 2, 2] }, 3, 4), false);
assert.equal(A.meaningful({ op: 'matvec', fixed: [2, 3, 3, 1] }, 3, 4), true);
assert.equal(A.meaningful({ op: 'outer', fixed: [1, 1] }, 4, 5), false);
assert.equal(A.meaningful({ op: 'outer', fixed: [2, 3] }, 2, 5), false);
assert.equal(A.meaningful({ op: 'outer', fixed: [2, 3] }, 4, 5), true);
assert.equal(A.meaningful({ op: 'matmul', fixed: [3, 2, 2, 1, 3, 2] }, 2, 3), false);
assert.equal(A.meaningful({ op: 'matmul', fixed: [2, 1, 1, 2, 3, 1] }, 3, 2), true);

const power = { id: 1, op: 'pow', fixed: [], target: A.calculate({ op: 'pow', fixed: [] }, 2, 3) };
const shortcut = A.evaluateAnswer(power, A.makeAnswer(power, 8, 1));
assert.equal(shortcut.mathMatched, true, 'mathematics is still correct');
assert.equal(shortcut.eligible, false, 'identity is not a learning solution');
assert.equal(shortcut.matched, false, 'no deployment through an identity');

// Every possible two-digit stock (including two copies of one tile) is checked.
// The expected availability uses an independent mathematical inventory oracle.
let scarcityCases = 0;
const hasSquareFactor = (n) => [2, 3, 4, 5, 6, 7, 8, 9].some((k) => n % (k * k) === 0);
for (let a = 1; a <= 9; a++) {
    for (let b = a; b <= 9; b++) {
        const pairStock = { [a]: a === b ? 2 : 1 };
        if (a !== b) pairStock[b] = 1;
        const order = [
            [a, b],
            [b, a],
        ];
        const any = (predicate) => order.some(([x, y]) => predicate(x, y));
        const expected = {
            9: any((x, y) => x > 1 && y > 1 && x ** y <= 729),
            10: any((x, y) => hasSquareFactor(10 * x + y)),
            11: any(
                (x, y) =>
                    (x === 2 && [4, 8].includes(y)) ||
                    (x === 3 && y === 9) ||
                    [16, 32, 64, 27, 81].includes(10 * x + y),
            ),
            12: any((x, y) => x % 2 === 0 && [2, 3, 4].includes(y)),
            13: any((x, y) => x % 2 === 0 && [2, 3, 4].includes(y)),
            14: any((x, y) => [2, 4].includes(y)),
            15: !Number.isInteger(Math.sqrt((a * a + b * b) / 2)),
            16: a > 1 || b > 1,
            17: a * b > 9 && !((a * b) % 2 === 0 && a * b <= 18),
            18: a > 1 || b > 1,
            19: a > 1 && b > 1,
            20: true,
            21: true,
        };
        for (const [level, possible] of Object.entries(expected)) {
            const q = A.chooseGoal(pairStock, Number(level), null, () => 0);
            assert.equal(Boolean(q), possible, 'scarcity ' + level + ': ' + a + ',' + b);
            if (q) {
                assert.ok(A.evaluateAnswer(q, q.ast).matched);
                assert.ok(pairStock[q.a] > 0 && pairStock[q.b] > Number(q.a === q.b));
            }
            scarcityCases++;
        }
    }
}

// All accepted goals are nontrivial even when every other digit is available.
// The only mathematical equality deliberately restricted by an explicit slot
// constraint is a small power that could otherwise be written as n^1.
let educationalGoals = 0;
let alternateAnswers = 0;
const logForms = new Set();
const logBases = new Set();
const normTargets = new Set();
for (let stage = 9; stage <= 21; stage++) {
    let previous = null;
    for (let i = 0; i < 150; i++) {
        const q = A.chooseGoal(
            stock,
            stage,
            previous,
            () => ((i * 53 + stage * 29) % 997) / 997,
            i + 1,
        );
        assert.ok(q && A.evaluateAnswer(q, q.ast).matched);
        assert.ok(A.meaningful(q, q.a, q.b));
        if (q.op === 'log') {
            logForms.add(q.form);
            logBases.add(q.form === 'two-digit' ? q.fixed[0] : q.a);
        }
        if (q.op === 'norm') normTargets.add(q.target.key);
        for (let a = 1; a <= 9; a++) {
            for (let b = 1; b <= 9; b++) {
                const answer = A.evaluateAnswer(q, A.makeAnswer(q, a, b));
                if (answer?.mathMatched && !answer.eligible)
                    assert.equal(q.op, 'pow', 'unexpected shortcut: ' + q.op);
                alternateAnswers++;
            }
        }
        previous = q;
        educationalGoals++;
    }
}
assert.equal(logForms.size, 2);
assert.equal(logBases.size, 2);
assert.ok(
    normTargets.size > 10,
    'radical vector lengths must not be starved by the integer preference',
);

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
// Old saves retain previously unlocked content and partial XP; no extra unlocks on reload.
memory.set(P.key, JSON.stringify({ xp: 1245, cleared: [1] }));
const old = P.load(store);
assert.equal(P.progress(old).level, 9);
assert.equal(P.progress(old).current, 45);
assert.equal(JSON.parse(memory.get(P.key)).levelXp, 1245);
// Recreate the audit's 1,245 XP stage-one win using authoritative reward accounting.
const battleReward = (kills, towers = 0, base = 0, winner = -1) => ({
    stats: { deaths: [0, kills], towerLosses: [0, towers] },
    bases: [{ hp: 1400 }, { hp: base ? 0 : 1400 }],
    winner,
});
const firstWin = P.snapshot(P.normalize(), 1, battleReward(1095, 1, 1, 0));
assert.equal(firstWin.earned.total, 1245);
assert.equal(firstWin.profile.xp, 1245);
assert.equal(firstWin.profile.levelXp, 150);
assert.equal(firstWin.progress.level, 2);
assert.equal(firstWin.progress.stageLabel, '다음 단계 해금');
assert.equal(firstWin.progress.stageRatio, 1);
assert.ok(P.canPlay(firstWin.profile, 2));
assert.equal(P.canPlay(firstWin.profile, 3), false);
P.save(store, firstWin.profile);
assert.equal(P.load(store).levelXp, 150);
assert.equal(P.progress(P.load(store)).level, 2);
const replay = P.snapshot(firstWin.profile, 1, battleReward(200, 1, 1, 0));
assert.equal(replay.profile.xp, 1595);
assert.equal(replay.profile.levelXp, 150);
assert.equal(replay.levelGain, 0);
assert.equal(replay.progress.level, 2);
assert.equal(replay.progress.stageLabel, '재도전 · 누적 XP');
const lossProgress = P.snapshot(replay.profile, 2, battleReward(80, 0, 0, 1));
assert.equal(lossProgress.won, false);
assert.equal(lossProgress.progress.current, 80);
assert.equal(lossProgress.progress.level, 2);
assert.equal(lossProgress.profile.xp, 1675);
P.save(store, lossProgress.profile);
const resumed = P.snapshot(P.load(store), 2, battleReward(70));
assert.equal(resumed.progress.level, 3);
assert.equal(resumed.profile.levelXp, 300);
assert.equal(resumed.profile.xp, 1745);
assert.equal(resumed.profile.cleared.includes(2), false);
assert.equal(P.canPlay(resumed.profile, 4), false);
// Re-entering the same old stage cannot consume surplus XP or unlock a second lesson.
assert.equal(P.snapshot(resumed.profile, 2, battleReward(999)).progress.level, 3);
const endgame = P.snapshot({ xp: 5000, levelXp: 2999, cleared: [] }, 20, battleReward(700));
assert.equal(endgame.progress.level, 21);
assert.equal(endgame.profile.levelXp, 3000);
assert.equal(P.snapshot(endgame.profile, 21, battleReward(700)).profile.levelXp, 3000);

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
// Strategy mode has a separate equals economy; compare only shared block stocks.
assert.equal(f.inventory['='], 4);
assert.equal(n.inventory['='], 2);
for (const key of new Set([...Object.keys(f.inventory), ...Object.keys(n.inventory)])) {
    if (key !== '=') assert.equal(f.inventory[key], n.inventory[key], 'shared stock: ' + key);
}
assert.ok(f.targets.summon >= 12);
const initialGoal = f.targets.summon;
const savedInventory = f.inventory;
f.inventory = { 9: 1, 1: 1, add: 1, '=': 1 };
free.economy.refreshTarget(0);
assert.equal(f.targets.summon, null, '10 alone must not be a valid campaign goal');
f.inventory = { 9: 1, 3: 1, add: 1, '=': 1 };
free.economy.refreshTarget(0);
assert.equal(f.targets.summon, 12);
assert.equal(free.economy.preview(0, 'summon', M.num(9)).ok, false);
assert.equal(free.economy.preview(0, 'summon', f.summonWitness).actual, 15);
f.inventory = savedInventory;
free.economy.refreshTarget(0);
assert.ok(initialGoal >= 12 && f.targets.summon >= 12);
assert.equal(M.matches(M.evaluate(f.summonWitness), f.targets.summon), true);
// Campaign derives the unit type from the answer; ordinary play selects it explicitly.
n.targets.summon = f.targets.summon;
assert.equal(free.battle.layout.activeRoutes.length, 3);
assert.ok(free.battle.station);
const witness = f.summonWitness;
const campaignPreview = free.economy.preview(0, 'summon', witness, {}, 'upper');
const classified = scope.Economy.classify(M.evaluate(witness));
assert.equal(campaignPreview.unitType, classified.unitType);
assert.equal(campaignPreview.unitReason, classified.unitReason);
const selected = ordinary.economy.preview(0, 'summon', witness, {}, 'upper');
assert.equal(selected.unitType, 'archer');
assert.equal(selected.unitReason, '선택한 병종');
const expected = ordinary.economy.preview(
    0,
    'summon',
    witness,
    {},
    'upper',
    false,
    classified.unitType,
);
assert.equal(
    JSON.stringify(campaignPreview),
    JSON.stringify({ ...expected, unitReason: classified.unitReason }),
);
assert.equal(free.produce({ type: 'adult-answer', id: 1, args: [M.num(2), M.num(3)] }).ok, false);
const equalsBeforeHold = f.inventory['='];
const prepared = free.hold(witness);
assert.ok(prepared.ok && prepared.matched);
assert.equal(f.inventory['='], equalsBeforeHold, 'preparing a campaign army is free of equals');
assert.equal(f.held.length, 1);
assert.equal(free.learning.profile.xp, 1199);
closeTo(free.economy.learningTempo.baseline, 1.5);
closeTo(free.economy.learningTempo.referenceSeconds, 10);
assert.equal(free.economy.learningTempo.observedPerMinute, 1);
const preparedPace = free.economy.learningTempo.playerPerMinute;
assert.ok(free.release(0, 'supply').ok);
assert.equal(f.inventory['='], equalsBeforeHold - 1, 'single deployment spends one equals');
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
assert.equal(free.learning.profile.levelXp, 1200);
assert.equal(f.kidStage, 8);
free.battle.damage(free.battle.bases[1], free.battle.bases[0], 1e6, 0);
const nextProfile = free.learning.profile;
assert.equal(nextProfile.levelXp, 1200);
assert.equal(nextProfile.xp, 1300);
assert.ok(nextProfile.cleared.includes(8) && nextProfile.cleared.includes(7));
// A sparse hand must not fall back to a single-digit goal.
const savedStock = { ...f.inventory };
for (const key of Object.keys(f.inventory)) f.inventory[key] = 0;
f.inventory['7'] = 1;
f.inventory['='] = 1;
free.economy.refreshTarget(0);
assert.equal(f.targets.summon, null);
assert.equal(f.summonWitness, null);
f.inventory['7'] = 2;
f.inventory.add = 1;
free.economy.refreshTarget(0);
assert.equal(f.targets.summon, 14);
Object.assign(f.inventory, savedStock);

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

// Free-form goals must have an affordable, recognizable solution at three digits.
const triple = (a, b, c) => M.op('mul', M.op('mul', M.num(a), M.num(b)), M.num(c));
for (const [a, b, c] of [
    [4, 5, 5],
    [4, 5, 6],
    [5, 5, 5],
    [4, 6, 6],
    [4, 7, 7],
    [4, 8, 8],
    [4, 9, 9],
]) {
    const ast = triple(a, b, c);
    assert.ok(scope.Economy.summonClue(ast, M.evaluate(ast).value));
}
for (const [a, b, c] of [
    [2, 7, 9],
    [3, 7, 8],
    [6, 6, 6],
    [7, 7, 7],
    [7, 8, 9],
    [9, 9, 9],
]) {
    const ast = triple(a, b, c);
    assert.equal(scope.Economy.summonClue(ast, M.evaluate(ast).value), null);
}
const arbitrarySum = M.op('mul', M.op('add', M.num(7), M.num(9)), M.num(8));
assert.equal(scope.Economy.summonClue(arbitrarySum, 128), null);
let readableGoals = 0;
let threeDigitGoals = 0;
const readableValues = new Set();
for (const mode of ['normal', 'campaign']) {
    for (let seed = 1; seed <= 64; seed++) {
        const session = Match.create({
            seed,
            ...(mode === 'campaign'
                ? { kidsMode: 'adult', learningStage: 8, learningProfile: { xp: 1200 } }
                : {}),
        });
        session.open();
        const e = session.economy;
        const s = e.sides[0];
        for (const hand of [
            Object.fromEntries([...M.numbers, ...Object.keys(M.ops), '='].map((k) => [k, 3])),
            { 4: 1, 5: 2, 6: 1, mul: 2, '=': 1 },
            { 7: 1, 8: 1, 9: 1, mul: 2, '=': 1 },
        ]) {
            s.inventory = { ...hand };
            for (let i = 0; i < 8; i++) {
                e.refreshTarget(0);
                const goal = s.targets.summon;
                const solution = s.summonWitness;
                assert.ok(goal > 0);
                const value = M.evaluate(solution);
                assert.ok(M.matches(value, goal));
                for (const [key, n] of Object.entries(value.cost)) assert.ok(n <= (hand[key] || 0));
                if (mode === 'campaign') assert.ok(goal >= 12);
                if (goal >= 100) {
                    threeDigitGoals++;
                    readableValues.add(goal);
                    assert.ok(scope.Economy.summonClue(solution, goal));
                    const pair = M.evaluate(solution.args[0]).value;
                    const square = Number.isInteger(Math.sqrt(goal)) && goal <= 400;
                    assert.ok(pair % 10 === 0 || pair === 25 || square);
                    assert.ok(M.matches(M.evaluate(e.summonHint(0)), goal));
                }
                readableGoals++;
            }
        }
        // Reserving a digit must not create a target requiring the reserved block.
        s.inventory = { 4: 1, 5: 1, 6: 1, mul: 2, '=': 1 };
        e.refreshTarget(0, { 5: 1 });
        assert.ok(s.targets.summon < 100);
        assert.equal(M.evaluate(s.summonWitness).cost['5'] ?? 0, 0);
        session.close();
    }
}
assert.ok(threeDigitGoals > 0 && readableValues.size > 2);

// Answer review is read-only and never exposes a solution for a near answer.
const reviewMatch = Match.create({ seed: 193, formulaMode: 'free' });
reviewMatch.open();
const reviewEconomy = reviewMatch.economy;
const reviewSide = reviewEconomy.sides[0];
reviewSide.inventory = { 1: 1, 2: 1, 3: 1, 5: 2, 6: 1, 7: 1, 8: 1, 9: 1, add: 2, mul: 2, '=': 3 };
reviewSide.targets.summon = 63;
reviewSide.summonWitness = M.op('mul', M.num(7), M.op('add', M.num(8), M.num(1)));
const longAnswer = M.op('add', M.op('mul', M.op('add', M.num(5), M.num(5)), M.num(6)), M.num(3));
const nearAnswer = M.op('sub', M.op('mul', M.num(7), M.num(9)), M.num(1));
const reviewBefore = JSON.stringify(reviewSide);
assert.equal(reviewEconomy.summonReview(0, M.evaluate(null)), null);
assert.equal(reviewEconomy.summonReview(0, M.evaluate(nearAnswer)), null);
const shortReview = reviewEconomy.summonReview(0, M.evaluate(longAnswer));
assert.equal(M.format(shortReview), '7 × 9');
assert.equal(JSON.stringify(reviewSide), reviewBefore);
assert.equal(reviewEconomy.summonReview(0, M.evaluate(longAnswer)), shortReview);
const reservedReview = reviewEconomy.summonReview(0, M.evaluate(longAnswer), { 7: 1 });
if (reservedReview) {
    assert.ok(M.matches(M.evaluate(reservedReview), 63));
    assert.equal(M.cost(reservedReview)['7'] ?? 0, 0);
}
reviewSide.inventory = { 7: 1, 8: 1, 1: 1, add: 1, mul: 1 };
const intended = reviewEconomy.summonReview(0, M.evaluate(longAnswer));
assert.equal(intended, reviewSide.summonWitness);
reviewSide.targets.summon = 64;
assert.equal(reviewEconomy.summonReview(0, M.evaluate(longAnswer)), null);
reviewMatch.close();
console.log({
    readableGoals,
    threeDigitGoals,
    readableValues: [...readableValues].sort((a, b) => a - b),
});
console.log({
    generated,
    matches,
    rejected,
    scarcityCases,
    educationalGoals,
    alternateAnswers,
    passive,
    active,
    normal: true,
});
