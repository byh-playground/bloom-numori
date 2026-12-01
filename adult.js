/* Adult curriculum: fixed two-tile questions and exact, structured answers.
 * The economy owns inventory and deployment; this module only generates and grades questions. */
globalThis.NumoriAdult = (() => {
    'use strict';
    const STORAGE_KEY = 'numori.adult.xp.v1';
    const STAGE_XP = 5;
    const definitions = [
        ['add', '덧셈', '수량을 합치거나 여러 값을 누적할 때 사용해요.'],
        ['sub', '뺄셈', '두 값의 차이와 예측 오차를 계산할 때 사용해요.'],
        ['mul', '곱셈', '가중치나 비율을 적용할 때 사용해요.'],
        ['div', '나눗셈', '비율과 데이터의 크기를 조절할 때 사용해요.'],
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
    const stages = definitions.map(([id, name]) => ({ name, ops: [id] }));
    stages.push({ name: '종합 복습', ops: definitions.map(([id]) => id) });
    const xpThresholds = stages.map((_, i) => i * STAGE_XP);
    const normalizeXp = (xp) => (Number.isSafeInteger(xp) && xp >= 0 ? Math.min(xp, 999999) : 0);
    const levelForXp = (xp) => Math.min(stages.length, Math.floor(normalizeXp(xp) / STAGE_XP) + 1);
    const stage = (level) => stages[Math.max(0, Math.min(stages.length - 1, level - 1))];
    const routes = (level) =>
        level < 3 ? ['bridge'] : level < 6 ? ['bridge', 'upper'] : ['bridge', 'upper', 'supply'];
    const ops = (level) => stage(level).ops;
    function progress(xp) {
        const level = levelForXp(xp);
        return {
            level,
            current: normalizeXp(xp) - xpThresholds[level - 1],
            next: level === stages.length ? null : STAGE_XP,
        };
    }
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
            // Storage may be unavailable in private mode.
        }
    }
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
    function calculate(q, a, b) {
        if (![a, b].every((n) => Number.isInteger(n) && n >= 1 && n <= 9)) return null;
        const [c, d, e, f, g, h] = q.fixed;
        switch (q.op) {
            case 'add':
                return scalar(a + b);
            case 'sub':
                return a > b ? scalar(a - b) : null;
            case 'mul':
                return scalar(a * b);
            case 'div':
                return scalar(a, b);
            case 'pow':
                return a ** b <= 729 ? scalar(a ** b) : null;
            case 'root':
                return scalar(a, 1, b);
            case 'log':
                if (a < 2) return null;
                for (let power = 1; power <= 3; power++) {
                    if (a ** power === b) return scalar(power);
                }
                return null;
            case 'sin':
            case 'cos':
            case 'tan':
                return trig(q.op, a, b);
            case 'norm':
                return scalar(1, 1, a * a + b * b);
            case 'dot':
                return scalar(c * a + d * b);
            case 'angleDot':
                return trig('cos', a * b, c);
            case 'matvec':
                return matrix([[c * a + d * b], [e * a + f * b]]);
            case 'outer':
                return matrix([
                    [a * d, a * b],
                    [c * d, c * b],
                ]);
            case 'matmul':
                return matrix([
                    [a * e + c * g, a * f + c * h],
                    [d * e + b * g, d * f + b * h],
                ]);
            default:
                return null;
        }
    }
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
        return { result, cost, matched: result.key === q.target.key };
    }
    function chooseGoal(stock, level, previous, rng = Math.random, id = 1) {
        const candidates = [];
        for (const op of ops(level)) {
            const fixed = Array.from({ length: 6 }, () => 1 + Math.floor(rng() * 4));
            if (op === 'angleDot') fixed[0] = 2 + Math.floor(rng() * 3);
            if (op === 'dot' && fixed[0] === fixed[1]) fixed[1] = (fixed[1] % 4) + 1;
            const question = { id, op, fixed };
            for (let a = 1; a <= 9; a++) {
                for (let b = 1; b <= 9; b++) {
                    if (!(stock[a] > 0 && stock[b] > (a === b ? 1 : 0))) continue;
                    const target = calculate(question, a, b);
                    if (!target) continue;
                    const priority =
                        (op === 'log' && target.basis > 1) ||
                        (op === 'pow' && a > 1 && b > 1) ||
                        (op === 'norm' && !target.basisNote) ||
                        (op === 'root' && a > 1)
                            ? 1
                            : 0;
                    candidates.push({ ...question, target, a, b, priority });
                }
            }
        }
        if (!candidates.length) return null;
        const novel = candidates.filter(
            (q) => q.op !== previous?.op || q.target.key !== previous?.target?.key,
        );
        const pool = novel.length ? novel : candidates;
        const selectedOps = [...new Set(pool.map((q) => q.op))];
        const selectedOp = selectedOps[Math.floor(rng() * selectedOps.length)];
        const sameOp = pool.filter((q) => q.op === selectedOp);
        const priority = Math.max(...sameOp.map((q) => q.priority));
        const preferred = sameOp.filter((q) => q.priority === priority);
        const q = preferred[Math.floor(rng() * preferred.length)];
        return { ...q, ast: makeAnswer(q, q.a, q.b) };
    }
    // A small expression tree for the editor. It is presentation-only, never graded as text.
    const slot = (index) => ({ slot: index });
    const grid = (rows) => ({ rows });
    function expression(q, inputs = [slot(0), slot(1)]) {
        const [a, b] = inputs;
        const [c, d, e, f, g, h] = q.fixed;
        switch (q.op) {
            case 'add':
            case 'sub':
            case 'mul':
            case 'div':
                return [a, symbols[q.op], b];
            case 'pow':
                return [a, { sup: b }];
            case 'root':
                return [a, '×', { root: b }];
            case 'log':
                return ['log', { sub: a }, '(', b, ')'];
            case 'sin':
            case 'cos':
            case 'tan':
                return [a, '×', q.op + '(', '15° ×', b, ')'];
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
            case 'outer':
                return [grid([[a], [c]]), '×', grid([[d, b]])];
            case 'matmul':
                return [
                    grid([
                        [a, c],
                        [d, b],
                    ]),
                    '×',
                    grid([
                        [e, f],
                        [g, h],
                    ]),
                ];
            default:
                return [];
        }
    }
    const rules = {
        add: '두 수를 더해요.',
        sub: '왼쪽 수에서 오른쪽 수를 빼요.',
        mul: '두 수를 곱해요.',
        div: '왼쪽 수를 오른쪽 수로 나눠요.',
        pow: '밑을 지수만큼 곱해요.',
        root: '루트 안의 제곱 인수를 밖으로 꺼내요.',
        log: '밑의 몇 제곱이 진수가 될까요?',
        sin: '각도는 15° × 두 번째 숫자예요.',
        cos: '각도는 15° × 두 번째 숫자예요.',
        tan: '각도는 15° × 두 번째 숫자예요.',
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
        const [c, d, e, , g] = fixed;
        switch (op) {
            case 'pow':
                return a + '의 ' + b + '제곱 = ' + target.text;
            case 'root':
                return a + ' × √' + b + ' = ' + target.text;
            case 'log':
                return a + '의 ' + target.text + '제곱 = ' + b;
            case 'sin':
            case 'cos':
            case 'tan':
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
            case 'outer':
                return a + ' × ' + d + ' = ' + a * d + ' (첫 번째 칸)';
            case 'matmul':
                return a + ' × ' + e + ' + ' + c + ' × ' + g + ' = ' + (a * e + c * g);
            default:
                return a + ' ' + symbols[op] + ' ' + b + ' = ' + target.text;
        }
    }
    const use = (level, op) => uses[op] || (level === stages.length ? '배운 연산을 복습해요.' : '');
    const format = (q, ast) => {
        const [a, b] = ast.args.map((arg) => arg.key);
        return names[q.op] + ' ' + a + ', ' + b + ' = ' + q.target.text;
    };
    return Object.freeze({
        stages,
        xpThresholds,
        symbol: symbols,
        levelForXp,
        stage,
        routes,
        ops,
        progress,
        read,
        save,
        chooseGoal,
        makeAnswer,
        validAnswer,
        evaluateAnswer,
        calculate,
        expression,
        use,
        rule,
        example,
        format,
    });
})();
