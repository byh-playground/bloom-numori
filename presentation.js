/* Game-owned render fields; GameKit owns interpolation, the display clock and lifetime. */
globalThis.NumoriPresentation = (() => {
    'use strict';
    const { PresentationRuntime, RenderObject } = NumoriGameKit;

    function unitTiming(b, unit, target) {
        target.windup = b.tickTime.remainingMs(unit.timing.windup) / 1000;
        target.recoil = b.tickTime.remainingMs(unit.timing.recoil) / 1000;
        if (unit.type === 'wizard') {
            const cast = b.tacticalStation?.last;
            target.spellCharge = Math.min(
                1,
                b.tickTime.remainingMs(unit.timing.attackCharge) / unit.spec.periodMs,
            );
            target.spellAt = cast?.casterId === unit.id ? cast.time : null;
            target.spellKind = cast?.casterId === unit.id ? cast.kind : null;
        }
        return target;
    }

    class UnitView extends RenderObject {
        static renderSchema = {
            viewKind: this.STEP,
            id: this.STEP,
            side: this.STEP,
            type: this.STEP,
            giantKind: this.STEP,
            route: this.STEP,
            born: this.STEP,
            x: this.POSITION_X,
            y: this.POSITION_Y,
            z: this.POSITION_Z,
            vx: this.LINEAR,
            deathAt: this.STEP,
            landedAt: this.STEP,
            hp: this.LINEAR,
            maxHp: this.STEP,
            researchLevel: this.STEP,
            researchAt: this.STEP,
            facing: this.STEP,
            moving: this.STEP,
            walkDistance: this.LINEAR,
            windup: this.DECAY,
            attack: this.DECAY,
            hit: this.DECAY,
            recoil: this.DECAY,
            braced: this.STEP,
            chargeReady: this.STEP,
            spellCharge: this.LINEAR,
            spellAt: this.STEP,
            spellKind: this.STEP,
            lastBlockTime: this.STEP,
            'spec.range': this.STEP,
            'special.phase': this.STEP,
            'special.startTick': this.STEP,
            'special.endTick': this.STEP,
            'special.centerX': this.STEP,
            'special.centerY': this.STEP,
            'special.aimX': this.STEP,
            'special.aimY': this.STEP,
            'special.gauge': this.STEP,
            'special.released': this.STEP,
            'special.roll.angle': this.LINEAR,
            'target.id': this.STEP,
            'target.x': this.LINEAR,
            'target.y': this.LINEAR,
            'target.hp': this.STEP,
            'target.isBase': this.STEP,
            'structureTarget.x': this.STEP,
            'structureTarget.y': this.STEP,
            'structureTarget.hp': this.STEP,
        };
    }
    class WorkerView extends RenderObject {
        static renderSchema = {
            viewKind: this.STEP,
            id: this.STEP,
            team: this.STEP,
            x: this.POSITION_X,
            y: this.POSITION_Y,
            phase: this.STEP,
            trip: this.STEP,
            assigned: this.STEP,
            cargo: this.STEP,
            cargoCount: this.STEP,
            wait: this.DECAY,
            walkDistance: this.LINEAR,
        };
    }
    class StructureView extends RenderObject {
        static renderSchema = {
            viewKind: this.STEP,
            id: this.STEP,
            side: this.STEP,
            kind: this.STEP,
            route: this.STEP,
            isBase: this.STEP,
            isStructure: this.STEP,
            x: this.STEP,
            y: this.STEP,
            hp: this.LINEAR,
            maxHp: this.STEP,
            lastShot: this.STEP,
            lastShotKind: this.STEP,
        };
    }
    class StationView extends RenderObject {
        static renderSchema = {
            viewKind: this.STEP,
            x: this.STEP,
            y: this.STEP,
            kind: this.STEP,
            owner: this.STEP,
            claimant: this.STEP,
            progress: this.LINEAR,
            'presence.0': this.STEP,
            'presence.1': this.STEP,
            giantKind: this.STEP,
            nextSpawn: this.STEP,
            'lastRecruit.time': this.STEP,
            'lastRecruit.side': this.STEP,
            'lastRecruit.id': this.STEP,
            'lastRecruit.giantKind': this.STEP,
            'recruits.0': this.STEP,
            'recruits.1': this.STEP,
            serial: this.STEP,
            'last.side': this.STEP,
            'last.casterId': this.STEP,
            'last.kind': this.STEP,
            'last.route': this.STEP,
            'last.time': this.STEP,
            'last.sourceX': this.STEP,
            'last.sourceY': this.STEP,
            'last.x': this.STEP,
            'last.y': this.STEP,
            'last.angle': this.STEP,
            'last.impact.x': this.STEP,
            'last.impact.y': this.STEP,
            'last.impact.time': this.STEP,
        };
    }
    class ProjectileView extends RenderObject {
        static renderSchema = {
            viewKind: this.STEP,
            serial: this.STEP,
            side: this.STEP,
            kind: this.STEP,
            giantKind: this.STEP,
            inFlight: this.STEP,
            x: this.POSITION_X,
            y: this.POSITION_Y,
            z: this.POSITION_Z,
            startX: this.ORIGIN_X,
            startY: this.ORIGIN_Y,
            startZ: this.ORIGIN_Z,
            endX: this.STEP,
            endY: this.STEP,
            age: this.LINEAR,
            duration: this.STEP,
            arcHeight: this.STEP,
            splashRadius: this.STEP,
            'spec.muzzle': this.STEP,
        };
    }
    class SpecialBallView extends RenderObject {
        static renderSchema = {
            viewKind: this.STEP,
            id: this.STEP,
            side: this.STEP,
            x: this.POSITION_X,
            y: this.POSITION_Y,
            vx: this.LINEAR,
            vy: this.LINEAR,
            radius: this.STEP,
            angle: this.LINEAR,
        };
    }
    class EffectView extends RenderObject {
        static renderSchema = {
            viewKind: this.STEP,
            kind: this.STEP,
            x: this.STEP,
            y: this.STEP,
            side: this.STEP,
            born: this.STEP,
            life: this.STEP,
            dx: this.STEP,
            dy: this.STEP,
            seed: this.STEP,
            radius: this.STEP,
            giantKind: this.STEP,
            count: this.STEP,
            type: this.STEP,
            equation: this.STEP,
        };
    }
    class DamageView extends RenderObject {
        static renderSchema = {
            viewKind: this.STEP,
            born: this.STEP,
            amount: this.STEP,
            critical: this.STEP,
            kills: this.STEP,
            x: this.STEP,
            y: this.STEP,
            dx: this.STEP,
            dy: this.STEP,
            style: this.STEP,
            side: this.STEP,
            attackerId: this.STEP,
            targetSide: this.STEP,
            targetId: this.STEP,
            height: this.STEP,
            base: this.STEP,
            spread: this.STEP,
        };
    }
    class WorldView extends RenderObject {
        static renderSchema = {
            viewKind: this.STEP,
            winner: this.STEP,
            'focus.x': this.LINEAR,
            'focus.y': this.LINEAR,
            threat: this.STEP,
            aiWork: this.STEP,
            supply0: this.STEP,
            supply1: this.STEP,
        };
    }

    const unitFields = [
        'id',
        'side',
        'type',
        'giantKind',
        'route',
        'born',
        'x',
        'y',
        'z',
        'vx',
        'deathAt',
        'landedAt',
        'hp',
        'maxHp',
        'researchLevel',
        'researchAt',
        'facing',
        'moving',
        'walkDistance',
        'attack',
        'hit',
        'braced',
        'chargeReady',
        'lastBlockTime',
        'spec',
        'special',
        'target',
        'structureTarget',
    ];
    const workerFields = [
        'id',
        'team',
        'x',
        'y',
        'phase',
        'trip',
        'assigned',
        'cargo',
        'cargoCount',
        'walkDistance',
    ];

    function create({ tickRate, role = 'solo' }) {
        const stepMs = 1000 / tickRate;
        const delayMs = role === 'guest' ? stepMs * 2 : stepMs;
        const runtime = new PresentationRuntime({ stepMs, delayMs, clock: 'bounded' });
        let revision = -1;
        let sequence = 0;
        let nextIdentity = 0;
        let records = new WeakMap();
        let projectedRecords = new Map();
        const entities = [];
        const effects = new Map();
        let initialized = false;
        let finished = false;
        const battle = {
            time: 0,
            winner: -1,
            units: [],
            fallen: [],
            projectiles: [],
            specialBalls: [],
            effects: [],
            damageFx: new Map(),
            bases: [],
            towers: [{}, {}],
            mines: [],
            station: null,
            tacticalStation: null,
            focus: { x: 1500, y: 900 },
            threat: [false, false],
        };
        const economy = {
            time: 0,
            config: { digSeconds: 0 },
            mines: [{}, {}],
            aiWork: null,
            sides: [0, 1].map(() => ({ workers: [], stats: { lastSupply: {} } })),
        };
        const scene = { battle, economy, routeCue: null };
        const emptyScene = { routeCue: null };
        const worldSource = { viewKind: 'world' };

        function record(source, type, kind) {
            const registry = source.viewId == null ? records : projectedRecords;
            const key = source.viewId ?? source;
            let entity = registry.get(key);
            if (!entity) {
                entity = {
                    id: kind + ':' + ++nextIdentity,
                    generation: 0,
                    type,
                    source: { viewKind: kind },
                };
                registry.set(key, entity);
            } else {
                delete entity.initialSource;
                delete entity.initialTimeMs;
            }
            entities.push(entity);
            return entity.source;
        }

        function copy(source, target, fields) {
            for (const field of fields) target[field] = source[field];
        }

        function capture(source, nowMs, reset = false) {
            if (!source?.battle || !source.economy)
                throw new TypeError('Presentation needs a match scene.');
            if (reset) {
                revision++;
                sequence = 0;
                records = new WeakMap();
                projectedRecords = new Map();
                effects.clear();
                battle.towers = [{}, {}];
                battle.station = null;
                battle.tacticalStation = null;
                nextIdentity = 0;
                finished = false;
            } else if (!initialized) {
                throw new Error('Reset the presentation before capturing match ticks.');
            }
            const b = source.battle;
            const e = source.economy;
            const timeMs = b.tick * stepMs;
            entities.length = 0;
            const recordFor = (source) =>
                source.viewId == null ? records.get(source) : projectedRecords.get(source.viewId);
            for (const list of [b.units, b.fallen]) {
                for (const unit of list) {
                    if (list === b.units && unit.hp <= 0) continue;
                    const target = record(unit, UnitView, 'unit');
                    copy(unit, target, unitFields);
                    if (unit.viewId == null) unitTiming(b, unit, target);
                    else
                        copy(unit, target, [
                            'windup',
                            'recoil',
                            'spellCharge',
                            'spellAt',
                            'spellKind',
                        ]);
                }
            }
            for (const side of e.sides) {
                for (const worker of side.workers) {
                    const target = record(worker, WorkerView, 'worker');
                    copy(worker, target, workerFields);
                    target.wait = worker.waitMs / 1000;
                }
            }
            for (const structure of b.defenders) {
                const target = record(structure, StructureView, 'structure');
                Object.assign(target, structure);
            }
            if (b.station) Object.assign(record(b.station, StationView, 'station'), b.station);
            if (b.tacticalStation)
                Object.assign(
                    record(b.tacticalStation, StationView, 'tacticalStation'),
                    b.tacticalStation,
                );
            function captureShot(shot, inFlight) {
                const isNew = !recordFor(shot);
                const target = record(shot, ProjectileView, 'projectile');
                Object.assign(target, shot);
                target.inFlight = inFlight;
                target.age = Math.min(shot.duration, shot.age);
                target.startZ = shot.spec?.muzzle ?? 4;
                if (isNew) recordFor(shot).initialTimeMs = timeMs - shot.age * 1000;
            }
            for (const ball of b.specialBalls ?? [])
                Object.assign(record(ball, SpecialBallView, 'specialBall'), ball);
            for (const shot of b.projectiles) captureShot(shot, true);
            // STEP retains inFlight=true while the last pose reaches its impact point, then
            // switches it off at that exact display tick. No extra visible lifetime is added.
            for (const shot of b.finishedProjectiles) captureShot(shot, false);
            for (const effect of b.effects) {
                const isNew = !recordFor(effect);
                const target = record(effect, EffectView, 'effect');
                Object.assign(target, effect);
                // Birth is emitted by the simulation; age counters cannot infer intra-tick creation.
                if (isNew) {
                    const entity = recordFor(effect);
                    entity.initialSource = target;
                    entity.initialTimeMs = Math.min(timeMs, target.born * 1000);
                }
            }
            for (const damage of b.damageFx.values()) {
                const isNew = !recordFor(damage);
                const target = record(damage, DamageView, 'damage');
                Object.assign(target, damage);
                if (isNew) {
                    const entity = recordFor(damage);
                    entity.initialSource = target;
                    entity.initialTimeMs = Math.min(timeMs, target.born * 1000);
                }
            }
            Object.assign(worldSource, {
                winner: b.winner,
                focus: b.focus,
                threat: b.threat,
                aiWork: e.aiWork,
                supply0: e.sides[0].stats.lastSupply,
                supply1: e.sides[1].stats.lastSupply,
            });
            entities.push({ id: 'world', generation: 0, type: WorldView, source: worldSource });
            // These definitions contain only fixed mine coordinates and the mining duration.
            economy.mines = e.mines;
            economy.config.digSeconds = e.config.digMs / 1000;
            runtime.capture(
                {
                    revision,
                    sequence: sequence++,
                    timeMs,
                    mode: reset ? 'reset' : 'continuous',
                    entities,
                },
                nowMs,
            );
            const live = new Set(entities);
            for (const [id, entity] of projectedRecords) {
                if (!live.has(entity)) projectedRecords.delete(id);
            }
            initialized = true;
            if (b.winner >= 0 && !finished) {
                runtime.finish({ tailMs: 2000 }, nowMs);
                finished = true;
            }
        }

        function frame(nowMs, routeCue) {
            scene.routeCue = routeCue;
            if (!initialized) {
                emptyScene.routeCue = routeCue;
                return emptyScene;
            }
            const current = runtime.frame(nowMs);
            const time = current.timeMs / 1000;
            battle.time = economy.time = time;
            battle.units.length = battle.fallen.length = 0;
            battle.projectiles.length = battle.effects.length = battle.specialBalls.length = 0;
            battle.damageFx.clear();
            battle.bases.length = battle.mines.length = 0;
            for (const side of economy.sides) side.workers.length = 0;
            const liveEffects = new Set();
            current.forEach((model, id) => {
                switch (model.viewKind) {
                    case 'unit':
                        if (model.deathAt != null) battle.fallen.push(model);
                        else battle.units.push(model);
                        break;
                    case 'worker':
                        economy.sides[model.team].workers.push(model);
                        break;
                    case 'projectile':
                        if (model.inFlight) battle.projectiles.push(model);
                        break;
                    case 'specialBall':
                        battle.specialBalls.push(model);
                        break;
                    case 'structure':
                        if (model.isBase) battle.bases[model.side] = model;
                        else battle.towers[model.side][model.route] = model;
                        break;
                    case 'tacticalStation':
                        battle.tacticalStation = model;
                        break;
                    case 'station':
                        battle.station = model;
                        battle.mines.push(model);
                        break;
                    case 'effect': {
                        // Render models are borrowed read-only; derived age belongs to our record.
                        let effect = effects.get(id);
                        if (!effect) effects.set(id, (effect = {}));
                        Object.assign(effect, model, {
                            age: Math.max(0, Math.min(model.life, time - model.born)),
                        });
                        battle.effects.push(effect);
                        liveEffects.add(id);
                        break;
                    }
                    case 'damage':
                        battle.damageFx.set(id, model);
                        break;
                    case 'world':
                        battle.winner = model.winner;
                        battle.focus = model.focus;
                        battle.threat = model.threat;
                        economy.aiWork = model.aiWork;
                        economy.sides[0].stats.lastSupply = model.supply0;
                        economy.sides[1].stats.lastSupply = model.supply1;
                        break;
                }
            });
            for (const id of effects.keys()) if (!liveEffects.has(id)) effects.delete(id);
            return scene;
        }

        return {
            capture,
            reset(source, nowMs) {
                capture(source, nowMs, true);
                return frame(nowMs, source.routeCue);
            },
            frame,
            setPaused(paused, nowMs) {
                if (initialized) runtime.setRate(paused ? 0 : 1, nowMs);
            },
            get diagnostics() {
                return {
                    tickRate,
                    stepMs,
                    delayMs,
                    initialized,
                    tracks: runtime.size,
                    timeMs: battle.time * 1000,
                };
            },
        };
    }
    function createSimulationProjection() {
        const ids = new WeakMap();
        let nextId = 0;

        function render(source, type) {
            let viewId = ids.get(source);
            if (viewId == null) ids.set(source, (viewId = ++nextId));
            const view = { viewId };
            for (const field of Object.keys(type.renderSchema)) {
                if (field === 'viewKind') continue;
                const path = field.split('.');
                let from = source;
                for (const key of path) from = from?.[key];
                if (from === undefined) continue;
                let target = view;
                for (const key of path.slice(0, -1)) target = target[key] ??= {};
                target[path.at(-1)] = from;
            }
            return view;
        }
        const each = (rows, type) => rows.map((entry) => render(entry, type));
        const pick = (source, keys) => Object.fromEntries(keys.map((key) => [key, source[key]]));

        return (battle, economy, learning) => {
            const unit = (source) => unitTiming(battle, source, render(source, UnitView));
            return {
                battle: {
                    ...pick(battle, [
                        'tick',
                        'time',
                        'winner',
                        'counts',
                        'totals',
                        'giantCounts',
                        'researchLevels',
                        'stats',
                        'focus',
                        'threat',
                    ]),
                    capacityUsed: [battle.reservedPopulation(0), battle.reservedPopulation(1)],
                    defenders: each(battle.defenders, StructureView),
                    mines: battle.mines,
                    station: battle.station && render(battle.station, StationView),
                    tacticalStation:
                        battle.tacticalStation && render(battle.tacticalStation, StationView),
                    units: battle.units.map(unit),
                    fallen: battle.fallen.map(unit),
                    projectiles: each(battle.projectiles, ProjectileView),
                    finishedProjectiles: each(battle.finishedProjectiles, ProjectileView),
                    specialBalls: each(battle.specialBalls, SpecialBallView),
                    effects: each(battle.effects, EffectView),
                    damageFx: each([...battle.damageFx.values()], DamageView),
                },
                economy: {
                    ...pick(economy, ['time', 'aiWork']),
                    sides: economy.sides.map((side) => ({
                        ...pick(side, [
                            'inventory',
                            'targets',
                            'summonWitness',
                            'held',
                            'equalsNextMs',
                            'research',
                            'researchResult',
                            'accuracy',
                            'eliteReady',
                            'boostUntil',
                            'kidStage',
                            'kidOp',
                            'adultQuestion',
                            'stats',
                        ]),
                        pendingCombinations: { length: side.pendingCombinations.length },
                        workers: side.workers.map((source) => ({
                            ...render(source, WorkerView),
                            waitMs: source.waitMs,
                        })),
                    })),
                },
                learning,
            };
        };
    }
    return Object.freeze({ create, unitTiming, createSimulationProjection });
})();
