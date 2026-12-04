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
        }),
        Object.freeze({ id: 'addition', label: '덧셈', operator: 'add', digits: M.numbers }),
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

    return Object.freeze({ freeId, versusDefaultId, all, get, accepts, pairs, goals });
})();
