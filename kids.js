/* Seven-level arithmetic curriculum for Numori Kids.
 * Pure goal selection: every target is built from two resource-owned digit tiles. */
globalThis.NumoriKids = (() => {
    'use strict';
    // Answer-based thresholds are retained only to migrate v1 profiles.
    const legacyXpThresholds = Object.freeze([0, 3, 7, 12, 18, 25, 33]);
    const stages = Object.freeze([
        { ops: ['add'], routes: ['bridge'], name: '더하기', recommendedAge: 6 },
        { ops: ['sub'], routes: ['bridge'], name: '빼기', recommendedAge: 6 },
        {
            ops: ['add', 'sub'],
            routes: ['bridge', 'upper'],
            name: '더하기·빼기',
            recommendedAge: 7,
        },
        { ops: ['mul'], routes: ['bridge', 'upper'], name: '곱하기', recommendedAge: 7 },
        { ops: ['div'], routes: ['bridge', 'upper'], name: '나누기', recommendedAge: 8 },
        {
            ops: ['mul', 'div'],
            routes: ['bridge', 'upper', 'supply'],
            name: '곱하기·나누기',
            recommendedAge: 8,
        },
        {
            ops: ['add', 'sub', 'mul', 'div'],
            routes: ['bridge', 'upper', 'supply'],
            name: '모든 연산',
            recommendedAge: 8,
        },
    ]);
    const symbol = { add: '+', sub: '−', mul: '×', div: '÷' };
    const uses = {
        add: '친구와 가진 물건을 합쳐 모두 몇 개인지 셀 때 써요.',
        sub: '물건이 줄어들거나 두 수의 차이를 구할 때 써요.',
        mul: '같은 개수의 묶음이 여러 개 있을 때 써요.',
        div: '물건을 똑같이 나누어 줄 때 써요.',
    };
    const use = (level, op) =>
        stage(level).ops.length > 1
            ? '배운 계산을 섞어서 연습해요.'
            : uses[op] || uses[stage(level).ops[0]];
    const stage = (level) => stages[Math.max(0, Math.min(stages.length - 1, level - 1))];
    const routes = (level) => stage(level).routes;
    const ops = (level) => stage(level).ops;
    function meaningful(op, a, b) {
        if (op === 'mul') return a !== '1' && b !== '1';
        if (op === 'div') return b !== '1' && a !== b;
        return true;
    }
    const constraint = (op) =>
        op === 'mul'
            ? '1을 곱하지 않고 목표를 만들어봐요.'
            : '1로 나누거나 같은 수끼리 나누지 않아요.';
    function isTwoDigits(ast, op) {
        return (
            ast?.type === 'op' &&
            ast.id === op &&
            ast.args?.length === 2 &&
            ast.args.every((arg) => arg?.type === 'num') &&
            meaningful(op, ast.args[0].key, ast.args[1].key)
        );
    }
    function chooseGoal(
        inventory,
        level,
        previous = null,
        rng = Math.random,
        introductory = false,
    ) {
        const math = globalThis.MathCore;
        const candidates = [];
        const allowed = ops(level);
        const digits = math.numbers.filter((digit) => (inventory[digit] || 0) > 0);
        const maxValue = level <= 2 ? 10 : level <= 3 ? 15 : level <= 5 ? 24 : 81;
        for (const operator of allowed) {
            if (!(inventory[operator] > 0)) continue;
            for (const a of digits) {
                for (const b of digits) {
                    if (!meaningful(operator, a, b)) continue;
                    if (a === b && inventory[a] < 2) continue;
                    const ast = math.op(operator, math.num(a), math.num(b));
                    const result = math.evaluate(ast);
                    if (
                        !result.ok ||
                        !Number.isSafeInteger(result.value) ||
                        result.value < 1 ||
                        result.value > maxValue ||
                        !math.matches(result, result.value)
                    )
                        continue;
                    candidates.push({ ast, target: result.value, op: operator, a, b });
                }
            }
        }
        if (!candidates.length) return null;
        // Revisit an earlier operator after mixed levels, but avoid repeating the
        // same question when more than one valid combination exists.
        const small =
            introductory && level === 1 ? candidates.filter((entry) => entry.target <= 5) : [];
        const suitable = small.length ? small : candidates;
        const different = suitable.filter(
            (entry) => entry.target !== previous?.target || entry.op !== previous?.op,
        );
        const pool = different.length ? different : suitable;
        const differentOp = pool.filter((entry) => entry.op !== previous?.op);
        const available = differentOp.length ? differentOp : pool;
        const uniqueOps = [...new Set(available.map((entry) => entry.op))];
        const selectedOp = uniqueOps[Math.floor(rng() * uniqueOps.length)];
        const sameOp = available.filter((entry) => entry.op === selectedOp);
        const selected = sameOp[Math.floor(rng() * sameOp.length)];
        return selected;
    }
    return Object.freeze({
        stages,
        legacyXpThresholds,
        symbol,
        use,
        routes,
        ops,
        stage,
        chooseGoal,
        isTwoDigits,
        meaningful,
        constraint,
    });
})();
