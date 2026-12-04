const test = require('node:test');
const assert = require('node:assert/strict');

require('../vendor/gamekit-core.js');
require('../math.js');
require('../formula-modes.js');
require('../battle.js');
require('../ai-solver.js');
require('../economy.js');

const cases = [
    { formulaMode: 'multiplication', maxLocks: [0, 1, 1], lockedQuestions: [0, 1, 2] },
    { formulaMode: 'addition', maxLocks: [0, 1, 2] },
];
const durations = [4000, 4000, 3000];
const usesBlocked = (ast, blocked) => ast.args.some(({ key }) => blocked.includes(key));

function game(seed, formulaMode, options) {
    const battle = Battle.create(seed);
    const economy = new Economy({ battle, seed, formulaMode, computerOpponent: false, ...options });
    return { battle, economy };
}

function stockResearch(economy, side) {
    const { inventory } = economy.sides[side];
    for (const key of [...MathCore.numbers, ...Object.keys(MathCore.ops)]) inventory[key] = 100;
}

for (const { formulaMode, maxLocks, lockedQuestions } of cases) {
    const mode = NumoriFormulaModes.get(formulaMode);
    const pairs = Array.from(NumoriFormulaModes.pairs(mode));

    test(`${formulaMode} research is deterministic and every digit restriction changes the possible answers`, () => {
        const positions = durations.map(() => new Set());
        const lockCounts = durations.map(() => new Set());
        const lockedGoals = durations.map(() => new Set());
        for (const seed of [1, 7, 42, 123, 193, 421]) {
            const { economy } = game(seed, formulaMode);
            const { economy: peer } = game(seed, formulaMode);
            for (const side of [0, 1]) {
                for (const [step, ms] of durations.entries()) {
                    const level = step + 1;
                    assert.equal(economy.researchDuration(level), ms);
                    for (const attempt of [1, 2, 3, 4]) {
                        let restricted = 0;
                        for (let index = 0; index < economy.config.researchStreak; index++) {
                            const q = economy.researchQuestion(side, attempt, level, index);
                            assert.deepEqual(q, peer.researchQuestion(side, attempt, level, index));
                            const blocked = q.blockedDigits ?? [];
                            assert.ok(blocked.length <= maxLocks[step]);
                            lockCounts[step].add(blocked.length);
                            assert.equal(new Set(blocked).size, blocked.length);
                            assert.ok(blocked.every((digit) => mode.digits.includes(digit)));
                            assert.ok(NumoriFormulaModes.accepts(mode, q.witness));
                            assert.ok(!usesBlocked(q.witness, blocked));
                            assert.ok(Economy.researchMatches(MathCore.evaluate(q.witness), q));
                            if (!blocked.length) continue;
                            restricted++;
                            positions[step].add(index);
                            lockedGoals[step].add(q.target);
                            const solutions = pairs.filter(({ r }) => r.value === q.target);
                            assert.ok(solutions.some(({ ast }) => !usesBlocked(ast, blocked)));
                            for (const digit of blocked) {
                                const otherLocks = blocked.filter((key) => key !== digit);
                                assert.ok(
                                    solutions.some(
                                        ({ ast }) =>
                                            usesBlocked(ast, [digit]) &&
                                            !usesBlocked(ast, otherLocks),
                                    ),
                                    `${formulaMode} goal ${q.target}: lock ${digit} is redundant`,
                                );
                            }
                        }
                        if (lockedQuestions) assert.equal(restricted, lockedQuestions[step]);
                    }
                }
            }
        }
        assert.deepEqual(
            positions.map((indices) => indices.size),
            [0, 3, 3],
        );
        assert.deepEqual(
            lockCounts.map((counts) => Array.from(counts).sort()),
            maxLocks.map((max) => Array.from({ length: max + 1 }, (_, count) => count)),
        );
        if (formulaMode === 'multiplication') assert.deepEqual(lockedGoals[1], lockedGoals[2]);
    });

    test(`${formulaMode} research rejects a locked exact answer and only advances for legal exact answers`, () => {
        const { economy, battle } = game(193, formulaMode);
        const side = 0;
        const state = economy.sides[side];
        stockResearch(economy, side);
        battle.researchLevels[side].shield = 2;
        const initialEquals = state.inventory['='];
        const start = economy.startResearch(side, 'shield');
        assert.ok(start.ok);
        let attemptedLocked = false;
        for (let index = 0; index < economy.config.researchStreak; index++) {
            const active = state.research;
            assert.equal(active.correct, index);
            assert.equal(active.deadlineMs - Math.round(economy.time * 1000), durations[2]);
            const q = active.question;
            const blocked = q.blockedDigits ?? [];
            const bad = pairs.find(
                ({ r, ast }) => r.value === q.target && usesBlocked(ast, blocked),
            );
            if (bad) {
                attemptedLocked = true;
                const before = structuredClone(active);
                assert.equal(Economy.researchMatches(bad.r, q), false);
                const rejected = economy.submitResearch(side, start.attempt, index, bad.ast);
                assert.equal(rejected.ok, false);
                assert.deepEqual(state.research, before);
                assert.equal(state.researchResult, null);
                assert.equal(battle.researchLevels[side].shield, 2);
            }
            economy.tick(0.1);
            const legal = pairs.find(
                ({ r, ast }) => r.value === q.target && !usesBlocked(ast, blocked),
            );
            assert.ok(economy.submitResearch(side, start.attempt, index, legal.ast).ok);
        }
        assert.ok(attemptedLocked);
        assert.equal(state.research, null);
        assert.ok(state.researchResult.success);
        assert.equal(state.inventory['='], initialEquals);
        assert.equal(battle.researchLevels[side].shield, 3);
    });

    test(`${formulaMode} AI submits before its level-three deadline with legal digits even on easy`, () => {
        for (const difficulty of ['easy', 'normal', 'hard']) {
            let observedMistakes = 0;
            for (const seed of [1, 2, 3, 9, 12, 19, 193, 421]) {
                const { economy, battle } = game(seed, formulaMode, {
                    computerOpponent: true,
                    difficulty,
                });
                const side = 1;
                const state = economy.sides[side];
                stockResearch(economy, side);
                battle.researchLevels[side].shield = 2;
                const start = economy.startResearch(side, 'shield');
                assert.ok(start.ok);
                const submit = economy.submitResearch.bind(economy);
                let submissions = 0;
                economy.submitResearch = (actor, attempt, index, ast) => {
                    assert.equal(actor, side);
                    assert.ok(NumoriFormulaModes.accepts(mode, ast));
                    assert.ok(!usesBlocked(ast, state.research.question.blockedDigits ?? []));
                    assert.ok(Math.round(economy.time * 1000) < state.research.deadlineMs);
                    submissions++;
                    const result = submit(actor, attempt, index, ast);
                    assert.ok(result.ok);
                    if (result.result?.reason === '오답') observedMistakes++;
                    return result;
                };
                for (let i = 0; i < 110 && state.research; i++) economy.tick(0.1);
                assert.equal(state.research, null);
                assert.ok(submissions >= 1);
                assert.notEqual(state.researchResult.reason, '시간 초과');
            }
            if (difficulty === 'easy') assert.ok(observedMistakes > 0);
        }
    });
}

test('free research preserves the two-number then three-number tiers and original timers', () => {
    const { economy } = game(193, 'free');
    for (const [step, ms] of [5000, 5000, 4000].entries()) {
        const level = step + 1;
        assert.equal(economy.researchDuration(level), ms);
        const q = economy.researchQuestion(0, 1, level, 0);
        assert.equal(q.blockedDigits?.length ?? 0, 0);
        const result = MathCore.evaluate(q.witness);
        const digits = MathCore.numbers.reduce((sum, digit) => sum + (result.cost[digit] ?? 0), 0);
        assert.equal(digits, level === 1 ? 2 : 3);
        assert.ok(Economy.researchMatches(result, q));
    }
});
