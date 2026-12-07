/* Ordered, host-authoritative inputs between fixed simulation ticks. The reliable
   app channel owns delivery; disconnect ends the match, with no unbounded replay log. */
globalThis.NumoriMatch = (() => {
    'use strict';
    const scope = 'numori-match/13';
    const formulaModes = globalThis.NumoriFormulaModes;
    const time = NumoriGameKit.tickTime({ tickRate: Battle.settings.tickRate });
    const dt = time.stepMs / 1000;
    const cadence = Object.freeze({
        clockMs: 100,
        ackMs: 400,
        checkpointMs: 2000,
        maxLeadMs: 4000,
    });
    // The protocol carries tick indices; its real-time lead limit is configured in ms.
    const maxLead = time.ceilTicks(cadence.maxLeadMs);
    const timeoutMs = 15000;
    const advanced = Object.freeze({ status: 'advanced' });
    const held = Object.freeze({ status: 'held' });
    const mines = ['mineral', 'gas'];
    const routeKeys = Object.keys(Battle.routes);
    const giantKinds = Object.keys(Battle.giants);
    const blocks = new Set([...MathCore.numbers, ...Object.keys(MathCore.ops)]);
    const failed = (reason) => ({ ok: false, reason });
    const whole = (value) => Number.isSafeInteger(value) && value >= 0;
    const invalid = () => failed('경기 명령이 올바르지 않습니다.');

    function validCommand(command, adult = false) {
        if (!command || typeof command !== 'object') return false;
        if (command.kind === 'surrender') return true;
        if (command.kind === 'researchStart')
            return (
                Object.hasOwn(Battle.research, command.type) &&
                command.reserved &&
                typeof command.reserved === 'object' &&
                !Array.isArray(command.reserved) &&
                Object.entries(command.reserved).every(([key, n]) => blocks.has(key) && whole(n))
            );
        if (command.kind === 'researchSubmit')
            return (
                whole(command.attempt) &&
                whole(command.index) &&
                command.index < 3 &&
                MathCore.evaluate(command.ast).ok
            );
        if (command.kind === 'researchCancel') return whole(command.attempt);
        if (command.kind === 'assign')
            return mines.includes(command.mine) && [1, -1].includes(command.delta);
        if (command.kind === 'releaseAll') return routeKeys.includes(command.route);
        if (command.kind === 'release')
            return (
                routeKeys.includes(command.route) &&
                whole(command.slot) &&
                command.slot < Economy.holdSlots
            );
        if (
            !['produce', 'hold'].includes(command.kind) ||
            !routeKeys.includes(command.route) ||
            !whole(command.goal) ||
            (command.unitType != null && !Object.hasOwn(Battle.types, command.unitType)) ||
            typeof command.reserved !== 'object' ||
            !command.reserved ||
            Array.isArray(command.reserved)
        )
            return false;
        if (!Object.entries(command.reserved).every(([key, n]) => blocks.has(key) && whole(n)))
            return false;
        return adult
            ? command.kind === 'produce' && globalThis.NumoriAdult.validAnswer(command.ast)
            : MathCore.evaluate(command.ast).ok;
    }

    // Canonical cross-engine checkpoint of gameplay, excluding effect state and camera.
    // This is a drift detector, not authentication. Commands are always revalidated.
    function checkpoint(battle, economy) {
        let hash = 2166136261;
        function add(value) {
            hash = Math.imul(hash ^ (value | 0), 16777619) >>> 0;
        }
        add(battle.tick);
        add(battle.winner);
        add(battle.criticalRollSerial);
        for (const side of [0, 1]) {
            for (const structure of [battle.bases[side], ...Object.values(battle.towers[side])]) {
                add(Math.round(structure.hp * 100));
                add(structure.attackCharge);
                add(structure.shotCount);
            }
        }
        for (const mine of battle.mines) {
            add(mine.owner);
            add(mine.claimant);
            add(Math.round(mine.progress * 1000));
        }
        const station = battle.station;
        const giantId = (kind) => giantKinds.indexOf(kind) + 1;
        if (station) {
            add(giantId(station.giantKind));
            add(station.rotation);
            add(station.nextSpawn === null ? -1 : Math.round(station.nextSpawn / dt));
            for (const recruits of station.recruits) add(recruits);
        }
        const tactics = battle.tacticalStation;
        if (tactics) {
            add(tactics.serial);
            add(tactics.claimant);
            add(Math.round(tactics.progress * 1000));
            add(tactics.nextSpawn == null ? -1 : Math.round(tactics.nextSpawn / dt));
            add(tactics.wizard?.id ?? 0);
            add(Math.round((tactics.wizard?.born ?? 0) * 1000));
            add(Object.keys(Battle.tactics).indexOf(tactics.last?.kind));
            add(tactics.last?.side ?? -1);
            add(routeKeys.indexOf(tactics.last?.route));
            const active = tactics.active;
            add(active ? 1 : 0);
            if (active) {
                add(Math.round(active.time * 1000));
                add(Math.round(active.x * 100));
                add(Math.round(active.y * 100));
                add(Math.round(active.angle * 100000));
                add(active.step);
                add(Math.round(active.fromX * 100));
                add(Math.round(active.fromY * 100));
                add(active.hits.length);
                for (const id of active.hits) add(id);
            }
        }
        for (const levels of battle.researchLevels)
            for (const type of Object.keys(Battle.research)) add(levels[type]);
        for (const side of economy.sides) {
            add(side.equalsNextMs);
            add(side.researchAttempt);
            const research = side.research;
            if (research) {
                add(Object.keys(Battle.research).indexOf(research.type) + 1);
                add(research.level);
                add(research.attempt);
                add(research.correct);
                add(research.deadlineMs);
                add(research.question.target);
                if (research.question.blockedDigits?.length) {
                    const mask = research.question.blockedDigits.reduce(
                        (bits, digit) => bits | (1 << Number(digit)),
                        0,
                    );
                    add(mask);
                }
            } else add(0);
            for (const key of blocks) add(side.inventory[key] || 0);
            add(side.inventory['='] || 0);
            add(side.targets.summon ?? -1);
            add(side.stats.produced);
            add(side.stats.deliveries);
            add(side.accuracy);
            add(Number(side.eliteReady));
            add(Math.round(side.boostUntil * 10));
            add(side.stats.eliteWaves);
            add(side.stats.overclockWaves);
            add(side.held.length);
            add(side.combinationSerial);
            add(side.pendingCombinations.length);
            for (const entry of side.pendingCombinations) {
                add(entry.due);
                add(Battle.specialKeys.indexOf(entry.wave.unitType));
                add(entry.wave.actual);
                add(Object.keys(battle.layout.routes).indexOf(entry.route));
                add(Number(entry.opening));
            }
            add(side.lastHeldType ? side.lastHeldType.charCodeAt(0) : 0);
            add(Number.isFinite(side.lastHeldAt) ? Math.round(side.lastHeldAt * 10) : -1);
            for (const order of side.held) {
                add(order.unitType.charCodeAt(0));
                add(order.target);
                add(order.value);
                add(order.raw);
                add(Number(order.matched));
            }
            for (const w of side.workers) {
                add(w.id);
                add(mines.indexOf(w.assigned));
                add(Math.round(w.x * 100));
                add(Math.round(w.y * 100));
            }
        }
        for (const unit of battle.units) {
            add(unit.id);
            add(unit.side);
            add(Object.keys(Battle.allTypes).indexOf(unit.type));
            add(giantId(unit.giantKind));
            add(routeKeys.indexOf(unit.route));
            add(unit.waypoint);
            add(Math.round(unit.x * 100));
            add(Math.round(unit.y * 100));
            add(Math.round(unit.z * 100));
            add(Math.round(unit.vx * 100));
            add(Math.round(unit.vy * 100));
            add(Math.round(unit.vz * 100));
            add(unit.impactRx);
            add(unit.impactRy);
            add(unit.researchLevel);
            add(Math.round((unit.chainForce ?? 1) * 100));
            add(Math.round(unit.hp * 100));
            add(unit.timing.attackCharge);
            add(unit.timing.windup);
            add(unit.timing.recoil);
            add(unit.timing.scan);
            if (unit.special) {
                const a = unit.special;
                for (const ch of a.phase) add(ch.charCodeAt(0));
                for (const key of [
                    'startTick',
                    'endTick',
                    'readyTick',
                    'targetId',
                    'gauge',
                    'released',
                ])
                    add(a[key]);
                for (const key of ['aimX', 'aimY', 'centerX', 'centerY'])
                    add(Math.round(a[key] * 10000));
                add(a.hits.length);
                for (const id of a.hits) add(id);
                for (const value of Object.values(a.sustain)) add(value);
                add(a.roll.kicked);
                add(Math.round(a.roll.dx * 10000));
                add(Math.round(a.roll.dy * 10000));
                add(a.roll.hits.length);
                for (const value of a.roll.hits) add(value);
            }
        }
        add(battle.specialBalls.length);
        for (const b of battle.specialBalls) {
            add(b.id);
            add(b.side);
            add(b.bornTick);
            for (const k of ['x', 'y', 'vx', 'vy', 'charge', 'spin']) add(Math.round(b[k] * 10000));
            add(b.impactRx);
            add(b.impactRy);
            add(b.rollState.hits.length);
            for (const value of b.rollState.hits) add(value);
        }
        return hash;
    }

    function create({
        role = 'solo',
        seed = 1,
        difficulty = 'normal',
        formulaMode: requestedFormulaMode = formulaModes.versusDefaultId,
        send,
        reservations,
        onStart = () => {},
        onFailure = () => {},
        onProduce = () => {},
        kidsMode = false,
        learningStage = 1,
        learningProfile = {},
        researchPractice = false,
        gentleStart = false,
    } = {}) {
        if (!['solo', 'host', 'guest'].includes(role)) throw new Error('알 수 없는 경기 방식');
        if (role !== 'solo' && typeof send !== 'function')
            throw new Error('멀티플레이 전송 함수가 필요합니다.');
        const side = role === 'guest' ? 1 : 0;
        const progression = globalThis.NumoriLearningProgress;
        const learningMode =
            role === 'solo' && kidsMode ? (kidsMode === 'adult' ? 'adult' : 'kids') : null;
        let formulaMode = null;
        if (role !== 'guest') {
            formulaMode =
                role === 'solo' && (learningMode || researchPractice)
                    ? formulaModes.freeId
                    : requestedFormulaMode;
            if (!formulaModes.get(formulaMode)) throw new RangeError('알 수 없는 수식 모드');
        }
        const initialProfile = learningMode ? progression.normalize(learningProfile) : null;
        if (
            learningMode &&
            (progression.stage(learningStage)?.mode !== learningMode ||
                !progression.canPlay(initialProfile, learningStage))
        )
            throw new RangeError('아직 해금되지 않은 스테이지');
        let learningSnapshot = null;
        let learningRevision = '';
        function learningState() {
            if (!learningMode || !battle) return null;
            const revision = [
                battle.stats.deaths[1],
                battle.stats.towerLosses[1],
                Number(battle.bases[1].hp <= 0),
                battle.winner,
            ].join('/');
            if (learningRevision !== revision) {
                learningRevision = revision;
                learningSnapshot = progression.snapshot(initialProfile, learningStage, battle);
            }
            return learningSnapshot;
        }
        let battle,
            economy,
            matchId,
            opened = false,
            closed = false,
            ready = false;
        let seq = 0,
            receivedSeq = 0,
            guestAck = 0,
            watermark = 0,
            lastPacketTick = 0;
        let guestRequest = 0,
            lastRequest = 0,
            pending = null,
            lastReply = null,
            timer;
        const queue = [];
        const paidReservations = [{}, {}];
        const timers = { clock: 0, ack: 0, checkpoint: 0 };

        function initialize(value) {
            seed = value >>> 0;
            battle = Battle.create(
                seed,
                learningMode
                    ? progression.curriculum(learningMode).routes(learningStage)
                    : undefined,
            );
            economy = new Economy({
                seed,
                difficulty,
                battle,
                formulaMode,
                gentleStart: role === 'solo' && gentleStart,
                computerOpponent: role === 'solo',
                kidsMode: role === 'solo' && kidsMode,
                learningStage,
                researchPractice: role === 'solo' && !learningMode && researchPractice,
                reservations: role === 'solo' ? reservations : (actor) => paidReservations[actor],
            });
        }
        if (role !== 'guest') initialize(seed);
        if (role === 'host') matchId = crypto.getRandomValues(new Uint32Array(2)).join('-');

        function close() {
            if (closed) return;
            closed = true;
            ready = false;
            clearTimeout(timer);
            if (pending) {
                clearTimeout(pending.timer);
                pending.resolve(failed('경기가 종료됐습니다.'));
                pending = null;
            }
            queue.length = 0;
        }
        function stop(reason, tellPeer = true) {
            if (closed) return;
            close();
            if (tellPeer && role !== 'solo') {
                try {
                    send({ scope, kind: 'end', matchId });
                } catch {
                    // The closed transport cannot deliver a terminal notice; local cleanup is complete.
                }
            }
            onFailure(reason);
        }
        function transmit(packet) {
            if (closed) return false;
            try {
                if (send({ scope, matchId, ...packet })) return true;
            } catch {
                // A transport failure follows the same disconnect path as a rejected send.
            }
            stop('상대에게 데이터를 보낼 수 없어 경기를 종료했습니다.', false);
            return false;
        }
        function markReady() {
            if (ready || closed) return;
            ready = true;
            clearTimeout(timer);
            onStart();
        }
        function sendSeed() {
            transmit({ kind: 'seed', seed, formulaMode });
        }
        function open() {
            if (closed || opened) return;
            opened = true;
            if (role === 'solo') {
                markReady();
                return;
            }
            timer = setTimeout(() => stop('상대의 경기 시작 응답 시간이 지났습니다.'), timeoutMs);
            if (role === 'host') sendSeed();
            else transmit({ kind: 'hello' });
        }
        function execute(actor, command) {
            if (battle.winner !== -1) return failed('종료된 경기입니다.');
            if (command.kind === 'surrender') {
                battle.winner = 1 - actor;
                return { ok: true };
            }
            if (command.kind === 'assign') {
                return economy.assign(actor, command.mine, command.delta)
                    ? { ok: true }
                    : failed('일꾼을 배정할 수 없습니다.');
            }
            if (command.kind === 'researchStart') {
                const result = economy.startResearch(actor, command.type, command.reserved);
                if (result.ok && role !== 'solo') paidReservations[actor] = { ...command.reserved };
                return result;
            }
            if (command.kind === 'researchSubmit')
                return economy.submitResearch(actor, command.attempt, command.index, command.ast);
            if (command.kind === 'researchCancel')
                return economy.cancelResearch(actor, command.attempt);
            if (command.kind === 'release')
                return economy.release(actor, command.slot, command.route);
            if (command.kind === 'releaseAll') return economy.releaseAll(actor, command.route);
            if (economy.sides[actor].targets.summon !== command.goal)
                return failed('소환 목표가 바뀌었습니다. 새 목표를 확인하세요.');
            const result =
                command.kind === 'hold'
                    ? economy.hold(
                          actor,
                          'summon',
                          command.ast,
                          command.reserved,
                          command.unitType ?? null,
                      )
                    : economy.produce(
                          actor,
                          'summon',
                          command.ast,
                          command.reserved,
                          command.route,
                          command.unitType ?? null,
                      );
            if (result.ok && role !== 'solo') paidReservations[actor] = { ...command.reserved };
            return result;
        }
        function notifyProduced(actor, command, result) {
            if (command?.kind === 'releaseAll' && result.ok) {
                for (const wave of result.waves) onProduce(actor, null, wave);
            } else if (['produce', 'release'].includes(command?.kind) && result.ok)
                onProduce(actor, command.ast ?? null, result);
        }
        function authoritative(actor, command, requestId = 0) {
            const adult = role === 'solo' && economy.adultMode && actor === 0;
            const result = validCommand(command, adult) ? execute(actor, command) : invalid();
            if (role === 'host') {
                if (result.ok) {
                    const entry = {
                        kind: 'commit',
                        actor,
                        command,
                        requestId,
                        tick: battle.tick,
                        seq: ++seq,
                        actual: result.actual ?? 0,
                        nextGoal: economy.sides[actor].targets.summon,
                    };
                    if (requestId) lastReply = entry;
                    transmit(entry);
                } else if (requestId) {
                    lastReply = { kind: 'reject', requestId, reason: result.reason };
                    transmit(lastReply);
                }
            }
            notifyProduced(actor, command, result);
            return result;
        }
        function settle(id, result) {
            if (pending?.id !== id) return;
            clearTimeout(pending.timer);
            const previous = pending;
            pending = null;
            previous.resolve(result);
        }
        function submit(command) {
            if (!ready || closed || battle.winner >= 0) return failed('경기에 입력할 수 없습니다.');
            if (role !== 'guest') return authoritative(side, command);
            if (pending) return Promise.resolve(failed('이전 명령을 처리하고 있습니다.'));
            if (!validCommand(command)) return Promise.resolve(invalid());
            return new Promise((resolve) => {
                const id = ++guestRequest;
                pending = {
                    id,
                    resolve,
                    timer: setTimeout(
                        () => stop('경기 명령에 대한 응답 시간이 지났습니다.'),
                        timeoutMs,
                    ),
                };
                transmit({ kind: 'request', requestId: id, command });
            });
        }
        function tick() {
            economy.tick(dt);
            battle.step(dt);
        }
        function drain() {
            while (!closed && queue[0]?.tick === battle.tick) {
                const entry = queue.shift();
                if (entry.kind === 'checkpoint') {
                    if (entry.hash !== checkpoint(battle, economy))
                        stop('두 기기의 경기 상태가 달라져 종료했습니다.');
                    continue;
                }
                const applied = execute(entry.actor, entry.command);
                if (
                    !applied.ok ||
                    (applied.actual ?? 0) !== entry.actual ||
                    economy.sides[entry.actor].targets.summon !== entry.nextGoal
                ) {
                    stop('양측의 명령 적용 결과가 달라져 경기를 종료했습니다.');
                    return;
                }
                seq = entry.seq;
                if (entry.actor === side) settle(entry.requestId, applied);
                notifyProduced(entry.actor, entry.command, applied);
            }
        }
        // GameKit owns catch-up. One advance publishes at most one simulation boundary.
        function step() {
            if (!ready || closed) return held;
            if (role === 'guest') {
                drain();
                if (closed || battle.winner !== -1 || battle.tick >= watermark) return held;
                tick();
                drain();
                const ackDue = time.fires(timers.ack, cadence.ackMs) > 0;
                timers.ack = time.everyOnce(timers.ack, cadence.ackMs);
                if (!closed && (ackDue || battle.winner !== -1)) {
                    guestAck = battle.tick;
                    transmit({ kind: 'seen', tick: guestAck });
                }
                return advanced;
            }
            if (battle.winner !== -1 || (role === 'host' && battle.tick - guestAck >= maxLead))
                return held;
            tick();
            if (role === 'host') {
                const clockDue = time.fires(timers.clock, cadence.clockMs) > 0;
                const checkpointDue = time.fires(timers.checkpoint, cadence.checkpointMs) > 0;
                timers.clock = time.everyOnce(timers.clock, cadence.clockMs);
                timers.checkpoint = time.everyOnce(timers.checkpoint, cadence.checkpointMs);
                if (clockDue || checkpointDue || battle.winner !== -1) {
                    const packet = { kind: 'clock', tick: battle.tick, seq };
                    if (checkpointDue || battle.winner !== -1)
                        packet.hash = checkpoint(battle, economy);
                    transmit(packet);
                }
            }
            return advanced;
        }
        function receive(packet) {
            if (closed || role === 'solo' || packet?.scope !== scope) return;
            if (role === 'host' && packet.kind === 'hello') {
                if (opened && !ready) sendSeed();
                return;
            }
            if (role === 'guest' && packet.kind === 'seed') {
                if (
                    !opened ||
                    ready ||
                    typeof packet.matchId !== 'string' ||
                    packet.matchId.length > 64 ||
                    !whole(packet.seed) ||
                    packet.seed > 0xffffffff ||
                    !formulaModes.get(packet.formulaMode)
                )
                    return;
                if (!battle) {
                    matchId = packet.matchId;
                    formulaMode = packet.formulaMode;
                    initialize(packet.seed);
                }
                if (
                    matchId === packet.matchId &&
                    seed === packet.seed &&
                    formulaMode === packet.formulaMode
                ) {
                    transmit({ kind: 'loaded', formulaMode });
                }
                return;
            }
            if (matchId == null || packet.matchId !== matchId) return;
            if (packet.kind === 'end') {
                stop('상대의 연결이 종료됐습니다.', false);
                return;
            }
            if (role === 'host' && packet.kind === 'loaded') {
                if (!opened || ready) return;
                if (packet.formulaMode !== formulaMode)
                    stop('양쪽의 수식 모드가 일치하지 않아 경기를 시작할 수 없습니다.');
                else if (transmit({ kind: 'go' })) markReady();
                return;
            }
            if (role === 'guest' && packet.kind === 'go') {
                markReady();
                return;
            }
            if (!ready) return;
            const protocolError = () => stop('경기 메시지 순서를 확인할 수 없어 종료했습니다.');
            if (role === 'host') {
                if (packet.kind === 'seen') {
                    if (whole(packet.tick) && packet.tick <= battle.tick)
                        guestAck = Math.max(guestAck, packet.tick);
                    return;
                }
                if (packet.kind !== 'request') return;
                if (!whole(packet.requestId)) return protocolError();
                if (packet.requestId === lastRequest && lastReply) {
                    transmit(lastReply);
                    return;
                }
                if (packet.requestId < lastRequest) return;
                if (packet.requestId !== lastRequest + 1) return protocolError();
                lastRequest = packet.requestId;
                authoritative(1, packet.command, lastRequest);
                return;
            }
            if (packet.kind === 'reject') {
                settle(packet.requestId, failed(packet.reason));
                return;
            }
            if (packet.kind === 'clock') {
                if (
                    !whole(packet.tick) ||
                    packet.seq !== receivedSeq ||
                    packet.tick < lastPacketTick ||
                    packet.tick > battle.tick + maxLead
                )
                    return protocolError();
                if (packet.hash !== undefined)
                    queue.push({ kind: 'checkpoint', tick: packet.tick, hash: packet.hash });
            } else if (packet.kind === 'commit') {
                if (!whole(packet.seq) || !whole(packet.tick)) return protocolError();
                if (packet.seq <= receivedSeq) return;
                if (
                    packet.seq !== receivedSeq + 1 ||
                    packet.tick < lastPacketTick ||
                    packet.tick > battle.tick + maxLead ||
                    ![0, 1].includes(packet.actor) ||
                    !validCommand(packet.command)
                )
                    return protocolError();
                receivedSeq = packet.seq;
                queue.push(packet);
            } else return;
            if (queue.length > 256) return protocolError();
            lastPacketTick = packet.tick;
            watermark = packet.tick;
            drain();
        }

        return {
            role,
            side,
            open,
            close,
            receive,
            step,
            disconnect: () => stop('연결이 끊겨 경기를 종료했습니다.', false),
            produce: (ast, reserved = {}, route = 'bridge', unitType = null) =>
                submit({
                    kind: 'produce',
                    unitType,
                    ast,
                    reserved,
                    route,
                    goal: economy?.sides[side].targets.summon,
                }),
            hold: (ast, reserved = {}, unitType = null) =>
                submit({
                    kind: 'hold',
                    unitType,
                    ast,
                    reserved,
                    route: 'bridge',
                    goal: economy?.sides[side].targets.summon,
                }),
            release: (slot, route = 'bridge') => submit({ kind: 'release', slot, route }),
            releaseAll: (route = 'bridge') => submit({ kind: 'releaseAll', route }),
            assign: (mine, delta) => submit({ kind: 'assign', mine, delta }),
            researchStart: (type, reserved = {}) =>
                submit({ kind: 'researchStart', type, reserved }),
            researchSubmit: (attempt, index, ast) =>
                submit({ kind: 'researchSubmit', attempt, index, ast }),
            researchCancel: (attempt) => submit({ kind: 'researchCancel', attempt }),
            surrender: () => submit({ kind: 'surrender' }),
            get learning() {
                return learningState();
            },
            get battle() {
                return battle;
            },
            get economy() {
                return economy;
            },
            get formulaMode() {
                return formulaMode;
            },
            get ready() {
                return ready && !closed;
            },
            get pace() {
                // A long network wait can outlive the loop's bounded wall-clock debt.
                // Catch up confirmed ticks through GameKit pacing without skipping a
                // simulation boundary or combining its presentation captures.
                if (role !== 'guest' || !battle) return 1;
                const behindMs = time.tickToMs(Math.max(0, watermark - battle.tick));
                return behindMs > cadence.clockMs ? Math.max(0.25, cadence.clockMs / behindMs) : 1;
            },
            get pending() {
                return !!pending;
            },
        };
    }
    return Object.freeze({ create, tickRate: time.tickRate, stepMs: time.stepMs });
})();
