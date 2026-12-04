(() => {
    'use strict';
    const FormulaModes = globalThis.NumoriFormulaModes;
    const TYPES = Object.keys(Battle.types);
    const ACTIONS = ['summon'];
    const MINE_KEYS = ['mineral', 'gas'];
    const BASIC = ['add', 'sub', 'mul', 'div'];
    const CONFIG = {
        armyLimit: Battle.settings.armyLimit,
        initialWorkersPerMine: 5,
        speed: 166,
        digMs: 2000,
        equalsCap: 5,
        equalsChargeMs: 7000,
        researchQuestionMs: 5000,
        researchFinalQuestionMs: 4000,
        researchStreak: 3,
        researchCost: Object.freeze({ digits: 10, operators: 5 }),
        mineSlots: { mineral: 6, gas: 6 },
        initial: { 2: 2, 3: 2, 4: 2, 5: 1, 8: 2, add: 2, sub: 1, mul: 2, div: 1, '=': 2 },
        troopMultiplier: 3,
        nearMultiplier: 2,
        baseBatch: Object.freeze({ archer: 8, shield: 5, charger: 10, spear: 8, thrower: 6 }),
        gasWeights: {
            '=': 2,
            add: 24.5,
            sub: 24.5,
            mul: 24.5,
            div: 24.5,
        },
        mineralWeights: Object.fromEntries(MathCore.numbers.map((digit) => [digit, 1])),
        ai: {
            easy: { cards: 2, cardSeconds: 0.54, recovery: 11.6, counterWeight: 0.15 },
            normal: {
                cards: 3,
                cardSeconds: 0.43,
                recovery: 6.8,
                counterWeight: 0.35,
            },
            hard: {
                cards: 4,
                cardSeconds: 0.35,
                recovery: 4.2,
                counterWeight: 0.65,
            },
        },
    };
    const HOLD_SLOTS = 2;
    const AI_SIDE = 1;
    const AI_REWARD_SCORE = 8;
    const waveCount = (counts, config) =>
        TYPES.reduce((sum, type) => sum + counts[type] / config.baseBatch[type], 0) +
        Battle.specialKeys.reduce(
            (sum, type) => sum + (2 * (counts[type] ?? 0)) / Battle.specialTypes[type].count,
            0,
        );
    const HAND_KEYS = [...MathCore.numbers, ...BASIC, '='];
    const AI_RECEIPT_SECONDS = 1.8;
    const FIXED_FORMULA_ERROR = '선택한 모드의 연산자로 숫자 두 개를 계산하세요.';
    // Campaign pacing is calibrated per operation, not by monotonically increasing level.
    // Entries are [expected seconds per correct formula, baseline waves per minute].
    const LEARNING_PACING = Object.freeze(
        [
            [5, 1.8], // 1: addition
            [6, 1.5], // 2: subtraction
            [6, 1.8], // 3: add/subtract
            [7, 1.7], // 4: multiplication
            [8, 1.5], // 5: division
            [8, 1.5], // 6: multiply/divide
            [8, 1.5], // 7: arithmetic review
            [10, 1.5], // 8: free-form arithmetic
            [10, 1.2], // 9: powers
            [12, 1.0], // 10: roots
            [10, 1.2], // 11: logarithms
            [12, 1.0], // 12: sine
            [12, 1.0], // 13: cosine
            [14, 0.9], // 14: tangent
            [14, 0.9], // 15: vector length
            [15, 0.8], // 16: component dot product
            [16, 0.8], // 17: angle dot product
            [18, 0.7], // 18: matrix-vector
            [14, 0.9], // 19: outer product
            [20, 0.6], // 20: matrix multiplication
            [18, 0.8], // 21: advanced review
        ].map((entry) => Object.freeze(entry)),
    );
    const LEARNING_AI = Object.freeze({
        warmupSeconds: 15,
        playerFactor: 0.65,
        windowSeconds: 60,
        intervalVariation: 0.2,
        cardSeconds: 0.2,
        holdSeconds: 0.25,
    });

    function seeded(seed) {
        const rng = new NumoriGameKit.SeededPRNG(seed >>> 0);
        return () => rng.nextUint32() / 4294967296;
    }

    function weighted(weights, rng) {
        const entries = Object.entries(weights);
        let roll = rng() * entries.reduce((sum, entry) => sum + entry[1], 0);
        for (const [key, weight] of entries) {
            roll -= weight;
            if (roll < 0) return key;
        }
        return entries.at(-1)[0];
    }
    function stats() {
        return {
            produced: 0,
            maxArmy: 0,
            byType: Object.fromEntries(Object.keys(Battle.allTypes).map((t) => [t, 0])),
            combinations: 0,
            hits: 0,
            maxValue: 0,
            maxBatch: 0,
            waste: 0,
            operators: {},
            spent: {},
            gathered: {},
            deliveries: 0,
            byRoute: { upper: 0, bridge: 0, supply: 0 },
            byRouteWaves: { upper: 0, bridge: 0, supply: 0 },
            lastDelivery: null,
            lastSupply: {},
            firstProduction: null,
            firstRoute: null,
            comboPeak: 0,
            eliteWaves: 0,
            overclockWaves: 0,
            heldWaves: 0,
        };
    }
    function increment(bag, key, n = 1) {
        bag[key] = (bag[key] || 0) + n;
    }

    // A miss breaks the streak. Bonuses expire and never modify the arithmetic result.
    function recordAccuracy(side, matched, now) {
        side.accuracy = matched ? side.accuracy + 1 : 0;
        side.stats.comboPeak = Math.max(side.stats.comboPeak, side.accuracy);
        if (side.accuracy === 2) side.boostUntil = now + 8;
        if (side.accuracy >= 3) {
            side.eliteReady = true;
            side.accuracy = 0;
        }
    }
    function waveBonus(side, type, now, held) {
        const elite = side.eliteReady;
        const overclock = held && side.lastHeldType === type && now - side.lastHeldAt <= 5;
        side.eliteReady = false;
        side.lastHeldType = held ? type : null;
        side.lastHeldAt = held ? now : -Infinity;
        if (elite) side.stats.eliteWaves++;
        if (overclock) side.stats.overclockWaves++;
        return { elite, overclock };
    }

    const unitReasons = {
        spear: '10의 배수',
        charger: '두 자리 이상 완전제곱수',
        thrower: '두 자리 이상 소수(Prime)',
        shield: '3의 배수',
        archer: '나머지 자연수',
    };
    const integerTypes = new Map();
    function modularPower(base, exponent, modulus) {
        let value = 1n;
        for (; exponent > 0n; exponent >>= 1n) {
            if (exponent & 1n) value = (value * base) % modulus;
            base = (base * base) % modulus;
        }
        return value;
    }
    function prime(n) {
        if (n < 2) return false;
        for (const p of [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37]) {
            if (n % p === 0) return n === p;
        }
        if (n < 1000000) {
            for (let d = 41; d * d <= n; d += 2) if (n % d === 0) return false;
            return true;
        }
        // These seven Miller–Rabin witnesses are deterministic below 2^64.
        const modulus = BigInt(n);
        let d = modulus - 1n,
            powers = 0;
        while (!(d & 1n)) {
            d >>= 1n;
            powers++;
        }
        for (const witness of [2n, 325n, 9375n, 28178n, 450775n, 9780504n, 1795265022n]) {
            const base = witness % modulus;
            if (base === 0n) continue;
            let x = modularPower(base, d, modulus);
            if (x === 1n || x === modulus - 1n) continue;
            for (let i = 1; i < powers && x !== modulus - 1n; i++) x = (x * x) % modulus;
            if (x !== modulus - 1n) return false;
        }
        return true;
    }
    function positiveInteger(result) {
        return (
            result.ok &&
            result.value > 0 &&
            Number.isSafeInteger(result.value) &&
            MathCore.matches(result, result.value)
        );
    }
    function classifyBasis(n) {
        if (integerTypes.has(n)) return integerTypes.get(n);
        const root = Math.floor(Math.sqrt(n));
        const type =
            n >= 16 && root * root === n
                ? 'charger'
                : n >= 11 && prime(n)
                  ? 'thrower'
                  : n % 10 === 0
                    ? 'spear'
                    : n % 3 === 0
                      ? 'shield'
                      : 'archer';
        if (integerTypes.size >= 1024) integerTypes.clear();
        integerTypes.set(n, type);
        return type;
    }
    function classify(result) {
        if (!positiveInteger(result)) return null;
        const unitType = classifyBasis(result.value);
        return { unitType, unitReason: unitReasons[unitType] };
    }
    function summonRange(goal) {
        if (!Number.isSafeInteger(goal) || goal < 1) return null;
        return { min: Math.max(1, goal - 2), max: Math.min(Number.MAX_SAFE_INTEGER, goal + 2) };
    }
    function troopPlan(result, classification, goal, range, config) {
        const plan = { ...classification, matched: false, raw: 0 };
        if (!range || result.value < range.min || result.value > range.max) return plan;
        const difference = Math.abs(result.value - goal);
        plan.matched = difference === 0;
        const multiplier = plan.matched
            ? config.troopMultiplier
            : difference === 1
              ? config.nearMultiplier
              : 1;
        plan.raw = config.baseBatch[classification.unitType] * multiplier;
        return plan;
    }

    const availableInventory = (bag, reserved) =>
        Object.fromEntries(Object.entries(bag).map(([key, n]) => [key, n - (reserved[key] || 0)]));

    // Iterate small grids completely. A seeded start and coprime stride samples larger grids
    // without replacement, bounded by the evaluation budget per operation depth.
    function* sampleIndices(size, budget, rng) {
        if (!size) return;
        let index = Math.floor(rng() * size),
            stride = Math.floor(rng() * size) || 1;
        for (;;) {
            let a = size,
                b = stride;
            while (b) [a, b] = [b, a % b];
            if (a === 1) break;
            stride++;
        }
        for (let i = 0; i < Math.min(size, budget); i++) {
            yield index;
            index = (index + stride) % size;
        }
    }
    function* basicCandidates(stock, rng, budget) {
        const M = globalThis.MathCore;
        const leaves = M.numbers
            .filter((k) => stock[k] > 0)
            .map((key) => {
                const ast = M.num(key);
                return { ast, r: M.evaluate(ast), key, depth: 0 };
            });
        const ops = BASIC.filter((op) => stock[op] > 0);
        yield* leaves;
        let previous = leaves;
        for (let depth = 1; depth <= 2; depth++) {
            const next = [],
                orders = depth === 1 ? 1 : 2;
            for (let index of sampleIndices(
                previous.length * leaves.length * ops.length * orders,
                budget,
                rng,
            )) {
                const swap = index % orders;
                index = Math.floor(index / orders);
                const op = ops[index % ops.length];
                index = Math.floor(index / ops.length);
                const leaf = leaves[index % leaves.length],
                    branch = previous[Math.floor(index / leaves.length)];
                if (
                    stock[leaf.key] < 1 + (branch.r.cost[leaf.key] || 0) ||
                    stock[op] < 1 + (branch.r.cost[op] || 0)
                )
                    continue;
                const ast = swap ? M.op(op, leaf.ast, branch.ast) : M.op(op, branch.ast, leaf.ast);
                const r = M.evaluate(ast);
                if (!r.ok) continue;
                const candidate = { ast, r, depth };
                if (depth === 1) next.push(candidate);
                yield candidate;
            }
            previous = next;
        }
    }

    // Three-digit goals must have a recognizable mental-arithmetic shortcut
    // using the actual three stocked digits, not just an arbitrary factorization.
    function largeGoalPattern(ast, target) {
        if (target < 100 || target > 999 || ast?.id !== 'mul') return null;
        const branch = ast.args.find((node) => node?.type === 'op');
        const leaf = ast.args.find((node) => node?.type === 'num');
        if (branch?.id !== 'mul' || !leaf || !branch.args.every((node) => node?.type === 'num'))
            return null;
        const digits = [...branch.args, leaf];
        const M = MathCore;
        const pairs = [
            [0, 1, 2],
            [0, 2, 1],
            [1, 2, 0],
        ];
        const grouped = (i, j, k, clue) => ({
            ast: M.op('mul', M.op('mul', digits[i], digits[j]), digits[k]),
            clue,
        });
        for (const [i, j, k] of pairs) {
            const product = Number(digits[i].key) * Number(digits[j].key);
            if (product % 10 === 0)
                return grouped(i, j, k, '10의 배수를 먼저 만든 뒤 곱해 보세요.');
            if (product === 25) return grouped(i, j, k, '25를 먼저 만든 뒤 곱해 보세요.');
        }
        // Familiar squares through 20²: a repeated digit squared, times 4 or 9.
        if (Number.isInteger(Math.sqrt(target)) && target <= 20 ** 2) {
            for (const [i, j, k] of pairs) {
                if (digits[i].key === digits[j].key && ['4', '9'].includes(digits[k].key))
                    return grouped(i, j, k, '제곱수예요. 같은 숫자 두 개를 먼저 곱해 보세요.');
            }
        }
        return null;
    }

    class Economy {
        #formulaPreset = null;
        #reviewCache = [null, null];
        #aiView = null;
        #aiDraft = null;
        #lastAIInput = '';
        #lastAILaunch = -Infinity;
        #learningLaunchTimes = [];
        #learningAiCredit = 0;
        #learningAiThreshold = 1;
        #learningAiRandom;

        constructor({
            seed = 1,
            difficulty = 'normal',
            battle,
            config = {},
            reservations = () => ({}),
            computerOpponent = true,
            perks = [],
            kidsMode = false,
            learningStage = 1,
            researchPractice = false,
            formulaMode = FormulaModes.defaultId,
        }) {
            const mode = FormulaModes.get(formulaMode);
            if (!mode || (kidsMode && mode.operator))
                throw new RangeError('유효하지 않은 수식 모드');
            if (mode.operator) this.#formulaPreset = mode;
            const allowedWeights = (overrides, defaults) => {
                const entries = Object.entries(overrides ?? {}).filter(
                    ([key, value]) =>
                        Object.hasOwn(defaults, key) && Number.isFinite(value) && value > 0,
                );
                return entries.length ? Object.fromEntries(entries) : defaults;
            };
            const initial = Object.fromEntries(
                Object.entries(
                    config.initial ?? (kidsMode ? { ...CONFIG.initial, '=': 4 } : CONFIG.initial),
                ).filter(
                    ([key, count]) =>
                        Number.isSafeInteger(count) &&
                        count >= 0 &&
                        (MathCore.numbers.includes(key) || key === '=' || BASIC.includes(key)),
                ),
            );
            this.config = Object.freeze({
                ...CONFIG,
                ...config,
                initial,
                armyLimit: CONFIG.armyLimit,
                mineralWeights: allowedWeights(config.mineralWeights, CONFIG.mineralWeights),
                gasWeights: allowedWeights(
                    config.gasWeights,
                    kidsMode ? { '=': 40, add: 15, sub: 15, mul: 15, div: 15 } : CONFIG.gasWeights,
                ),
            });
            this.learningMode = !!kidsMode;
            this.strategyEnabled = !this.learningMode;
            this.researchPractice = !!researchPractice && this.strategyEnabled && computerOpponent;
            this.researchSeed = seed >>> 0;
            this.curriculum = kidsMode === 'adult' ? globalThis.NumoriAdult : globalThis.NumoriKids;
            const lesson = this.learningMode ? this.curriculum.stage(learningStage) : null;
            if (
                this.learningMode &&
                (!Number.isInteger(learningStage) ||
                    !lesson ||
                    globalThis.NumoriLearningProgress.stage(learningStage)?.mode !==
                        (kidsMode === 'adult' ? 'adult' : 'kids'))
            )
                throw new RangeError('유효하지 않은 학습 스테이지');
            this.freeCampaign = !!lesson?.free;
            this.kidsMode = this.learningMode && !this.freeCampaign;
            this.adultMode = kidsMode === 'adult' && !this.freeCampaign;
            this.nextId = 1;
            this.battle = battle;
            this.rng = seeded(seed);
            this.reservations = reservations;
            this.difficulty = difficulty in this.config.ai ? difficulty : 'normal';
            this.computerOpponent = computerOpponent;
            this.activePerks =
                computerOpponent && globalThis.NumoriPerks
                    ? NumoriPerks.unique(perks).slice(0, NumoriPerks.maxEquipped)
                    : [];
            this.routeHistory = [[], []];
            this.ai = this.learningMode ? this.config.ai.easy : this.config.ai[this.difficulty];
            this.time = 0;
            this.bases = battle.bases;
            this.mines = this.bases.map((base, side) => {
                const sign = side ? -1 : 1;
                return {
                    mineral: { x: base.x - sign * 148, y: base.y - 110 },
                    gas: { x: base.x + sign * 150, y: base.y + 110 },
                };
            });
            this.supplyRandom = this.bases.map(() =>
                Object.fromEntries(
                    MINE_KEYS.map((name, i) => [
                        name,
                        seeded((seed >>> 0) ^ Math.imul(i + 1, 0x9e3779b9)),
                    ]),
                ),
            );
            this.sides = this.bases.map((_, side) => ({
                inventory:
                    side === 0 && this.kidsMode
                        ? { ...this.config.initial, add: 8, sub: 8, mul: 8, div: 8, '=': 8 }
                        : { ...this.config.initial },
                workers: [],
                targets: {},
                summonWitness: null,
                held: [],
                combinationSerial: 0,
                pendingCombinations: [],
                equalsNextMs: this.config.equalsChargeMs,
                researchAttempt: 0,
                research: null,
                researchResult: null,
                researchNextMs: 0,
                accuracy: 0,
                eliteReady: false,
                boostUntil: 0,
                lastHeldType: null,
                lastHeldAt: -Infinity,
                stats: stats(),
            }));
            if (this.strategyEnabled) {
                for (const side of this.sides) this.#changeEquals(side, 0);
            }
            this.battle.reservedPopulation = (side) =>
                this.sides[side].held.reduce((sum, order) => sum + order.raw, 0) +
                this.sides[side].pendingCombinations.reduce(
                    (sum, order) => sum + order.wave.actual,
                    0,
                );
            if (this.learningMode) {
                this.sides[0].kidStage = learningStage;
                this.sides[0].kidOp = null;
                this.#learningAiRandom = seeded((seed >>> 0) ^ 0x85ebca6b);
                this.#learningAiThreshold = this.#nextLearningThreshold();
            }
            this.sides.forEach((_, side) => {
                for (const mine of ['mineral', 'gas']) {
                    for (let i = 0; i < this.config.initialWorkersPerMine; i++)
                        this.#startingWorker(side, mine, i * 400);
                }
                this.refreshTarget(side, {});
            });
            if (computerOpponent) this.#waitAI('opening');
        }
        get formulaMode() {
            return this.#formulaPreset?.id ?? FormulaModes.defaultId;
        }
        get aiWork() {
            return this.#aiView;
        }
        get learningTempo() {
            if (!this.learningMode) return null;
            const stage = this.sides[0].kidStage;
            const [referenceSeconds, baseline] = LEARNING_PACING[stage - 1];
            const window = LEARNING_AI.windowSeconds;
            const warmup = LEARNING_AI.warmupSeconds;
            const cutoff = this.time - window;
            const recent = this.#learningLaunchTimes.filter((time) => time > cutoff).length;
            const firstProduction = this.sides[0].stats.firstProduction;
            const elapsed = Math.max(0, this.time - (firstProduction ?? this.time));
            // A 15-second reference sample fades over the first active minute.
            // After that, only actual correct completions in the rolling window count.
            // Keep pre-deployment preparation in the sample, but do not start AI early.
            const prior =
                elapsed < window ? (warmup / referenceSeconds) * (1 - elapsed / window) : 0;
            const observedPerMinute = (recent * 60) / window;
            const playerPerMinute = ((recent + prior) * 60) / Math.min(window, elapsed + warmup);
            return {
                baseline,
                referenceSeconds,
                observedPerMinute,
                playerPerMinute,
                targetPerMinute: baseline + LEARNING_AI.playerFactor * playerPerMinute,
                credit: this.#learningAiCredit,
                intervalScale: this.#learningAiThreshold,
            };
        }
        #nextLearningThreshold() {
            const variation = LEARNING_AI.intervalVariation;
            return 1 - variation + 2 * variation * this.#learningAiRandom();
        }
        #updateLearningTempo(dt) {
            const cutoff = this.time - LEARNING_AI.windowSeconds;
            while (this.#learningLaunchTimes.length && this.#learningLaunchTimes[0] <= cutoff)
                this.#learningLaunchTimes.shift();
            if (this.sides[0].stats.firstProduction === null) return;
            // Retain time accumulated during the visible AI draft, but never bank a backlog
            // of waves while resources or population capacity are unavailable.
            this.#learningAiCredit = Math.min(
                this.#learningAiThreshold + (this.#aiDraft ? 1 : 0),
                this.#learningAiCredit + (this.learningTempo.targetPerMinute * dt) / 60,
            );
        }
        allocation(side) {
            const result = { mineral: 0, gas: 0, idle: 0 };
            for (const w of this.sides[side].workers) result[w.assigned || 'idle']++;
            return result;
        }
        accessible(side, mine) {
            return MINE_KEYS.includes(mine);
        }
        assign(side, mine, delta) {
            if (this.battle.winner !== -1 || !MINE_KEYS.includes(mine) || ![1, -1].includes(delta))
                return false;
            const workers = this.sides[side].workers;
            if (
                delta > 0 &&
                (!this.accessible(side, mine) ||
                    this.allocation(side)[mine] >= this.config.mineSlots[mine])
            )
                return false;
            const worker = workers.find((w) => w.assigned === (delta > 0 ? null : mine));
            if (!worker) return false;
            worker.assigned = delta > 0 ? mine : null;
            return true;
        }
        #startingWorker(team, assigned, waitMs) {
            const base = this.bases[team],
                id = this.nextId++;
            const offset = ((id * 17) % 47) - 23;
            this.sides[team].workers.push({
                id,
                team,
                assigned,
                trip: null,
                walkDistance: 0,
                x: base.x + offset,
                y: base.y + 20,
                offset,
                phase: 'idle',
                cargo: null,
                cargoCount: 0,
                cargoTokens: [],
                waitMs,
            });
        }
        // Return the travel time needed to reach the endpoint. The caller carries
        // any unused part of this tick into digging or the return trip.
        move(w, target, budgetMs) {
            const x = target.x + w.offset,
                y = target.y + 15 + w.offset * 0.25;
            const dx = x - w.x,
                dy = y - w.y,
                distance = Math.hypot(dx, dy),
                speed = this.config.speed * (this.time < this.sides[w.team].boostUntil ? 1.1 : 1),
                travelMs = (distance / speed) * 1000,
                step = Math.min(distance, (speed * budgetMs) / 1000);
            w.walkDistance += step;
            if (travelMs <= budgetMs) {
                w.x = x;
                w.y = y;
            } else {
                w.x += (dx * step) / distance;
                w.y += (dy * step) / distance;
            }
            return travelMs;
        }
        updateWorker(w, dt) {
            const s = this.sides[w.team],
                base = this.bases[w.team];
            if (w.assigned && !this.accessible(w.team, w.assigned)) w.assigned = null;
            if ((w.phase === 'out' || w.phase === 'dig') && w.assigned !== w.trip) w.phase = 'back';
            let remainingMs = dt * 1000;
            // These are task-boundary transitions, not extra economy/AI ticks.
            // Travel can end between ticks, so its geometric remainder is retained.
            while (remainingMs > 0) {
                if (w.phase === 'idle') {
                    const waitedMs = Math.min(remainingMs, w.waitMs);
                    w.waitMs -= waitedMs;
                    remainingMs -= waitedMs;
                    if (!w.assigned || w.waitMs > 0) return;
                    w.trip = w.assigned;
                    w.phase = 'out';
                } else if (w.phase === 'out') {
                    const travelMs = this.move(w, this.mines[w.team][w.trip], remainingMs);
                    if (travelMs > remainingMs) return;
                    remainingMs -= travelMs;
                    w.phase = 'dig';
                    w.waitMs = this.config.digMs * (this.time < s.boostUntil ? 0.9 : 1);
                } else if (w.phase === 'dig') {
                    const waitedMs = Math.min(remainingMs, w.waitMs);
                    w.waitMs -= waitedMs;
                    remainingMs -= waitedMs;
                    if (w.waitMs > 0) return;
                    const gas = w.trip === 'gas';
                    w.cargoCount = 1;
                    const weights = gas ? this.config.gasWeights : this.config.mineralWeights;
                    w.cargoTokens = Array.from({ length: w.cargoCount }, () =>
                        weighted(weights, this.supplyRandom[w.team][w.trip]),
                    );
                    w.cargo = w.cargoTokens[0];
                    w.phase = 'back';
                } else {
                    const travelMs = this.move(w, base, remainingMs);
                    if (travelMs > remainingMs) return;
                    remainingMs -= travelMs;
                    if (w.cargo !== null) {
                        for (const token of w.cargoTokens) {
                            if (token === '=' && this.strategyEnabled) this.#changeEquals(s, 1);
                            else increment(s.inventory, token);
                            increment(s.stats.gathered, token);
                        }
                        s.stats.deliveries++;
                        const event = {
                            token: w.cargo,
                            time: this.time,
                            mine: w.trip,
                            worker: w.id,
                            count: w.cargoCount,
                        };
                        s.stats.lastDelivery = event;
                        s.stats.lastSupply[w.trip] = event;
                        if (s.targets.summon === null)
                            this.refreshTarget(w.team, this.reservations(w.team));
                    }
                    w.cargo = null;
                    w.cargoCount = 0;
                    w.cargoTokens = [];
                    w.trip = null;
                    w.phase = 'idle';
                    w.waitMs = 0;
                }
            }
        }
        refreshTarget(side, reserved = {}) {
            const s = this.sides[side];
            if (this.adultMode && side === 0) {
                s.inventory['='] = Math.max(s.inventory['='] || 0, 8);
                const id = (s.adultQuestionId || 0) + 1;
                const choice = this.curriculum.chooseGoal(
                    availableInventory(s.inventory, reserved),
                    s.kidStage,
                    s.adultQuestion,
                    this.rng,
                    id,
                );
                if (choice) s.adultQuestionId = id;
                s.adultQuestion = choice;
                s.summonWitness = choice?.ast ?? null;
                s.kidOp = choice?.op ?? null;
                // The numeric target is the battle's unit-type basis, not the math answer.
                s.targets.summon = choice?.target.basis ?? null;
                return;
            }
            if (this.kidsMode && side === 0) {
                // Symbols/equal signs are not the challenge in Kids: the two
                // available digit tiles still have real stock and are consumed.
                for (const key of [...this.curriculum.ops(s.kidStage), '='])
                    s.inventory[key] = Math.max(s.inventory[key] || 0, 8);
                const choice = this.curriculum.chooseGoal(
                    availableInventory(s.inventory, reserved),
                    s.kidStage,
                    { target: s.targets.summon, op: s.kidOp },
                    this.rng,
                    s.stats.hits < 3,
                );
                s.summonWitness = choice?.ast ?? null;
                s.kidOp = choice?.op ?? null;
                s.targets.summon = choice?.target ?? null;
                return;
            }
            const stock = availableInventory(s.inventory, reserved);
            const previous = s.targets.summon;
            if (this.#formulaPreset) {
                const goals = FormulaModes.goals(this.#formulaPreset, stock);
                const alternatives = goals.filter(({ target }) => target !== previous);
                const pool = alternatives.length ? alternatives : goals;
                const choice = pool.length ? pool[Math.floor(this.rng() * pool.length)] : null;
                s.targets.summon = choice?.target ?? null;
                s.summonWitness = choice?.witness ?? null;
                return;
            }
            let best = null,
                rank = -1,
                ties = 0;
            // Finish sampling before the tie-break draws from the same match RNG.
            const requireCalculation = this.freeCampaign && side === 0;
            const readable = (option) => {
                if (!positiveInteger(option.r) || (requireCalculation && option.r.value < 12))
                    return null;
                if (option.r.value < 100) return option;
                const pattern = largeGoalPattern(option.ast, option.r.value);
                return pattern ? { ...option, ast: pattern.ast } : null;
            };
            let candidates = [...basicCandidates(stock, this.rng, 96)]
                .map(readable)
                .filter(Boolean);
            if (requireCalculation && !candidates.length) {
                // Find any real stocked solution before asking the player to wait.
                candidates = [...basicCandidates(stock, () => 0, Infinity)]
                    .map(readable)
                    .filter(Boolean);
            }
            for (const option of candidates) {
                const { r, depth } = option;
                const value = r.value;
                const held = stock[String(value)] > 0 || depth === 0;
                const score =
                    (value !== previous ? 64 : 0) +
                    (depth > 0 ? 8 : 0) +
                    (!held ? 4 : 0) +
                    (value >= 10 ? 2 : 0);
                if (score > rank) {
                    best = option;
                    rank = score;
                    ties = 1;
                } else if (score === rank && this.rng() < 1 / ++ties) best = option;
            }
            s.summonWitness = best?.ast ?? null;
            s.targets.summon = best?.r.value ?? null;
        }
        summonHint(side, reserved = {}) {
            const { inventory, targets, summonWitness } = this.sides[side];
            const goal = targets.summon;
            if (!summonRange(goal)) return null;

            const math = globalThis.MathCore;
            const stock = availableInventory(inventory, reserved);
            const witness = summonWitness && math.evaluate(summonWitness);
            if (
                math.matches(witness, goal) &&
                (!this.#formulaPreset ||
                    FormulaModes.accepts(this.#formulaPreset, summonWitness)) &&
                Object.entries(witness.cost).every(([key, n]) => stock[key] >= n)
            )
                return summonWitness;

            if (this.#formulaPreset) {
                for (const { ast, r } of FormulaModes.pairs(this.#formulaPreset, stock))
                    if (math.matches(r, goal)) return ast;
                return null;
            }
            // At most three digit blocks and two operators. A fixed traversal keeps hints off the match RNG.
            let fallback = null;
            for (const { ast, r } of basicCandidates(stock, () => 0, Infinity)) {
                if (r.value !== goal || !math.matches(r, goal)) continue;
                if (goal < 100) return ast;
                const pattern = largeGoalPattern(ast, goal);
                if (pattern) return pattern.ast;
                fallback ??= ast;
            }
            return fallback;
        }
        // Read-only feedback after an exact answer. Search the shortest stocked
        // solution within the same three-digit-block limit as goal generation.
        summonReview(side, result, reserved = {}) {
            if (this.#formulaPreset) return null;
            const s = this.sides[side];
            const goal = s.targets.summon;
            const M = MathCore;
            if (!M.matches(result, goal)) return null;
            const stock = availableInventory(s.inventory, reserved);
            const keys = [...M.numbers, ...BASIC];
            const signature = [
                goal,
                ...keys.map((key) => Math.min(3, Math.max(0, stock[key] || 0))),
            ].join('/');
            const previous = this.#reviewCache[side];
            if (previous?.signature === signature && previous.witness === s.summonWitness)
                return previous.ast;
            const count = (value) => Object.values(value.cost).reduce((sum, n) => sum + n, 0);
            const witness = s.summonWitness && M.evaluate(s.summonWitness);
            const usable =
                M.matches(witness, goal) &&
                Object.entries(witness.cost).every(([key, n]) => (stock[key] || 0) >= n);
            const best = globalThis.NumoriAISolver.solve(stock, goal, { cards: 3 }, (_, value) =>
                M.matches(value, goal) ? -count(value) : -Infinity,
            );
            const ast =
                usable && (!best || count(witness) <= count(best.result))
                    ? s.summonWitness
                    : (best?.ast ?? null);
            this.#reviewCache[side] = { signature, witness: s.summonWitness, ast };
            return ast;
        }
        preview(
            side,
            type,
            ast,
            reserved = {},
            route = 'bridge',
            forHold = false,
            unitType = null,
        ) {
            const M = globalThis.MathCore,
                s = this.sides[side];
            const adult = this.adultMode && side === 0;
            const answer = adult ? this.curriculum.evaluateAnswer(s.adultQuestion, ast) : null;
            const result = adult
                    ? answer
                        ? { ok: true, value: answer.result.basis, cost: answer.cost }
                        : { ok: false, error: '숫자 두 개로 식을 완성하세요.', cost: {} }
                    : M.evaluate(ast),
                target = s.targets[type] ?? null,
                room =
                    this.config.armyLimit -
                    this.battle.count(side) -
                    this.battle.reservedPopulation(side);
            const combination = this.strategyEnabled && !forHold && s.held.length === 1;
            const preview = {
                combination,
                ok: false,
                reason: '',
                value: result.value,
                target,
                matched: false,
                unitType: null,
                unitReason: '',
                raw: 0,
                actual: 0,
                waste: 0,
                cost: result.cost || {},
                baseRaw: 0,
                primaryRaw: 0,
                copyRaw: 0,
                primaryActual: 0,
                copyActual: 0,
                bonuses: [],
            };
            const fail = (reason) => ({ ...preview, reason });
            if (this.battle.winner === 0 || this.battle.winner === 1)
                return fail('종료된 전투입니다.');
            if (!reserved || Object.values(reserved).some((n) => !Number.isSafeInteger(n) || n < 0))
                return fail('자원 예약을 확인하세요.');
            if (!result.ok) return fail(result.error || '식을 완성하세요.');
            if (!ACTIONS.includes(type)) return fail('출격 대상을 선택하세요.');
            if (s.research) return fail('연구 진행 중에는 출격 수식을 제출할 수 없어요.');
            if (this.#formulaPreset && !FormulaModes.accepts(this.#formulaPreset, ast))
                return fail(FIXED_FORMULA_ERROR);
            if (!Object.hasOwn(this.battle.layout.routes, route))
                return fail('이 스테이지에 존재하지 않는 전선이에요.');
            if (this.kidsMode && side === 0) {
                if (adult) {
                    if (!answer.matched)
                        return fail(
                            answer.mathMatched
                                ? this.curriculum.constraint(s.adultQuestion)
                                : '목표와 결과를 정확히 맞혀야 출격해요.',
                        );
                    preview.equation = this.curriculum.format(s.adultQuestion, ast);
                } else if (!this.curriculum.isTwoDigits(ast, s.kidOp)) {
                    if (
                        ast?.id === s.kidOp &&
                        ['mul', 'div'].includes(s.kidOp) &&
                        ast.args?.length === 2 &&
                        ast.args.every((arg) => arg?.type === 'num')
                    )
                        return fail(this.curriculum.constraint(s.kidOp));
                    return fail('숫자 두 개로 목표를 만들어봐요.');
                }
            }
            if (unitType !== null && (!this.strategyEnabled || !TYPES.includes(unitType)))
                return fail('소환할 병종을 확인하세요.');
            const chosen = unitType ?? 'archer';
            const classification =
                this.strategyEnabled && positiveInteger(result)
                    ? { unitType: chosen, unitReason: Battle.types[chosen].role || '선택한 병종' }
                    : adult
                      ? {
                            unitType: classifyBasis(result.value),
                            unitReason: unitReasons[classifyBasis(result.value)],
                        }
                      : classify(result);
            if (!classification) return fail('1 이상의 자연수로 만드세요.');
            const range = summonRange(target);
            Object.assign(preview, troopPlan(result, classification, target, range, this.config));
            if (!range) return fail('일꾼이 자원을 가져오면 출격 목표가 정해져요.');
            if (this.kidsMode && side === 0 && !preview.matched)
                return fail('목표 숫자를 정확히 맞혀야 출격해요.');
            if (!preview.raw)
                return fail(`출격하려면 ${range.min}~${range.max} 사이의 자연수를 만드세요.`);
            preview.baseRaw = preview.raw;
            if (combination) {
                preview.pool = Battle.combinationWeights(s.held[0].unitType, preview.unitType);
                const largest = Math.max(...preview.pool.map((entry) => entry.count));
                preview.raw = preview.actual = preview.primaryRaw = preview.primaryActual = largest;
                if (room + s.held[0].raw < largest)
                    return fail('특수 병력 최대 ' + largest + '마리의 자리가 필요해요.');
            }
            const perks = globalThis.NumoriPerks;
            if (combination) {
                /* Both material waves become one fixed-size special squad. */
            } else if (side === 0 && this.activePerks.length && perks) {
                const facts = perks.equationFacts(ast, result.cost, M);
                const flank = !forHold && perks.flankReady(this.routeHistory[side], route);
                const modifiers = perks.bonuses(this.activePerks, facts, flank);
                preview.primaryRaw = Math.round(preview.baseRaw * (1 + modifiers.percent));
                preview.copyRaw = modifiers.clone ? preview.baseRaw : 0;
                preview.bonuses = modifiers.active;
            } else preview.primaryRaw = preview.baseRaw;
            preview.raw = preview.primaryRaw + preview.copyRaw;
            preview.primaryActual = combination
                ? preview.primaryRaw
                : Math.min(Math.max(0, room), preview.primaryRaw);
            preview.copyActual = Math.min(
                Math.max(0, room - preview.primaryActual),
                preview.copyRaw,
            );
            preview.actual = preview.primaryActual + preview.copyActual;
            preview.waste = combination ? 0 : preview.raw - preview.actual;
            if (!combination && room <= 0) return fail('병력 상한 1,000마리에 도달했어요.');
            for (const [k, n] of Object.entries(result.cost)) {
                if ((s.inventory[k] || 0) - (reserved[k] || 0) < n)
                    return fail('사용할 수 있는 블록이 부족해요.');
            }
            if (!forHold && !(s.inventory['='] > 0)) return fail('출격할 등호가 부족해요.');
            preview.ok = true;
            return preview;
        }
        // Keep the original wave and the unmodified mirror independent, with one population cap.
        #deploy(side, wave, route, opening, hpMultiplier, attackMultiplier, equation) {
            const stats = this.sides[side].stats;
            const batch =
                this.config.baseBatch[wave.unitType] ??
                Battle.specialTypes[wave.unitType].count / 2;
            const main = this.battle.spawn(
                side,
                wave.unitType,
                wave.primaryActual,
                wave.matched || wave.elite || wave.overclock,
                { opening, route, hpMultiplier, attackMultiplier, equation },
            );
            const copies = globalThis.NumoriPerks?.copyRoutes(route, wave.copyActual) ?? [];
            let copied = 0;
            for (const entry of copies) {
                const count = this.battle.spawn(side, wave.unitType, entry.count, false, {
                    opening,
                    route: entry.route,
                    hpMultiplier: 1,
                    attackMultiplier: 1,
                });
                copied += count;
                stats.byRoute[entry.route] += count;
                stats.byRouteWaves[entry.route] += count / batch;
            }
            wave.route = route;
            wave.primaryActual = main;
            wave.copyActual = copied;
            wave.actual = main + copied;
            stats.produced += wave.actual;
            stats.byRoute[route] += main;
            stats.byRouteWaves[route] += main / batch;
            stats.byType[wave.unitType] += wave.actual;
            stats.maxArmy = Math.max(stats.maxArmy, this.battle.count(side));
            stats.maxBatch = Math.max(stats.maxBatch, wave.actual);
            stats.waste += wave.waste;
        }
        #trackRoute(side, route) {
            if (globalThis.NumoriPerks)
                this.routeHistory[side] = NumoriPerks.nextRoutes(this.routeHistory[side], route);
        }
        #changeEquals(s, delta, chargedAt = null) {
            const previous = s.inventory['='] || 0;
            if (!this.strategyEnabled) {
                s.inventory['='] = previous + delta;
                return;
            }
            const count = Math.min(this.config.equalsCap, previous + delta);
            s.inventory['='] = count;
            // Zero is an inactive timer. Full inventory cannot bank charge time.
            if (count >= this.config.equalsCap) s.equalsNextMs = 0;
            else if (chargedAt !== null) s.equalsNextMs = chargedAt + this.config.equalsChargeMs;
            else if (previous >= this.config.equalsCap || !s.equalsNextMs)
                s.equalsNextMs = Math.round(this.time * 1000) + this.config.equalsChargeMs;
        }
        #paySummon(s, cost, spendEquals = true) {
            for (const [key, n] of Object.entries(spendEquals ? { ...cost, '=': 1 } : cost)) {
                if (key === '=') this.#changeEquals(s, -n);
                else s.inventory[key] -= n;
                increment(s.stats.spent, key, n);
                if (globalThis.MathCore.ops[key]) increment(s.stats.operators, key, n);
            }
        }
        produce(side, type, ast, reserved = {}, route = 'bridge', unitType = null) {
            const p = this.preview(side, type, ast, reserved, route, false, unitType);
            if (!p.ok) return p;
            if (!Object.hasOwn(this.battle.layout.routes, route))
                return { ...p, ok: false, reason: '출격 경로를 확인하세요.' };
            const s = this.sides[side],
                stats = s.stats;
            if (p.combination) return this.#combine(side, p, ast, reserved, route);
            this.#paySummon(s, p.cost);
            if (this.adultMode && side === 0) increment(stats.operators, s.kidOp);
            const opening = stats.firstProduction === null;
            const bonus = waveBonus(s, p.unitType, this.time, false);
            Object.assign(p, bonus);
            this.#deploy(
                side,
                p,
                route,
                opening,
                bonus.elite ? 1.12 : 1,
                bonus.elite ? 1.08 : 1,
                side === 0 && p.matched
                    ? (p.equation ?? globalThis.MathCore.format(ast) + ' = ' + p.target)
                    : null,
            );
            this.#trackRoute(side, route);
            stats.firstProduction ??= this.time;
            stats.firstRoute ??= route;
            recordAccuracy(s, p.matched, this.time);
            if (p.matched) {
                stats.hits++;
                if (this.learningMode && side === 0) this.#learningLaunchTimes.push(this.time);
                this.refreshTarget(side, reserved);
            }
            stats.maxValue = Math.max(stats.maxValue, p.value);
            return p;
        }
        #combine(side, p, ast, reserved, route) {
            const s = this.sides[side],
                stats = s.stats,
                material = s.held[0];
            const type = Battle.drawCombination(
                material.unitType,
                p.unitType,
                this.battle.random(0x7a000000 + side * 0x1000000 + s.combinationSerial + 1),
            );
            const count = Battle.specialTypes[type].count;
            this.#paySummon(s, p.cost);
            s.held.length = 0;
            s.combinationSerial++;
            stats.combinations++;
            const outcome = {
                ...p,
                unitType: type,
                materials: [material.unitType, p.unitType],
                raw: count,
                actual: count,
                primaryRaw: count,
                primaryActual: count,
                copyRaw: 0,
                copyActual: 0,
                waste: 0,
                elite: false,
                overclock: false,
                combination: true,
            };
            outcome.route = route;
            outcome.revealTick = this.battle.tick + Math.ceil(Battle.settings.tickRate * 0.8);
            s.pendingCombinations.push({
                due: outcome.revealTick,
                wave: { ...outcome },
                route,
                opening: stats.firstProduction === null,
                equation: MathCore.format(ast) + ' = ' + p.value,
            });
            this.#trackRoute(side, route);
            stats.firstProduction ??= this.time;
            stats.firstRoute ??= route;
            recordAccuracy(s, p.matched, this.time);
            if (p.matched) {
                stats.hits++;
                this.refreshTarget(side, reserved);
            }
            stats.maxValue = Math.max(stats.maxValue, p.value);
            return outcome;
        }
        // Held orders pay for formula blocks and reserve population, but not the launch token.
        hold(side, type, ast, reserved = {}, unitType = null) {
            if (this.kidsMode && side === 0)
                return { ok: false, reason: '학습 모드에서는 바로 출격해요.' };
            const s = this.sides[side];
            if (s.held.length >= (this.strategyEnabled ? 1 : HOLD_SLOTS))
                return {
                    ok: false,
                    reason: this.strategyEnabled
                        ? '다음 수식으로 조합 출격하거나 대기 병력을 출격하세요.'
                        : '출격 대기 슬롯 2개가 모두 찼어요.',
                };
            const p = this.preview(side, type, ast, reserved, 'bridge', true, unitType);
            if (!p.ok) return p;
            this.#paySummon(s, p.cost, false);
            const order = {
                unitType: p.unitType,
                unitReason: p.unitReason,
                matched: p.matched,
                raw: p.actual,
                baseRaw: p.baseRaw,
                primaryRaw: p.primaryActual,
                copyRaw: p.copyActual,
                bonuses: p.bonuses,
                target: p.target,
                value: p.value,
                equation: MathCore.format(ast) + ' = ' + p.value,
            };
            s.held.push(order);
            s.stats.heldWaves++;
            s.stats.maxValue = Math.max(s.stats.maxValue, p.value);
            recordAccuracy(s, p.matched, this.time);
            if (p.matched) {
                s.stats.hits++;
                if (this.learningMode && side === 0) this.#learningLaunchTimes.push(this.time);
                this.refreshTarget(side, reserved);
            }
            return {
                ...p,
                ok: true,
                held: true,
                slot: s.held.length - 1,
                actual: 0,
                prepared: order.raw,
            };
        }
        // Prepared troops do not expire; the equals token is paid on launch.
        heldCount(side, slot) {
            return this.sides[side].held[slot]?.raw ?? 0;
        }
        release(side, slot, route = 'bridge', trackRoute = true) {
            const s = this.sides[side];
            if (s.research) return { ok: false, reason: '연구 진행 중에는 출격할 수 없어요.' };
            if (!Number.isSafeInteger(slot) || slot < 0 || slot >= s.held.length)
                return { ok: false, reason: '출격 대기 슬롯을 확인하세요.' };
            if (this.battle.winner !== -1 || !Object.hasOwn(this.battle.layout.routes, route))
                return { ok: false, reason: '지금은 출격할 수 없어요.' };
            if (!(s.inventory['='] > 0)) return { ok: false, reason: '출격할 등호가 부족해요.' };
            const order = s.held[slot];
            const others = s.held.reduce((sum, held, i) => sum + (i === slot ? 0 : held.raw), 0);
            const room = Math.max(
                0,
                this.config.armyLimit -
                    this.battle.count(side) -
                    others -
                    s.pendingCombinations.reduce((n, entry) => n + entry.wave.actual, 0),
            );
            if (room <= 0) return { ok: false, reason: '병력 상한에 도달했어요.' };
            const eligible =
                trackRoute &&
                this.activePerks.includes('flank') &&
                NumoriPerks.flankReady(this.routeHistory[side], route);
            const extra = eligible ? Math.round(order.baseRaw * 0.5) : 0;
            // A bonus cannot consume slots reserved by this or the other held order.
            const basePrimary = Math.min(room, order.primaryRaw);
            const copyActual = Math.min(Math.max(0, room - basePrimary), order.copyRaw);
            const primaryActual =
                basePrimary + Math.min(Math.max(0, room - basePrimary - copyActual), extra);
            const raw = order.raw + extra;
            this.#paySummon(s, {});
            const bonus = waveBonus(s, order.unitType, this.time, true);
            const outcome = {
                ...order,
                ...bonus,
                ok: true,
                held: false,
                route,
                raw,
                primaryActual,
                copyActual,
                actual: primaryActual + copyActual,
                waste: raw - primaryActual - copyActual,
                bonuses: eligible ? [...order.bonuses, 'flank'] : order.bonuses,
                cost: {},
            };
            const opening = s.stats.firstProduction === null;
            this.#deploy(
                side,
                outcome,
                route,
                opening,
                (bonus.elite ? 1.12 : 1) * (bonus.overclock ? 1.06 : 1),
                (bonus.elite ? 1.08 : 1) * (bonus.overclock ? 1.06 : 1),
                side === 0 && order.matched ? order.equation : null,
            );
            s.held.splice(slot, 1);
            if (trackRoute) this.#trackRoute(side, route);
            const stats = s.stats;
            stats.firstProduction ??= this.time;
            stats.firstRoute ??= route;
            return outcome;
        }
        // Two prepared waves are released as one authoritative command.
        // Validate capacity and route first to prevent partial consumption.
        releaseAll(side, route = 'bridge') {
            const s = this.sides[side];
            const held = s.held;
            if (this.strategyEnabled)
                return { ok: false, reason: '다음 수식으로 조합 출격하세요.' };
            if (held.length !== HOLD_SLOTS)
                return { ok: false, reason: '함께 출격할 병력 2개를 준비하세요.' };
            if (this.battle.winner !== -1 || !Object.hasOwn(this.battle.layout.routes, route))
                return { ok: false, reason: '지금은 출격할 수 없어요.' };
            if (s.research) return { ok: false, reason: '연구 진행 중에는 출격할 수 없어요.' };
            if ((s.inventory['='] || 0) < held.length)
                return { ok: false, reason: '출격할 등호가 부족해요.' };
            const reserved = held.reduce((total, order) => total + order.raw, 0);
            if (this.battle.count(side) + reserved > this.config.armyLimit)
                return { ok: false, reason: '병력 상한을 확인하세요.' };
            const waves = [];
            for (let i = 0; i < HOLD_SLOTS; i++) {
                const result = this.release(side, 0, route, i === 0);
                if (!result.ok) throw new Error('검증된 준비 병력 출격이 실패했습니다.');
                waves.push(result);
            }
            return {
                ok: true,
                route,
                waves,
                actual: waves.reduce((sum, wave) => sum + wave.actual, 0),
                matched: waves.some((wave) => wave.matched),
                elite: waves.some((wave) => wave.elite),
                overclock: waves.some((wave) => wave.overclock),
            };
        }
        equalsState(side) {
            if (!this.strategyEnabled) return null;
            const s = this.sides[side];
            const count = s.inventory['='] || 0;
            const full = count >= this.config.equalsCap;
            const remainingMs = full
                ? 0
                : Math.max(0, s.equalsNextMs - Math.round(this.time * 1000));
            return {
                count,
                cap: this.config.equalsCap,
                remainingMs,
                progress: full
                    ? 1
                    : Math.max(0, Math.min(1, 1 - remainingMs / this.config.equalsChargeMs)),
            };
        }
        // Preserve the current solvable goal and any draft blocks. Only true surplus is spent.
        researchStock(side, reserved = {}) {
            const s = this.sides[side];
            const witness = s.summonWitness && MathCore.evaluate(s.summonWitness);
            const protectedStock = witness?.cost ?? {};
            const available = Object.fromEntries(
                HAND_KEYS.filter((key) => key !== '=').map((key) => [
                    key,
                    Math.max(
                        0,
                        (s.inventory[key] || 0) - (reserved[key] || 0) - (protectedStock[key] || 0),
                    ),
                ]),
            );
            return {
                available,
                availableDigits: MathCore.numbers.reduce((sum, key) => sum + available[key], 0),
                availableOperators: BASIC.reduce((sum, key) => sum + available[key], 0),
            };
        }
        researchCost(side, type, reserved = {}) {
            if (!this.strategyEnabled || !Object.hasOwn(Battle.research, type)) return null;
            const level = this.battle.researchLevels[side][type];
            if (level >= Battle.research[type].length) return null;
            const next = level + 1;
            const { available, availableDigits, availableOperators } = this.researchStock(
                side,
                reserved,
            );
            const digits = this.config.researchCost.digits * next;
            const operators = this.config.researchCost.operators * next;
            const cost = {};
            function spend(keys, count) {
                for (let i = 0; i < count; i++) {
                    const key = keys.reduce((best, k) =>
                        available[k] > available[best] ? k : best,
                    );
                    if (!available[key]) return false;
                    available[key]--;
                    increment(cost, key);
                }
                return true;
            }
            const affordable = spend(MathCore.numbers, digits) && spend(BASIC, operators);
            return {
                level,
                next,
                digits,
                operators,
                availableDigits,
                availableOperators,
                affordable,
                cost,
                upgrade: Battle.research[type][level],
            };
        }
        // Explicit solo tutorial only. Top up the first lesson, not general-match income.
        prepareResearchPractice(side, reserved = {}) {
            const s = this.sides[side];
            if (
                !this.researchPractice ||
                side !== 0 ||
                s.research ||
                this.battle.winner >= 0 ||
                Object.values(this.battle.researchLevels[side]).some(Boolean)
            )
                return false;
            const { availableDigits, availableOperators } = this.researchStock(side, reserved);
            const protectedStock =
                (s.summonWitness && MathCore.evaluate(s.summonWitness).cost) || {};
            let supported = false;
            const topUp = (key, missing) => {
                if (missing <= 0) return;
                supported = true;
                s.inventory[key] =
                    Math.max(
                        s.inventory[key] || 0,
                        (reserved[key] || 0) + (protectedStock[key] || 0),
                    ) + missing;
            };
            topUp('1', this.config.researchCost.digits - availableDigits);
            topUp('add', this.config.researchCost.operators - availableOperators);
            return supported;
        }
        // The explicit solo lesson may restore a solvable draft, never launch for the player.
        prepareCombinationPractice(side, reserved = {}) {
            const s = this.sides[side];
            if (
                !this.researchPractice ||
                side !== 0 ||
                s.research ||
                this.battle.winner >= 0 ||
                !Object.values(this.battle.researchLevels[side]).some(Boolean) ||
                s.pendingCombinations.length ||
                Battle.specialKeys.some((type) => s.stats.byType[type] > 0) ||
                this.summonHint(side, reserved)
            )
                return false;
            const witness = s.summonWitness && MathCore.evaluate(s.summonWitness);
            const valid = MathCore.matches(witness, s.targets.summon);
            const cost = valid ? witness.cost : { 5: 2, add: 1 };
            let supported = false;
            for (const [key, n] of Object.entries(cost)) {
                const needed = n + (reserved[key] || 0);
                if ((s.inventory[key] || 0) < needed) {
                    s.inventory[key] = needed;
                    supported = true;
                }
            }
            if (!valid) {
                this.refreshTarget(side, reserved);
                supported = true;
            }
            return supported;
        }
        researchDuration(level) {
            return level === 3
                ? this.config.researchFinalQuestionMs
                : this.config.researchQuestionMs;
        }
        researchQuestion(side, attempt, level, index) {
            const candidates = this.#formulaPreset
                ? FormulaModes.goals(this.#formulaPreset)
                : researchCandidates()[level === 1 ? 'two' : 'three'];
            const random = NumoriGameKit.statelessRandom(
                this.researchSeed,
                (0x73d00000 + side * 0x100000 + attempt * 131 + index * 17) >>> 0,
            );
            return candidates[random % candidates.length];
        }
        startResearch(side, type, reserved = {}) {
            const s = this.sides[side];
            if (!this.strategyEnabled || this.battle.winner >= 0 || s.research)
                return { ok: false, reason: '지금은 연구할 수 없어요.' };
            if (
                !reserved ||
                Object.keys(reserved).some(
                    (k) =>
                        !HAND_KEYS.includes(k) ||
                        !Number.isSafeInteger(reserved[k]) ||
                        reserved[k] < 0,
                )
            )
                return { ok: false, reason: '블록 예약을 확인하세요.' };
            const plan = this.researchCost(side, type, reserved);
            if (!plan?.affordable)
                return { ok: false, reason: '연구에 사용할 여유 블록이 부족해요.' };
            for (const [key, count] of Object.entries(plan.cost)) {
                s.inventory[key] -= count;
                increment(s.stats.spent, key, count);
            }
            const attempt = ++s.researchAttempt;
            const now = Math.round(this.time * 1000);
            s.research = {
                type,
                level: plan.next,
                attempt,
                correct: 0,
                deadlineMs: now + this.researchDuration(plan.next),
                question: this.researchQuestion(side, attempt, plan.next, 0),
            };
            s.researchResult = null;
            return { ok: true, attempt };
        }
        finishResearch(side, success, reason) {
            const s = this.sides[side],
                active = s.research;
            if (!active) return;
            const applied = success && this.battle.upgrade(side, active.type);
            s.research = null;
            s.researchResult = {
                attempt: active.attempt,
                type: active.type,
                level: active.level,
                success: !!applied,
                reason,
                time: this.time,
            };
            s.researchNextMs = Math.round(this.time * 1000) + 20000;
        }
        submitResearch(side, attempt, index, ast) {
            const s = this.sides[side],
                active = s.research;
            if (!active || active.attempt !== attempt || active.correct !== index)
                return { ok: false, reason: '현재 연구 문제를 확인하세요.' };
            const result = MathCore.evaluate(ast);
            if (!result.ok) return { ok: false, reason: result.error };
            if (this.#formulaPreset && !FormulaModes.accepts(this.#formulaPreset, ast))
                return { ok: false, reason: FIXED_FORMULA_ERROR };
            if (Math.round(this.time * 1000) >= active.deadlineMs) {
                this.finishResearch(side, false, '시간 초과');
            } else if (!researchMatches(result, active.question)) {
                this.finishResearch(side, false, '오답');
            } else {
                active.correct++;
                if (active.correct === this.config.researchStreak)
                    this.finishResearch(side, true, '연구 완료');
                else {
                    active.question = this.researchQuestion(
                        side,
                        active.attempt,
                        active.level,
                        active.correct,
                    );
                    active.deadlineMs =
                        Math.round(this.time * 1000) + this.researchDuration(active.level);
                }
            }
            // Wrong answers are valid commands which commit the failure on both peers.
            return { ok: true, result: s.researchResult };
        }
        cancelResearch(side, attempt) {
            if (this.sides[side].research?.attempt !== attempt)
                return { ok: false, reason: '진행 중인 연구가 없어요.' };
            this.finishResearch(side, false, '연구 취소');
            return { ok: true };
        }
        updateStrategy() {
            if (!this.strategyEnabled) return;
            const now = Math.round(this.time * 1000);
            for (const [side, s] of this.sides.entries()) {
                // Normal resource mutations synchronize the timer immediately. Normalize
                // initial/debug stock changes too, before checking any scheduled charge.
                if ((s.inventory['='] || 0) >= this.config.equalsCap === Boolean(s.equalsNextMs))
                    this.#changeEquals(s, 0);
                while (s.equalsNextMs && now >= s.equalsNextMs)
                    this.#changeEquals(s, 1, s.equalsNextMs);
                if (s.research && now >= s.research.deadlineMs)
                    this.finishResearch(side, false, '시간 초과');
            }
            if (!this.computerOpponent) return;
            const side = AI_SIDE,
                s = this.sides[side];
            // AI pays the identical surplus cost and takes real challenge time.
            if (s.research) {
                const r = s.research;
                const delay =
                    this.difficulty === 'hard' ? 1500 : this.difficulty === 'normal' ? 2500 : 3500;
                if (now >= r.deadlineMs - this.researchDuration(r.level) + delay) {
                    const chance =
                        this.difficulty === 'hard'
                            ? 0.98
                            : this.difficulty === 'normal'
                              ? 0.85
                              : 0.65;
                    const roll =
                        NumoriGameKit.statelessRandom(
                            this.researchSeed,
                            0x5ca00000 + r.attempt * 17 + r.correct,
                        ) / 4294967296;
                    let answer = r.question.witness;
                    if (roll >= chance) {
                        answer = this.#formulaPreset
                            ? FormulaModes.goals(this.#formulaPreset).find(
                                  ({ target }) => target !== r.question.target,
                              ).witness
                            : MathCore.op('add', r.question.witness, MathCore.num(1));
                    }
                    this.submitResearch(side, r.attempt, r.correct, answer);
                }
            } else if (
                s.stats.firstProduction !== null &&
                now >= s.researchNextMs &&
                (s.inventory['='] || 0) <= 2 &&
                !this.#aiDraft
            ) {
                s.researchNextMs = now + 20000;
                const types = [...TYPES].sort(
                    (a, b) =>
                        this.battle.counts[side][b] / this.config.baseBatch[b] -
                        this.battle.counts[side][a] / this.config.baseBatch[a],
                );
                const type = types.find((type) => this.researchCost(side, type)?.affordable);
                if (type) this.startResearch(side, type);
            }
        }
        staffMines(side) {
            const crewSize = this.sides[side].workers.length;
            const gas = Math.min(
                this.config.mineSlots.gas,
                Math.floor(crewSize / 2) + (this.sides[side].inventory['='] < 2 ? 1 : 0),
            );
            const desired = { mineral: crewSize - gas, gas };
            const current = this.allocation(side);
            for (const mine of MINE_KEYS) {
                for (let i = desired[mine]; i < current[mine]; i++) this.assign(side, mine, -1);
            }
            for (const mine of MINE_KEYS) {
                for (let i = current[mine]; i < desired[mine]; i++) this.assign(side, mine, 1);
            }
        }
        chooseRoute(side) {
            if (this.learningMode) {
                const allowed = this.battle.layout.activeRoutes;
                if (this.battle.threat[side] || this.sides[side].stats.firstProduction === null)
                    return 'bridge';
                return allowed.reduce(
                    (best, route) =>
                        this.sides[side].stats.byRouteWaves[route] <
                        this.sides[side].stats.byRouteWaves[best]
                            ? route
                            : best,
                    'bridge',
                );
            }
            const station = this.battle.station;
            const stats = this.sides[side].stats;
            const waves = stats.byRouteWaves;
            if (stats.firstProduction === null) return 'bridge';
            if (this.battle.threat[side]) return 'bridge';
            const onTheWay = this.battle.units.some(
                (u) =>
                    u.side === side &&
                    u.route === 'supply' &&
                    !u.giantKind &&
                    (side === 0 ? u.waypoint <= 3 : u.waypoint >= 3),
            );
            if (
                station.giantKind &&
                !onTheWay &&
                waves.supply < (waves.bridge + waves.upper) * 0.55
            )
                return 'supply';
            // AI uses the third lane as a real flanking alternative, not only a player input.
            if (
                this.battle.towers[1 - side].upper.hp > 0 &&
                waves.upper < Math.max(this.config.troopMultiplier, waves.bridge * 0.5)
            )
                return 'upper';
            return 'bridge';
        }
        decisions(
            side = AI_SIDE,
            stock = availableInventory(this.sides[side].inventory, this.reservations(side)),
        ) {
            this.staffMines(side);
            const army = this.battle.count(side),
                room = this.config.armyLimit - army;
            const goal = this.sides[side].targets.summon,
                range = summonRange(goal);
            if (this.sides[side].research || !(stock['='] > 0) || room <= 0 || !range) return null;
            const enemy = this.battle.counts[1 - side],
                friendly = this.battle.counts[side];
            const enemyArmy = Math.max(1, waveCount(enemy, this.config));
            const friendlyArmy = waveCount(friendly, this.config);
            const weights = Object.fromEntries(
                TYPES.map((type) => {
                    const ownWaves = friendly[type] / this.config.baseBatch[type];
                    const balance =
                        1 / (1 + ownWaves / Math.max(0.25, friendlyArmy / TYPES.length));
                    const enemyCount = Battle.roles[type].strongAgainst.reduce(
                        (sum, counter) => sum + enemy[counter] / this.config.baseBatch[counter],
                        0,
                    );
                    return [
                        type,
                        1 + balance * 0.2 + (enemyCount / enemyArmy) * this.ai.counterWeight,
                    ];
                }),
            );
            // The AI chooses a tactical type independently of the arithmetic in strategy mode.
            const selectedType = this.strategyEnabled
                ? TYPES.reduce((best, type) => (weights[type] > weights[best] ? type : best))
                : null;
            const rank = (_, result) => {
                const classification = selectedType ? { unitType: selectedType } : classify(result);
                const plan = troopPlan(result, classification, goal, range, this.config);
                const actual = Math.min(room, plan.raw);
                const batch = this.config.baseBatch[classification.unitType];
                const cost = Object.entries(result.cost).reduce(
                    (sum, [key, count]) => sum + count * (1 + 0.6 / stock[key]),
                    0,
                );
                return (
                    (weights[classification.unitType] * actual * AI_REWARD_SCORE) / batch -
                    ((plan.raw - actual) * 0.25 * AI_REWARD_SCORE) / batch +
                    (plan.matched ? 5 : 0) -
                    cost
                );
            };
            let solution = null;
            if (this.#formulaPreset) {
                for (const { ast, r } of FormulaModes.pairs(this.#formulaPreset, stock)) {
                    if (r.value < range.min || r.value > range.max) continue;
                    const score = rank(ast, r);
                    if (!solution || score > solution.score) solution = { ast, score };
                }
            } else {
                // Free-mode goals use up to three digits. Easy prefers fewer cards, but
                // may try a longer draft when its preferred hand size yields no usable move.
                const opening = this.sides[side].stats.firstProduction === null;
                const cards = opening ? 3 : this.ai.cards;
                const solver = globalThis.NumoriAISolver;
                solution = solver.solve(stock, goal, { cards }, rank);
                if (!solution && cards < 3)
                    solution = solver.solve(stock, goal, { cards: 3 }, rank);
            }
            return (
                solution && {
                    type: 'summon',
                    ast: solution.ast,
                    points: solution.score,
                    unitType: selectedType,
                }
            );
        }
        #waitAI(reason) {
            const target = this.sides[AI_SIDE].targets.summon ?? null;
            if (
                this.#aiView?.phase === 'waiting' &&
                this.#aiView.reason === reason &&
                this.#aiView.target === target
            )
                return;
            this.#aiView = {
                phase: 'waiting',
                reason,
                tokens: [],
                revealed: 0,
                target,
                value: null,
                route: null,
                count: 0,
                until: 0,
            };
        }
        #writeAI(draft, revealed, phase, until, count = draft.count) {
            this.#aiView = {
                phase,
                tokens: draft.tokens,
                revealed,
                target: draft.target,
                value: revealed === draft.tokens.length ? draft.value : null,
                route: draft.route,
                count,
                until,
            };
        }
        #advanceDraft() {
            const draft = this.#aiDraft;
            const revealed = Math.min(
                draft.tokens.length,
                1 + Math.floor((this.time - draft.started + 1e-8) / draft.cardSeconds),
            );
            if (this.time + 1e-8 < draft.ready) {
                if (this.#aiView.revealed !== revealed)
                    this.#writeAI(draft, revealed, 'solving', draft.ready);
                return;
            }
            this.#aiDraft = null;
            this.#lastAIInput = '';
            const sameGoal = this.sides[AI_SIDE].targets.summon === draft.target;
            const shouldHold =
                this.strategyEnabled &&
                !this.sides[AI_SIDE].held.length &&
                this.battle.count(AI_SIDE) >= 12 &&
                !this.battle.threat[AI_SIDE] &&
                this.battle.random(
                    0x7a300000 +
                        this.sides[AI_SIDE].stats.hits +
                        this.sides[AI_SIDE].stats.produced,
                ) < 0.2;
            const outcome =
                sameGoal &&
                (shouldHold
                    ? this.hold(
                          AI_SIDE,
                          'summon',
                          draft.ast,
                          this.reservations(AI_SIDE),
                          draft.unitType,
                      )
                    : this.produce(
                          AI_SIDE,
                          'summon',
                          draft.ast,
                          this.reservations(AI_SIDE),
                          draft.route,
                          draft.unitType,
                      ));
            if (!outcome?.ok) {
                this.#waitAI(
                    this.battle.count(AI_SIDE) >= this.config.armyLimit ? 'space' : 'resources',
                );
                return;
            }
            this.#lastAILaunch = this.time;
            if (this.learningMode) {
                this.#learningAiCredit = Math.max(
                    0,
                    this.#learningAiCredit - this.#learningAiThreshold,
                );
                this.#learningAiThreshold = this.#nextLearningThreshold();
                this.#learningAiCredit = Math.min(
                    this.#learningAiCredit,
                    this.#learningAiThreshold,
                );
            }
            this.#writeAI(
                draft,
                draft.tokens.length,
                'launched',
                this.time + AI_RECEIPT_SECONDS,
                outcome.actual,
            );
        }
        #playAITurn() {
            if (this.sides[0].stats.firstProduction === null) return;
            if (this.#aiDraft) {
                this.#advanceDraft();
                return;
            }
            if (
                !this.learningMode &&
                this.#aiView.phase === 'launched' &&
                this.time < this.#aiView.until
            )
                return;
            const cpu = this.sides[AI_SIDE];
            const army = this.battle.count(AI_SIDE);
            const room = this.config.armyLimit - army;
            if (room <= 0) {
                this.#waitAI('space');
                return;
            }
            const underSiege = this.battle.threat[AI_SIDE];
            const usualBatch =
                Math.max(...Object.values(this.config.baseBatch)) * this.config.troopMultiplier;
            const lead =
                (waveCount(this.battle.counts[AI_SIDE], this.config) -
                    waveCount(this.battle.counts[0], this.config)) /
                Math.max(1, this.config.troopMultiplier * 2);
            const tempo = underSiege ? 0.55 : Math.min(1.35, Math.max(0.7, 1 + 0.2 * lead));
            if (
                this.learningMode
                    ? this.#learningAiCredit < this.#learningAiThreshold
                    : this.time - this.#lastAILaunch < this.ai.recovery * tempo
            ) {
                this.#waitAI('tactics');
                return;
            }
            const reserved = this.reservations(AI_SIDE);
            const stock = availableInventory(cpu.inventory, reserved);
            // Counts above the longest supported draft cannot make a blocked hand playable.
            const signature = [
                cpu.targets.summon,
                Math.min(usualBatch, room),
                ...HAND_KEYS.map((key) => Math.min(stock[key] || 0, key === '=' ? 1 : 4)),
            ].join('/');
            if (this.#lastAIInput === signature) {
                this.#waitAI('resources');
                return;
            }
            this.#lastAIInput = signature;
            const choice = this.decisions(AI_SIDE, stock);
            const preview =
                choice &&
                this.preview(
                    AI_SIDE,
                    'summon',
                    choice.ast,
                    reserved,
                    'bridge',
                    false,
                    choice.unitType,
                );
            if (!preview?.ok) {
                this.#waitAI('resources');
                return;
            }
            const tokens = Object.freeze(
                Array.from(MathCore.format(choice.ast).replaceAll(' ', '')),
            );
            const opening = cpu.stats.firstProduction === null;
            const cardSeconds = opening
                ? 0.16
                : this.learningMode
                  ? LEARNING_AI.cardSeconds
                  : this.ai.cardSeconds;
            const hold = opening ? 0.22 : this.learningMode ? LEARNING_AI.holdSeconds : 0.62;
            const ready = this.time + (tokens.length - 1) * cardSeconds + hold;
            const draft = {
                ast: choice.ast,
                unitType: choice.unitType,
                tokens,
                target: preview.target,
                value: preview.value,
                count: preview.actual,
                route: this.chooseRoute(AI_SIDE),
                started: this.time,
                cardSeconds,
                ready,
            };
            this.#aiDraft = draft;
            this.#writeAI(draft, 1, 'solving', ready);
        }
        tick(dt) {
            if (!(dt > 0) || !Number.isFinite(dt) || this.battle.winner !== -1) return;
            this.time += dt;
            for (let side = 0; side < this.sides.length; side++) {
                const pending = this.sides[side].pendingCombinations;
                while (pending.length && pending[0].due <= this.battle.tick + 1) {
                    const entry = pending.shift();
                    this.#deploy(
                        side,
                        entry.wave,
                        entry.route,
                        entry.opening,
                        1,
                        1,
                        entry.equation,
                    );
                }
            }
            this.updateStrategy();
            if (this.learningMode) this.#updateLearningTempo(dt);
            for (const side of this.sides)
                for (const worker of side.workers) this.updateWorker(worker, dt);
            if (this.computerOpponent && !this.sides[AI_SIDE].research) this.#playAITurn();
        }
    }
    let cachedResearchCandidates;
    function researchCandidates() {
        if (cachedResearchCandidates) return cachedResearchCandidates;
        const M = MathCore;
        const shortTargets = new Set(M.numbers.map(Number));
        const two = new Map();
        const three = new Map();
        for (const a of M.numbers) {
            for (const b of M.numbers) {
                for (const id of BASIC) {
                    const witness = M.op(id, M.num(a), M.num(b));
                    const result = M.evaluate(witness);
                    if (!result.ok || !Number.isSafeInteger(result.value)) continue;
                    shortTargets.add(result.value);
                    if (result.value >= 10 && M.matches(result, result.value))
                        two.set(result.value, { target: result.value, witness });
                }
            }
        }
        // Harder goals must be impossible with one or two number blocks.
        // Use ordinary multiplication plus/minus a digit so each has a short, intuitive proof.
        for (const a of M.numbers) {
            for (const b of M.numbers) {
                for (const c of M.numbers) {
                    for (const id of ['add', 'sub']) {
                        const witness = M.op(id, M.op('mul', M.num(a), M.num(b)), M.num(c));
                        const result = M.evaluate(witness);
                        const target = result.value;
                        if (target < 19 || target > 81 || shortTargets.has(target)) continue;
                        if (!three.has(target)) three.set(target, { target, witness });
                    }
                }
            }
        }
        cachedResearchCandidates = {
            two: [...two.values()],
            three: [...three.values()],
        };
        return cachedResearchCandidates;
    }
    function researchMatches(result, question) {
        return MathCore.matches(result, question.target);
    }
    researchCandidates();
    Economy.researchMatches = researchMatches;
    Economy.summonClue = (ast, goal) => largeGoalPattern(ast, goal)?.clue ?? null;
    Economy.holdSlots = HOLD_SLOTS;
    Economy.config = Object.freeze(CONFIG);
    Economy.types = TYPES;
    Economy.actions = ACTIONS;
    Economy.classify = classify;
    Economy.summonRange = summonRange;
    globalThis.Economy = Economy;
})();
