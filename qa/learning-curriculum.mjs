/* Real seeded match checks for both learning curricula and the normal command boundary. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

const scope = createContext({ console, performance, setTimeout, clearTimeout });
for (const path of [
    'vendor/gamekit-core.js',
    'math.js',
    'kids.js',
    'adult.js',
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

const { NumoriAdult: A, NumoriKids: K, NumoriMatch: Match, MathCore: M } = scope;
const stock = Object.fromEntries(M.numbers.map((n) => [n, 2]));
let generated = 0;
let matches = 0;
let rejected = 0;

for (let level = 1; level <= A.stages.length; level++) {
    for (let i = 0; i < 50; i++) {
        const q = A.chooseGoal(
            stock,
            level,
            null,
            () => ((i * 37 + level * 13) % 997) / 997,
            i + 1,
        );
        assert.ok(q && A.evaluateAnswer(q, q.ast).matched);
        const slots = JSON.stringify(A.expression(q)).match(/"slot":[01]/g);
        assert.equal(slots.length, 2);
        assert.equal(new Set(slots).size, 2);
        assert.equal(A.evaluateAnswer({ ...q, id: q.id + 1 }, q.ast), null);
        generated++;
    }
    for (const seed of [1, 193, 500]) {
        const xp = A.xpThresholds[level - 1];
        const match = Match.create({ seed, kidsMode: 'adult', kidsXp: xp });
        match.open();
        const economy = match.economy;
        const side = economy.sides[0];
        const q = side.adultQuestion;
        assert.ok(q);
        assert.equal(side.kidLevel, level);
        const before = { ...side.inventory };
        const answer = A.evaluateAnswer(q, q.ast);
        for (const route of ['bridge', 'upper', 'supply']) {
            assert.equal(
                economy.preview(0, 'summon', q.ast, {}, route).ok,
                A.routes(level).includes(route),
            );
        }
        assert.equal(match.produce({ ...q.ast, id: q.id + 100 }).ok, false);
        rejected++;
        for (let a = 1; a <= 9; a++) {
            for (let b = 1; b <= 9; b++) {
                if (!(before[a] > 0 && before[b] > (a === b ? 1 : 0))) continue;
                const ast = A.makeAnswer(q, a, b);
                const result = A.evaluateAnswer(q, ast);
                if (!result || result.matched) continue;
                assert.equal(match.produce(ast).ok, false);
                rejected++;
            }
        }
        assert.equal(side.kidXp, xp);
        const route = A.routes(level).at(-1);
        const output = match.produce(q.ast, {}, route);
        assert.ok(output.ok && output.matched);
        assert.equal(output.actual, 24);
        assert.equal(side.kidXp, xp + 1);
        assert.equal(side.stats.byRoute[route], 24);
        for (const [key, n] of Object.entries(answer.cost)) {
            assert.equal(side.inventory[key], before[key] - n);
        }
        assert.equal(side.stats.operators[q.op], 1);
        assert.equal(match.produce(q.ast).ok, false);
        for (let i = 0; i < 10; i++) match.step();
        match.close();
        matches++;
    }
    if (level < A.stages.length) {
        const xp = A.xpThresholds[level] - 1;
        const match = Match.create({ seed: 193, kidsMode: 'adult', kidsXp: xp });
        match.open();
        const side = match.economy.sides[0];
        const output = match.produce(side.adultQuestion.ast);
        assert.ok(output.ok && output.levelUp);
        assert.equal(side.kidLevel, level + 1);
        match.close();
    }
}

assert.equal(A.chooseGoal({ 2: 1 }, 1, null), null);
assert.equal(A.chooseGoal({ 7: 2 }, 8, null), null);
const matrix = { op: 'matmul', fixed: [2, 1, 1, 2, 3, 1] };
assert.equal(A.calculate(matrix, 3, 2).text, '[9, 8] [7, 4]');
assert.equal(A.calculate({ op: 'norm', fixed: [] }, 3, 4).text, '5');
assert.equal(A.calculate({ op: 'tan', fixed: [] }, 3, 2).text, '√3');
assert.equal(A.calculate({ op: 'log', fixed: [] }, 2, 8).text, '3');

for (const xp of K.xpThresholds) {
    const match = Match.create({ seed: 193, kidsMode: true, kidsXp: xp });
    match.open();
    const side = match.economy.sides[0];
    assert.equal(match.produce(side.summonWitness).actual, 24);
    assert.equal(side.kidXp, xp + 1);
    match.close();
}
const normal = Match.create({ seed: 193 });
normal.open();
assert.ok(normal.produce(normal.economy.sides[0].summonWitness).ok);
assert.equal(normal.produce({ type: 'adult-answer', id: 1, args: [M.num(2), M.num(3)] }).ok, false);
normal.close();
console.log({ generated, matches, rejected, kids: K.stages.length, normal: true });
