/* Adult curriculum: fixed two-tile questions and exact, structured answers.
 * The economy owns inventory and deployment; this module only generates and grades questions. */
globalThis.NumoriAdult = (() => {
    'use strict';
    const definitions = [
        ['pow', '거듭제곱', '지수적 변화와 여러 제곱 계산의 기초예요.'],
        ['root', '제곱근', '거리, 표준편차와 벡터 길이에 쓰여요.'],
        ['log', '로그', '지수의 역연산으로, 정보량과 손실함수에 쓰여요.'],
        ['sin', '사인', '각도에 따른 수직 성분과 위치 인코딩에 쓰여요.'],
        ['cos', '코사인', '각도에 따른 수평 성분과 벡터의 방향 관계에 쓰여요.'],
        ['tan', '탄젠트', '기울기와 각도의 관계를 계산할 때 쓰여요.'],
        ['norm', '벡터의 길이', '데이터 벡터의 거리와 크기를 계산해요.'],
        ['dot', '성분 기반 내적', '신경망의 가중합과 Attention 점수에 쓰여요.'],
        ['angleDot', '각도 기반 내적', '벡터의 길이와 각도로 내적을 구해요.'],
        ['matvec', '행렬 × 벡터', '입력 벡터에 가중치 행렬을 적용하는 신경망 연산이에요.'],
        ['outer', '외부곱', '열벡터와 행벡터를 결합해 행렬을 만들어요.'],
        ['matmul', '행렬 × 행렬', '여러 입력을 한 번에 변환하고 Attention을 계산해요.'],
    ];
    const names = Object.fromEntries(definitions.map(([id, name]) => [id, name]));
    const uses = Object.fromEntries(definitions.map(([id, , use]) => [id, use]));
    const symbols = {
        add: '+',
        sub: '−',
        mul: '×',
        div: '÷',
        pow: '거듭제곱',
        root: '√',
        log: 'log',
        sin: 'sin',
        cos: 'cos',
        tan: 'tan',
        norm: '길이',
        dot: '내적',
        angleDot: '각도 내적',
        matvec: '행렬·벡터',
        outer: '외부곱',
        matmul: '행렬곱',
    };
    const recommendedAges = Object.freeze({
        pow: 12,
        root: 14,
        log: 15,
        sin: 15,
        cos: 15,
        tan: 15,
        norm: 16,
        dot: 16,
        angleDot: 16,
        matvec: 16,
        outer: 17,
        matmul: 17,
    });
    const firstStage = globalThis.NumoriKids.stages.length + 1;
    const stages = [
        { name: '자유 사칙연산', ops: [], free: true, recommendedAge: 9 },
        ...definitions.map(([id, name]) => ({
            name,
            ops: [id],
            recommendedAge: recommendedAges[id],
        })),
        { name: '종합 복습', ops: definitions.map(([id]) => id), recommendedAge: 17 },
    ];
    const lastStage = firstStage + stages.length - 1;
    // v0.24.2 had four separate arithmetic stages before the advanced lessons.
    const legacyXpThresholds = Object.freeze(
        Array.from({ length: definitions.length + 5 }, (_, i) => i * 5),
    );
    const stage = (level) => stages[level - firstStage];
    const routes = () => ['bridge', 'upper', 'supply'];
    const ops = (level) => stage(level)?.ops ?? [];
    function gcd(a, b) {
        while (b) [a, b] = [b, a % b];
        return Math.abs(a);
    }
    // Canonical exact form n * sqrt(r) / d. Floating point is only a battle reward mapping.
    function scalar(n, d = 1, r = 1) {
        if (!n) r = 1;
        for (let k = 2; k * k <= r; k++) {
            while (r % (k * k) === 0) {
                r /= k * k;
                n *= k;
            }
        }
        const g = gcd(n, d);
        n /= g;
        d /= g;
        const numerator = r === 1 ? String(n) : (n === 1 ? '' : String(n)) + '√' + r;
        const text = d === 1 ? numerator : numerator + '/' + d;
        const value = (n * Math.sqrt(r)) / d;
        return {
            kind: 'scalar',
            key: [n, d, r].join('/'),
            text,
            basis: Math.max(1, Math.round(Math.abs(value))),
            basisNote: Number.isInteger(value) && value > 0 ? '' : '절댓값 반올림',
        };
    }
    function matrix(rows) {
        return {
            kind: 'matrix',
            rows,
            key: JSON.stringify(rows),
            text: rows.map((row) => '[' + row.join(', ') + ']').join(' '),
            basis: Math.max(
                1,
                rows.flat().reduce((sum, n) => sum + Math.abs(n), 0),
            ),
            basisNote: '성분 크기의 합',
        };
    }
    // The angle tile is 2, 3 or 4, representing 30°, 45° or 60° in the visible template.
    function trig(op, a, b) {
        const ratios = {
            sin: { 2: [1, 2, 1], 3: [1, 2, 2], 4: [1, 2, 3] },
            cos: { 2: [1, 2, 3], 3: [1, 2, 2], 4: [1, 2, 1] },
            tan: { 2: [1, 3, 3], 3: [1, 1, 1], 4: [1, 1, 3] },
        };
        const ratio = ratios[op][b];
        return ratio ? scalar(a * ratio[0], ratio[1], ratio[2]) : null;
    }
    // Bit 0 moves the column-vector slot; bit 1 moves the row-vector slot.
    function outerOperands(q, a, b) {
        const [c, d] = q.fixed;
        const position = q.position ?? 0;
        return [position & 1 ? [c, a] : [a, c], position & 2 ? [b, d] : [d, b]];
    }
    // Two distinct cells in row-major order across both 2×2 operands.
    // Keep the original diagonal layout at index zero for older questions.
    const matmulPositions = [[0, 3]];
    for (let i = 0; i < 8; i++) {
        for (let j = i + 1; j < 8; j++) {
            if (i !== 0 || j !== 3) matmulPositions.push([i, j]);
        }
    }
    function matmulOperands(q, a, b) {
        const [first, second] = matmulPositions[q.position ?? 0];
        const cells = [...q.fixed];
        cells.splice(first, 0, a);
        cells.splice(second, 0, b);
        return [cells.slice(0, 4), cells.slice(4)];
    }
    function calculate(q, a, b) {
        if (![a, b].every((n) => Number.isInteger(n) && n >= 1 && n <= 9)) return null;
        const [c, d, e, f] = q.fixed;
        switch (q.op) {
            case 'add':
                return scalar(a + b);
            case 'sub':
                return a > b ? scalar(a - b) : null;
            case 'mul':
                return scalar(a * b);
            case 'div':
                return b === 1 || a === b ? null : scalar(a, b);
            case 'pow':
                return a ** b <= 729 ? scalar(a ** b) : null;
            case 'root':
                return scalar(1, 1, 10 * a + b);
            case 'log': {
                const base = q.form === 'two-digit' ? c : a;
                const argument = q.form === 'two-digit' ? 10 * a + b : b;
                if (base !== 2 && base !== 3) return null;
                for (let power = 1; power <= 6; power++) {
                    if (base ** power === argument) return scalar(power);
                }
                return null;
            }
            case 'sin':
            case 'cos':
                return trig(q.op, a, b);
            case 'tan':
                return c === 2 || c === 4 ? trig(q.op, c * a, b) : null;
            case 'norm':
                return scalar(1, 1, a * a + b * b);
            case 'dot':
                return scalar(c * a + d * b);
            case 'angleDot':
                return trig('cos', a * b, c);
            case 'matvec':
                return matrix([[c * a + d * b], [e * a + f * b]]);
            case 'outer': {
                const [left, right] = outerOperands(q, a, b);
                return matrix(left.map((n) => right.map((m) => n * m)));
            }
            case 'matmul': {
                const [left, right] = matmulOperands(q, a, b);
                const [x, y, z, w] = left;
                const [p, r, t, u] = right;
                return matrix([
                    [x * p + y * t, x * r + y * u],
                    [z * p + w * t, z * r + w * u],
                ]);
            }
            default:
                return null;
        }
    }
    // Admission to the question pool is distinct from mathematical calculation.
    // In particular, wrong inputs can still display their real computed values.
    const nonsingular = (a, b, c, d) => a * d !== b * c;
    const nontrivialProduct = (a, b) => a > 1 && b > 1;
    function meaningful(q, a, b, result = calculate(q, a, b)) {
        if (!result) return false;
        const [c, d, e, f] = q.fixed;
        switch (q.op) {
            case 'add':
            case 'sub':
            case 'mul':
            case 'div':
                return globalThis.NumoriKids.meaningful(q.op, String(a), String(b));
            case 'pow':
                return a > 1 && b > 1;
            case 'root':
                // The two digits are a single radicand. It must actually simplify.
                return Number(result.key.split('/')[0]) > 1;
            case 'log':
                return result.basis >= 2;
            case 'sin':
            case 'cos':
                return a % 2 === 0;
            case 'tan':
                return b !== 3;
            case 'norm': {
                // Reject all targets that also admit a same-component copy (e.g. 1,7 vs 5,5).
                const equal = Math.sqrt((a * a + b * b) / 2);
                return !Number.isInteger(equal);
            }
            case 'dot': {
                if (c === d || !(nontrivialProduct(c, a) || nontrivialProduct(d, b))) return false;
                // Even an otherwise meaningful witness is rejected if a trivial
                // alternative can make this target by addition alone.
                const target = c * a + d * b;
                if (c === 1 && target - d >= 1 && target - d <= 9) return false;
                if (d === 1 && target - c >= 1 && target - c <= 9) return false;
                return true;
            }
            case 'angleDot': {
                const product = a * b;
                // All three cos ratios have a denominator of 2. A product
                // of 2*n (n <= 9) exposes n directly in the goal, even if
                // another factorization of that product looks nontrivial.
                return product > 9 && !(product % 2 === 0 && product <= 18);
            }
            case 'matvec':
                return (
                    nonsingular(c, d, e, f) &&
                    (nontrivialProduct(c, a) ||
                        nontrivialProduct(d, b) ||
                        nontrivialProduct(e, a) ||
                        nontrivialProduct(f, b))
                );
            case 'outer':
                return [a, b, c, d].every((n) => n > 1) && a !== c && b !== d;
            case 'matmul': {
                const [left, right] = matmulOperands(q, a, b);
                if (!nonsingular(...left) || !nonsingular(...right)) return false;
                for (let i = 0; i < 4; i++) {
                    const row = (i % 2) * 2;
                    if (nontrivialProduct(left[i], right[row])) return true;
                    if (nontrivialProduct(left[i], right[row + 1])) return true;
                }
                return false;
            }
            default:
                return false;
        }
    }
    const constraints = {
        pow: '밑과 지수는 모두 2 이상으로 만들어요.',
        root: '근호가 간단해지는 두 자리 수를 만들어요.',
        log: '밑은 2 또는 3, 지수는 2 이상이에요.',
        sin: '짝수 계수로 삼각함수 값을 계산해요.',
        cos: '짝수 계수로 삼각함수 값을 계산해요.',
        tan: '30° 또는 60°로 계산해요.',
        norm: '같은 성분만 반복하지 않는 벡터를 만들어요.',
        dot: '덧셈만 하지 말고 곱셈이 필요한 식을 만들어요.',
        angleDot: '1을 곱하거나 코사인 값과 바로 상쇄하지 않아요.',
        matvec: '중복 없이 실제 곱셈이 필요한 식을 만들어요.',
        outer: '모든 성분은 2 이상, 각 벡터의 두 성분은 달라야 해요.',
        matmul: '같거나 비례하는 행·열을 피하고 실제 행렬곱을 계산해요.',
    };
    const constraint = (q) => constraints[q.op] || '이번 연산의 조건에 맞게 숫자를 골라요.';
    const makeAnswer = (q, a, b) => ({
        type: 'adult-answer',
        id: q.id,
        args: [a, b].map((n) => ({ type: 'num', key: String(n) })),
    });
    function validAnswer(ast) {
        return (
            ast?.type === 'adult-answer' &&
            Number.isSafeInteger(ast.id) &&
            ast.id > 0 &&
            Array.isArray(ast.args) &&
            ast.args.length === 2 &&
            ast.args.every(
                (arg) =>
                    arg?.type === 'num' && typeof arg.key === 'string' && /^[1-9]$/.test(arg.key),
            )
        );
    }
    function evaluateAnswer(q, ast) {
        if (!q || !validAnswer(ast) || ast.id !== q.id) return null;
        const [a, b] = ast.args.map((arg) => Number(arg.key));
        const result = calculate(q, a, b);
        if (!result) return null;
        const cost = { [a]: 1 };
        cost[b] = (cost[b] || 0) + 1;
        const eligible = meaningful(q, a, b, result);
        const mathMatched = result.key === q.target.key;
        return { result, cost, eligible, mathMatched, matched: eligible && mathMatched };
    }
    const fixedCache = new Map();
    function tuples(length) {
        if (length === 0) return [[]];
        return tuples(length - 1).flatMap((row) => [1, 2, 3, 4].map((n) => [...row, n]));
    }
    function fixedChoices(op) {
        if (!fixedCache.has(op)) {
            let pool;
            if (op === 'dot') pool = tuples(2).filter(([c, d]) => c !== d);
            else if (op === 'outer') pool = tuples(2).filter(([c, d]) => c > 1 && d > 1);
            else {
                const matrices = tuples(4).filter(([a, b, c, d]) => nonsingular(a, b, c, d));
                pool =
                    op === 'matvec'
                        ? matrices
                        : tuples(2).flatMap((left) => matrices.map((right) => [...left, ...right]));
            }
            fixedCache.set(
                op,
                pool.map((fixed) => Object.freeze(fixed)),
            );
        }
        return fixedCache.get(op);
    }
    function chooseGoal(stock, level, previous, rng = Math.random, id = 1) {
        const pairs = [];
        for (let a = 1; a <= 9; a++) {
            for (let b = 1; b <= 9; b++) {
                if (stock[a] > 0 && stock[b] > Number(a === b)) pairs.push([a, b]);
            }
        }
        if (!pairs.length) return null;
        const candidates = [];
        function addQuestion(question) {
            const start = candidates.length;
            for (const [a, b] of pairs) {
                const target = calculate(question, a, b);
                if (!meaningful(question, a, b, target)) continue;
                candidates.push({
                    ...question,
                    target,
                    a,
                    b,
                });
            }
            return candidates.length > start;
        }
        for (const op of ops(level)) {
            if (op === 'log') {
                // Check all forms before waiting for stock; a random fixed base must
                // not hide another form that the player can already solve.
                addQuestion({ id, op, fixed: [], form: 'base-digit' });
                for (const base of [2, 3])
                    addQuestion({ id, op, fixed: [base], form: 'two-digit' });
            } else if (op === 'tan' || op === 'angleDot') {
                for (const c of op === 'tan' ? [2, 4] : [2, 3, 4])
                    addQuestion({ id, op, fixed: [c] });
            } else if (['dot', 'matvec', 'outer', 'matmul'].includes(op)) {
                if ((op === 'dot' || op === 'matvec') && !pairs.some(([a, b]) => a > 1 || b > 1))
                    continue;
                if (op === 'outer' && !pairs.some(([a, b]) => a > 1 && b > 1)) continue;
                const templates = fixedChoices(op);
                const start = Math.floor(rng() * templates.length);
                // Bounded fallback across all valid fixed forms. Never relax the
                // educational filter just because one random template is unusable.
                for (let i = 0; i < templates.length; i++) {
                    const fixed = templates[(start + i) % templates.length];
                    if (op === 'outer' || op === 'matmul') {
                        const count = op === 'outer' ? 4 : matmulPositions.length;
                        const last = previous?.op === op ? (previous.position ?? 0) : -1;
                        const positions = Array.from({ length: count }, (_, i) => i);
                        const available = positions.filter((position) => position !== last);
                        let added = false;
                        for (const position of available) {
                            if (addQuestion({ id, op, fixed, position })) added = true;
                        }
                        if (added) break;
                    } else if (addQuestion({ id, op, fixed })) break;
                }
            } else addQuestion({ id, op, fixed: [] });
        }
        if (!candidates.length) return null;
        const novel = candidates.filter(
            (q) =>
                q.op !== previous?.op ||
                q.target.key !== previous?.target?.key ||
                q.form !== previous?.form ||
                q.position !== previous?.position ||
                q.fixed.join('/') !== previous?.fixed?.join('/'),
        );
        const pool = novel.length ? novel : candidates;
        const selectedOps = [...new Set(pool.map((q) => q.op))];
        const selectedOp = selectedOps[Math.floor(rng() * selectedOps.length)];
        let sameOp = pool.filter((q) => q.op === selectedOp);
        if (selectedOp === 'outer' || selectedOp === 'matmul') {
            const positions = [...new Set(sameOp.map((q) => q.position))];
            const position = positions[Math.floor(rng() * positions.length)];
            sameOp = sameOp.filter((q) => q.position === position);
        }
        // Choose targets, not ordered input pairs. A frequently occurring solution
        // (including symmetric vectors) must not monopolize a lesson.
        const targets = [...new Set(sameOp.map((q) => q.target.key))];
        const key = targets[Math.floor(rng() * targets.length)];
        const solutions = sameOp.filter((q) => q.target.key === key);
        const q = solutions[Math.floor(rng() * solutions.length)];
        return { ...q, ast: makeAnswer(q, q.a, q.b) };
    }
    // A small expression tree for the editor. It is presentation-only, never graded as text.
    const slot = (index) => ({ slot: index });
    const grid = (rows) => ({ rows });
    function expression(q, inputs = [slot(0), slot(1)]) {
        const [a, b] = inputs;
        const [c, d, e, f] = q.fixed;
        switch (q.op) {
            case 'add':
            case 'sub':
            case 'mul':
            case 'div':
                return [a, symbols[q.op], b];
            case 'pow':
                return [a, { sup: b }];
            case 'root':
                return [{ root: { digits: [a, b] } }];
            case 'log':
                return q.form === 'two-digit'
                    ? ['log', { sub: c }, '(', { digits: [a, b] }, ')']
                    : ['log', { sub: a }, '(', b, ')'];
            case 'sin':
            case 'cos':
                return [a, '×', q.op + '(', '15° ×', b, ')'];
            case 'tan':
                return [c, '×', a, '× tan(', '15° ×', b, ')'];
            case 'norm':
                return ['‖', grid([[a], [b]]), '‖'];
            case 'dot':
                return [grid([[c], [d]]), '·', grid([[a], [b]])];
            case 'angleDot':
                return [a, '×', b, '× cos ' + c * 15 + '°'];
            case 'matvec':
                return [
                    grid([
                        [c, d],
                        [e, f],
                    ]),
                    '×',
                    grid([[a], [b]]),
                ];
            case 'outer': {
                const [left, right] = outerOperands(q, a, b);
                return [grid(left.map((n) => [n])), '×', grid([right])];
            }
            case 'matmul': {
                const [left, right] = matmulOperands(q, a, b);
                const first = grid([left.slice(0, 2), left.slice(2)]);
                const second = grid([right.slice(0, 2), right.slice(2)]);
                return [first, '×', second];
            }
            default:
                return [];
        }
    }
    const rules = {
        add: '두 수를 더해요.',
        sub: '왼쪽 수에서 오른쪽 수를 빼요.',
        mul: '두 수를 곱해요.',
        div: '왼쪽 수를 오른쪽 수로 나눠요.',
        pow: '밑·지수는 2 이상. 밑을 지수만큼 곱해요.',
        root: '두 칸은 십의 자리·일의 자리예요. 제곱 인수를 밖으로 꺼내요.',
        log: '밑은 2 또는 3. 몇 제곱이 진수가 될까요?',
        sin: '각도는 15° × 두 번째 숫자예요.',
        cos: '각도는 15° × 두 번째 숫자예요.',
        tan: '30°·60°의 탄젠트에 표시된 두 계수를 곱해요.',
        norm: '성분의 제곱을 더한 뒤 제곱근을 구해요.',
        dot: '같은 위치의 성분을 곱하고 더해요.',
        angleDot: '두 길이의 곱에 cos 값을 곱해요.',
        matvec: '각 행과 열벡터의 내적을 구해요.',
        outer: '열벡터 성분마다 행벡터를 곱해요.',
        matmul: '왼쪽 행과 오른쪽 열을 내적해요.',
    };
    const rule = (op) => rules[op] ?? '';
    function example(q) {
        if (!q) return '';
        const { a, b, op, fixed, target } = q;
        const [c, d] = fixed;
        switch (op) {
            case 'pow':
                return a + '의 ' + b + '제곱 = ' + target.text;
            case 'root': {
                const n = 10 * a + b;
                const [factor, , rad] = target.key.split('/').map(Number);
                return rad === 1
                    ? factor + ' × ' + factor + ' = ' + n + ', √' + n + ' = ' + target.text
                    : '√' + n + ' = √(' + factor * factor + ' × ' + rad + ') = ' + target.text;
            }
            case 'log':
                return q.form === 'two-digit'
                    ? c + '의 ' + target.text + '제곱 = ' + (10 * a + b)
                    : a + '의 ' + target.text + '제곱 = ' + b;
            case 'tan':
                return c + ' × ' + a + ' × tan ' + b * 15 + '° = ' + target.text;
            case 'sin':
            case 'cos':
                return (
                    '15° × ' +
                    b +
                    ' = ' +
                    b * 15 +
                    '°, ' +
                    op +
                    ' ' +
                    b * 15 +
                    '° = ' +
                    trig(op, 1, b).text
                );
            case 'norm':
                return '√(' + a + '² + ' + b + '²) = ' + target.text;
            case 'dot':
            case 'matvec':
                return c + ' × ' + a + ' + ' + d + ' × ' + b + ' = ' + (c * a + d * b);
            case 'angleDot':
                return a + ' × ' + b + ' × cos ' + c * 15 + '° = ' + target.text;
            case 'outer': {
                const [left, right] = outerOperands(q, a, b);
                return left[0] + ' × ' + right[0] + ' = ' + left[0] * right[0] + ' (첫 번째 칸)';
            }
            case 'matmul': {
                const [left, right] = matmulOperands(q, a, b);
                const [x, y] = left;
                const [p, , t] = right;
                return x + ' × ' + p + ' + ' + y + ' × ' + t + ' = ' + (x * p + y * t);
            }
            default:
                return a + ' ' + symbols[op] + ' ' + b + ' = ' + target.text;
        }
    }
    const use = (level, op) => uses[op] || (level === lastStage ? '배운 연산을 복습해요.' : '');
    const format = (q, ast) => {
        const [a, b] = ast.args.map((arg) => arg.key);
        if (q.op === 'root') return '√' + a + b + ' = ' + q.target.text;
        if (q.op === 'log') {
            const base = q.form === 'two-digit' ? q.fixed[0] : a;
            const argument = q.form === 'two-digit' ? a + b : b;
            return 'log_' + base + '(' + argument + ') = ' + q.target.text;
        }
        if (q.op === 'tan')
            return q.fixed[0] + ' × ' + a + ' × tan ' + Number(b) * 15 + '° = ' + q.target.text;
        return names[q.op] + ' ' + a + ', ' + b + ' = ' + q.target.text;
    };
    return Object.freeze({
        stages,
        firstStage,
        lastStage,
        legacyXpThresholds,
        symbol: symbols,
        stage,
        routes,
        ops,
        chooseGoal,
        makeAnswer,
        validAnswer,
        evaluateAnswer,
        calculate,
        meaningful,
        constraint,
        expression,
        use,
        rule,
        example,
        format,
    });
})();
