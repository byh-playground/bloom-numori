/* Seven-level arithmetic curriculum for Numori Kids.
 * Pure goal selection: every target is built from two resource-owned digit tiles. */
globalThis.NumoriKids = (() => {
    'use strict';
    const STORAGE_KEY = 'numori.kids.xp.v1';
    const xpThresholds = Object.freeze([0, 3, 7, 12, 18, 25, 33]);
    const stages = Object.freeze([
        { ops: ['add'], routes: ['bridge'], name: '더하기' },
        { ops: ['sub'], routes: ['bridge'], name: '빼기' },
        { ops: ['add', 'sub'], routes: ['bridge', 'upper'], name: '더하기·빼기' },
        { ops: ['mul'], routes: ['bridge', 'upper'], name: '곱하기' },
        { ops: ['div'], routes: ['bridge', 'upper'], name: '나누기' },
        { ops: ['mul', 'div'], routes: ['bridge', 'upper', 'supply'], name: '곱하기·나누기' },
        {
            ops: ['add', 'sub', 'mul', 'div'],
            routes: ['bridge', 'upper', 'supply'],
            name: '모든 연산',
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
    function normalizeXp(value) {
        return Number.isSafeInteger(value) && value >= 0 ? Math.min(value, 999999) : 0;
    }
    function levelForXp(xp) {
        const value = normalizeXp(xp);
        for (let i = xpThresholds.length - 1; i >= 0; i--) {
            if (value >= xpThresholds[i]) return i + 1;
        }
        return 1;
    }
    const stage = (level) => stages[Math.max(0, Math.min(stages.length - 1, level - 1))];
    const routes = (level) => stage(level).routes;
    const ops = (level) => stage(level).ops;
    const progress = (xp) => {
        const level = levelForXp(xp);
        return {
            level,
            current: normalizeXp(xp) - xpThresholds[level - 1],
            next: level === 7 ? null : xpThresholds[level] - xpThresholds[level - 1],
        };
    };
    function read(store) {
        try {
            return normalizeXp(Number(store.getItem(STORAGE_KEY)));
        } catch {
            return 0;
        }
    }
    function save(store, xp) {
        try {
            store.setItem(STORAGE_KEY, String(normalizeXp(xp)));
        } catch {
            // Private mode can disable persistence without blocking gameplay.
        }
    }
    function isTwoDigits(ast, op) {
        return (
            ast?.type === 'op' &&
            ast.id === op &&
            ast.args?.length === 2 &&
            ast.args.every((arg) => arg?.type === 'num')
        );
    }
    function chooseGoal(inventory, level, previous = null, rng = Math.random) {
        const math = globalThis.MathCore;
        const candidates = [];
        const allowed = ops(level);
        const digits = math.numbers.filter((digit) => (inventory[digit] || 0) > 0);
        const maxValue = level <= 2 ? 10 : level <= 3 ? 15 : level <= 5 ? 24 : 81;
        for (const operator of allowed) {
            if (!(inventory[operator] > 0)) continue;
            for (const a of digits) {
                for (const b of digits) {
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
        const different = candidates.filter(
            (entry) => entry.target !== previous?.target || entry.op !== previous?.op,
        );
        const pool = different.length ? different : candidates;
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
        xpThresholds,
        symbol,
        use,
        levelForXp,
        routes,
        ops,
        stage,
        progress,
        read,
        save,
        chooseGoal,
        isTwoDigits,
    });
})();
