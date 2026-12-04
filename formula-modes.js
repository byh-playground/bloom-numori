/* Match formula presets and the pairs they allow. */
globalThis.NumoriFormulaModes = (() => {
    'use strict';
    const M = globalThis.MathCore;
    const freeId = 'free';
    const versusDefaultId = 'multiplication';
    const all = Object.freeze([
        Object.freeze({
            id: 'multiplication',
            label: '구구단',
            operator: 'mul',
            digits: Object.freeze(M.numbers.slice(1)),
            research: Object.freeze([
                Object.freeze({
                    durationMs: 4000,
                    blockedCount: 1,
                    restrictedQuestions: 1,
                    maxTarget: 16,
                }),
                Object.freeze({
                    durationMs: 4000,
                    blockedCount: 1,
                    restrictedQuestions: 1,
                    minTarget: 18,
                }),
                Object.freeze({
                    durationMs: 3500,
                    blockedCount: 1,
                    restrictedQuestions: 2,
                    minTarget: 18,
                }),
            ]),
        }),
        Object.freeze({
            id: 'addition',
            label: '덧셈',
            operator: 'add',
            digits: M.numbers,
            research: Object.freeze([
                Object.freeze({ durationMs: 3500, blockedCount: 1 }),
                Object.freeze({ durationMs: 3500, blockedCount: 2 }),
                Object.freeze({ durationMs: 3000, blockedCount: 3 }),
            ]),
        }),
        Object.freeze({ id: freeId, label: '자유 사칙연산', operator: null, digits: M.numbers }),
    ]);
    const get = (id) => all.find((mode) => mode.id === id) ?? null;

    function accepts(mode, ast) {
        return (
            !mode.operator ||
            (ast?.type === 'op' &&
                ast.id === mode.operator &&
                Array.isArray(ast.args) &&
                ast.args.length === 2 &&
                Array.from(ast.args).every(
                    (node) => node?.type === 'num' && mode.digits.includes(node.key),
                ))
        );
    }

    // Both preset operations are commutative. Each pair appears once; a repeated
    // number still needs two blocks. Research uses the full pool after its upfront fee.
    function* pairs(mode, stock = null) {
        const { operator, digits } = mode;
        if (!operator || (stock && !(stock[operator] >= 1))) return;
        for (const [index, left] of digits.entries()) {
            if (stock && !(stock[left] >= 1)) continue;
            for (let i = index; i < digits.length; i++) {
                const right = digits[i];
                if (stock && !(stock[right] >= (left === right ? 2 : 1))) continue;
                const ast = M.op(operator, M.num(left), M.num(right));
                yield { ast, r: M.evaluate(ast) };
            }
        }
    }

    function goals(mode, stock) {
        const unique = new Map();
        for (const { ast, r } of pairs(mode, stock)) {
            if (!unique.has(r.value)) unique.set(r.value, ast);
        }
        return Array.from(unique, ([target, witness]) => ({ target, witness }));
    }

    const researchPools = new Map();
    for (const mode of all) {
        if (!mode.research) continue;
        const groups = new Map();
        for (const { ast, r } of pairs(mode)) {
            if (!groups.has(r.value)) groups.set(r.value, []);
            groups.get(r.value).push(ast);
        }
        researchPools.set(
            mode,
            Array.from(groups, ([target, answers]) => ({ target, answers })),
        );
    }

    function researchQuestion(mode, level, restricted, sample) {
        const { minTarget = 0, maxTarget = Infinity, blockedCount } = mode.research[level - 1];
        const pool = researchPools.get(mode);
        const candidates = restricted
            ? pool.filter(
                  ({ target, answers }) =>
                      target >= minTarget && target <= maxTarget && answers.length > blockedCount,
              )
            : pool;
        const { target, answers } = candidates[sample(0) % candidates.length];
        const witnessIndex = sample(1) % answers.length;
        // For a fixed sum or product each digit has exactly one partner.
        // Blocking one digit from each other pair removes only that pair.
        const blockedDigits = Array.from({ length: restricted ? blockedCount : 0 }, (_, i) => {
            const pair = answers[(witnessIndex + 1 + i) % answers.length];
            return pair.args[sample(i + 2) % 2].key;
        }).sort();
        return { target, witness: answers[witnessIndex], blockedDigits };
    }

    return Object.freeze({
        freeId,
        versusDefaultId,
        all,
        get,
        accepts,
        pairs,
        goals,
        researchQuestion,
    });
})();
