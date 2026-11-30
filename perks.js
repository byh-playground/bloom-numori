/* NUMORI collectible perks: pure match rules plus versioned local progress. */
globalThis.NumoriPerks = (() => {
    'use strict';
    const storageKey = 'numori-perks-v1';
    const maxEquipped = 2;
    const rewardChance = 0.4;
    const definitions = Object.freeze([
        Object.freeze({
            id: 'artisan',
            name: '연산 장인',
            detail: '연산자 2개 이상 사용 → 병력 +20%',
        }),
        Object.freeze({
            id: 'division',
            name: '나눗셈 전문가',
            detail: '2 이상의 수로 나누기 → 병력 2배',
        }),
        Object.freeze({
            id: 'clone',
            name: '물량 복사기',
            detail: '숫자 블록 4개 이상 → 다른 전선에 기본 병력 복제',
        }),
        Object.freeze({
            id: 'even',
            name: '짝수 애호가',
            detail: '숫자 블록이 모두 짝수 → 병력 +25%',
        }),
        Object.freeze({
            id: 'flank',
            name: '삼면 포위',
            detail: '3개 전선에 차례로 출격 → 세 번째 부대 +50%',
        }),
    ]);
    const ids = Object.freeze(definitions.map((perk) => perk.id));
    const known = (id) => ids.includes(id);
    const unique = (values) =>
        Array.isArray(values)
            ? [...new Set(values.filter((id) => typeof id === 'string' && known(id)))]
            : [];
    function normalize(raw = {}) {
        const unlocked = unique(raw?.unlocked);
        return {
            unlocked,
            equipped: unique(raw?.equipped)
                .filter((id) => unlocked.includes(id))
                .slice(0, maxEquipped),
            wins: Number.isSafeInteger(raw?.wins) ? Math.max(0, raw.wins) : 0,
            misses: Number.isSafeInteger(raw?.misses) ? Math.max(0, Math.min(raw.misses, 2)) : 0,
        };
    }
    function load(storage) {
        try {
            return normalize(JSON.parse(storage.getItem(storageKey) || '{}'));
        } catch {
            return normalize();
        }
    }
    function save(storage, profile) {
        try {
            storage.setItem(storageKey, JSON.stringify(normalize(profile)));
            return true;
        } catch {
            return false;
        }
    }
    function equip(profile, id) {
        const next = normalize(profile);
        if (!next.unlocked.includes(id)) return next;
        next.equipped = next.equipped.includes(id)
            ? next.equipped.filter((item) => item !== id)
            : next.equipped.length < maxEquipped
              ? [...next.equipped, id]
              : next.equipped;
        return next;
    }
    function recordWin(profile, roll = Math.random(), prizeRoll = Math.random()) {
        const next = normalize(profile);
        const firstWin = next.wins === 0;
        next.wins++;
        const available = ids.filter((id) => !next.unlocked.includes(id));
        if (!available.length) return { profile: next, rewarded: null, complete: true };
        const rewarded =
            firstWin || next.misses >= 2 || roll < rewardChance
                ? available[
                      Math.min(
                          available.length - 1,
                          Math.floor(Math.max(0, prizeRoll) * available.length),
                      )
                  ]
                : null;
        if (rewarded) {
            next.unlocked.push(rewarded);
            next.misses = 0;
            if (next.equipped.length < maxEquipped) next.equipped.push(rewarded);
        } else next.misses++;
        return { profile: next, rewarded, complete: false };
    }
    function meaningfulDivision(ast, math) {
        if (ast?.type !== 'op' || !Array.isArray(ast.args)) return false;
        if (ast.id === 'div') {
            const numerator = math.evaluate(ast.args[0]);
            const denominator = math.evaluate(ast.args[1]);
            if (
                numerator.ok &&
                denominator.ok &&
                numerator.value !== 0 &&
                numerator.value !== denominator.value &&
                Number.isInteger(denominator.value) &&
                Math.abs(denominator.value) >= 2
            )
                return true;
        }
        return ast.args.some((child) => meaningfulDivision(child, math));
    }
    function equationFacts(ast, cost, math) {
        const digits = math.numbers.filter((digit) => (cost[digit] || 0) > 0);
        const operators = ['add', 'sub', 'mul', 'div'].reduce((n, op) => n + (cost[op] || 0), 0);
        return {
            operators,
            digits: digits.reduce((n, digit) => n + cost[digit], 0),
            even: digits.length > 0 && digits.every((digit) => Number(digit) % 2 === 0),
            division: (cost.div || 0) > 0 && meaningfulDivision(ast, math),
        };
    }
    function flankReady(history, route) {
        return (
            ['upper', 'bridge', 'supply'].includes(route) &&
            history.length === 2 &&
            history[0] !== history[1] &&
            !history.includes(route)
        );
    }
    function nextRoutes(history, route) {
        if (flankReady(history, route)) return [];
        return [...history, route].slice(-2);
    }
    function bonuses(equipped, facts, flank) {
        const perks = unique(equipped),
            active = [];
        let percent = 0;
        if (perks.includes('artisan') && facts.operators >= 2) {
            percent += 0.2;
            active.push('artisan');
        }
        if (perks.includes('division') && facts.division) {
            percent += 1;
            active.push('division');
        }
        if (perks.includes('even') && facts.even) {
            percent += 0.25;
            active.push('even');
        }
        if (perks.includes('flank') && flank) {
            percent += 0.5;
            active.push('flank');
        }
        if (perks.includes('clone') && facts.digits >= 4) active.push('clone');
        return { percent, active, clone: active.includes('clone') };
    }
    function copyRoutes(route, count) {
        if (!count) return [];
        if (route === 'upper') return [{ route: 'supply', count }];
        if (route === 'supply') return [{ route: 'upper', count }];
        return [
            { route: 'upper', count: Math.ceil(count / 2) },
            { route: 'supply', count: Math.floor(count / 2) },
        ].filter((entry) => entry.count);
    }
    return Object.freeze({
        storageKey,
        definitions,
        maxEquipped,
        rewardChance,
        normalize,
        load,
        save,
        equip,
        recordWin,
        equationFacts,
        bonuses,
        flankReady,
        nextRoutes,
        copyRoutes,
        unique,
    });
})();
