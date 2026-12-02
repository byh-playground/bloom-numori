globalThis.Battle = (() => {
    'use strict';
    // Distances are world units. Troops share the same population and production cost.
    // Shared combat scale; per-role factors preserve the intended matchup.
    const combatBaseline = Object.freeze({ hp: 100, damage: 10 });
    const combatInteger = (value) => (value > 0 ? Math.max(1, Math.round(value)) : 0);
    const combatStats = (hpFactor, damageFactor, criticalChance = 0) => ({
        hp: combatInteger(combatBaseline.hp * hpFactor),
        damage: combatInteger(combatBaseline.damage * damageFactor),
        criticalChance,
    });
    const settings = {
        tickRate: 10,
        width: 3000,
        height: 1800,
        armyLimit: 1000,
        hqHp: combatBaseline.hp * 14,
        hqRadius: 66,
        siegeDamage: 0.34,
        criticalMultiplier: 2,
        captureRadius: 116,
        captureSeconds: 30,
        tacticCaptureSeconds: 12,
        tacticRespawnSeconds: 28,
        giantRespawn: 28,
        cellSize: 40,
        scanPeriodMs: 367,
        windupMs: 120,
        maxEffects: 180,
        chargeDistance: 56,
        guardReach: 39,
    };
    const defense = {
        base: {
            radius: settings.hqRadius,
            hp: settings.hqHp,
            range: 220,
            damage: combatBaseline.damage * 2.5,
            criticalChance: 0,
            periodMs: 200,
            shotSpeed: 520,
            muzzle: 46,
            push: 5,
        },
        tower: {
            radius: 41,
            ...combatStats(7.5, 2),
            range: 200,
            periodMs: 200,
            shotSpeed: 520,
            muzzle: 49,
            push: 5,
        },
    };
    const mortar = { interval: 5, radius: 38, arcHeight: 72, minFlight: 0.48, flightSpeed: 380 };
    // Both the map painter and movement use the same west-to-east road centers.
    const routes = {
        upper: [
            { x: 360, y: 900 },
            { x: 475, y: 900 },
            { x: 960, y: 580 },
            { x: 1500, y: 580 },
            { x: 2040, y: 580 },
            { x: 2525, y: 900 },
            { x: 2640, y: 900 },
        ],
        bridge: [
            { x: 360, y: 900 },
            { x: 1500, y: 900 },
            { x: 2640, y: 900 },
        ],
        supply: [
            { x: 360, y: 900 },
            { x: 475, y: 900 },
            { x: 960, y: 1220 },
            { x: 1500, y: 1220 },
            { x: 2040, y: 1220 },
            { x: 2525, y: 900 },
            { x: 2640, y: 900 },
        ],
    };
    // Each match owns a fixed map. The route coordinates are shared with rendering,
    // but absent lanes have no road, tower, capture point or movement destination.
    function mapLayout(active = Object.keys(routes)) {
        if (
            !Array.isArray(active) ||
            !active.includes('bridge') ||
            active.some((route) => !Object.hasOwn(routes, route)) ||
            new Set(active).size !== active.length ||
            (active.includes('supply') && !active.includes('upper'))
        )
            throw new RangeError('Invalid battlefield routes');
        const selected = Object.freeze(
            Object.fromEntries(Object.entries(routes).filter(([route]) => active.includes(route))),
        );
        const full = active.length === Object.keys(routes).length;
        const minY = full
            ? 0
            : Math.min(
                  ...Object.values(selected)
                      .flat()
                      .map((point) => point.y),
              ) - 360;
        const maxY = full
            ? settings.height
            : Math.max(
                  ...Object.values(selected)
                      .flat()
                      .map((point) => point.y),
              ) + 380;
        return Object.freeze({
            routes: selected,
            activeRoutes: Object.freeze(active.slice()),
            bounds: Object.freeze({ minY, maxY, height: maxY - minY }),
        });
    }
    const types = {
        archer: {
            name: '궁병',
            ...combatStats(0.6, 0.9, 0.15),
            periodMs: 940,
            range: 145,
            speed: 43,
            push: 3,
            shot: 'arrow',
            shotSpeed: 350,
        },
        shield: {
            name: '방패병',
            ...combatStats(2.4, 1.2),
            periodMs: 1000,
            range: 21,
            speed: 52,
            push: 7,
            impactMass: 200,
            guard: 0.36,
            arrowGuard: 0.05,
        },
        charger: {
            name: '돌격병',
            ...combatStats(1, 0.9, 0.35),
            periodMs: 930,
            range: 25,
            speed: 95,
            impactMass: 140,
            push: 10,
            charge: 33,
            artilleryDamageMultiplier: 1.75,
        },
        spear: {
            name: '창병',
            ...combatStats(0.9, 0.8, 0.35),
            periodMs: 950,
            range: 51,
            speed: 50,
            push: 20,
            brace: true,
        },
        thrower: {
            name: '투척병',
            ...combatStats(0.75, 1.1),
            periodMs: 1660,
            range: 111,
            speed: 45,
            push: 8,
            shot: 'stone',
            shotSpeed: 202,
            blast: 20,
            shieldDamageMultiplier: 2.2,
        },
    };
    const specialTypes = Object.freeze({
        blast: { name: '폭발병', description: '폭발 후 반동 이탈', count: 2, affinity: ['charger','thrower'], ...combatStats(3,4.5), radius: 12, impactMass: 250, range: 70, speed: 70, periodMs: 1000, push: 0, visualScale: 0.35, ability: { kind: 'blast', radius: 100, windupMs: 500, recoverMs: 1400, recoilSpeed: 220, lift: 260, push: 35 } },
        flame: { name: '화염병', description: '부채꼴 지속 화염', count: 2, affinity: ['archer','thrower'], ...combatStats(2,1), radius: 10, impactMass: 150, range: 175, speed: 45, periodMs: 1000, push: 0, visualScale: 0.32, ability: { kind: 'flame', length: 175, arcDegrees: 30, turnDegreesPerSecond: 90, sustain: { durationMs: 1000, tickMs: 200, cooldownMs: 1000 } } },
        electric: { name: '전격병', description: '최대 4명 지속 연쇄 전기', count: 2, affinity: ['archer','spear'], ...combatStats(1.8,0.8), radius: 10, impactMass: 150, range: 200, speed: 45, periodMs: 1000, push: 0, visualScale: 0.32, ability: { kind: 'electric', links: 4, bounceRange: 100, sustain: { durationMs: 1000, tickMs: 200, cooldownMs: 1000 } } },
        gunner: { name: '기관총병', description: '7연사 후 재장전', count: 3, affinity: ['archer','charger'], ...combatStats(1.5,1.6), radius: 10, impactMass: 150, range: 220, speed: 40, periodMs: 1000, push: 0, visualScale: 0.32, ability: { kind: 'gunner', sustain: { windupMs: 100, durationMs: 1400, tickMs: 200, cooldownMs: 600 } } },
        roller: { name: '철구병', description: '가속 구르기와 실제 충돌 피해', count: 1, affinity: ['shield','charger'], ...combatStats(5.5,0), radius: 21, impactMass: 650, range: 0, speed: 220, periodMs: 1000, push: 0, visualScale: 42/138, ability: { kind: 'roller', topSpeed: 220, launchSpeedRatio: 0.5, drag: 0.6, turnRateSlow: 180, turnRateTop: 45, wallRestitution: 0.6, damagePerImpulse: 0.002, rehitMs: 500, liftRatio: 0.5 } },
        leaper: { name: '도약병', description: '물리 도약 후 착지 광역 타격', count: 2, affinity: ['spear','charger'], ...combatStats(3,4), radius: 12, impactMass: 240, range: 27, speed: 58, periodMs: 1000, push: 10, visualScale: 0.35, ability: { kind: 'leap', range: 160, windupMs: 400, lift: 300, radius: 80, damage: 40, push: 30, recoverMs: 500, cooldownMs: 1500 } },
        sweeper: { name: '휩쓸기병', description: '평타 4회 후 양주먹 휩쓸기', count: 1, affinity: ['shield','spear'], ...combatStats(6.5,4.5), radius: 23, impactMass: 550, range: 40, speed: 48, periodMs: 650, push: 12, visualScale: 0.45, ability: { kind: 'sweep', every: 5, splashRadius: 25, splashRatio: 0.5, radius: 115, windupMs: 500, activeMs: 500, recoverMs: 300, push: 32 } },
        bowler: { name: '볼링병', description: '평타 4회 후 볼링공 투구', count: 1, affinity: ['shield','thrower'], ...combatStats(5,4), radius: 21, impactMass: 500, range: 40, speed: 48, periodMs: 650, push: 12, visualScale: 0.42, ability: { kind: 'bowl', every: 5, splashRadius: 25, splashRatio: 0.5, windupMs: 300, swingMs: 200, followMs: 300, ball: { radius: 37*0.42, mass: 900, speed: 420, drag: 0.8, curve: 0.7, hookMs: 1100, wallRestitution: 0.72, damagePerImpulse: 0.002, damageCap: 60, rehitMs: 600, minHitSpeed: 50, lifeMs: 4800, liftRatio: 0.5 } } },
    });
    const allTypes = Object.freeze({ ...types, ...specialTypes });
    const specialKeys = Object.keys(specialTypes);
    const combinationWeights = (a,b) => specialKeys.map(type=>({type,weight:1+2*Number(specialTypes[type].affinity.includes(a))+2*Number(specialTypes[type].affinity.includes(b)),count:specialTypes[type].count}));
    function drawCombination(a,b,value){
        const pool=combinationWeights(a,b);
        let ticket=Math.floor(value*pool.reduce((n,e)=>n+e.weight,0));
        return pool.find(e=>(ticket-=e.weight)<0).type;
    }
    const giants = {
        bulwark: {
            name: '방패 거인',
            role: '방패 휩쓸기',
            unitType: 'shield',
            radius: 24,
            ...combatStats(12, 5),
            periodMs: 950,
            range: 34,
            speed: 43,
            push: 24,
            impactMass: 800,
            guard: 0.5,
            blast: 56,
        },
        breaker: {
            name: '공성 거인',
            role: '타워 돌파',
            unitType: 'spear',
            radius: 22,
            ...combatStats(7.5, 8),
            periodMs: 1150,
            range: 45,
            speed: 52,
            push: 32,
            impactMass: 600,
            siegePower: 2.3,
            blast: 66,
        },
        lobber: {
            name: '투석 거인',
            role: '원거리 폭발',
            unitType: 'thrower',
            radius: 21,
            ...combatStats(6, 6),
            periodMs: 1550,
            range: 160,
            speed: 42,
            push: 21,
            impactMass: 600,
            shot: 'stone',
            shotSpeed: 250,
            blast: 80,
        },
    };
    // The three cumulative upgrades describe actual capabilities, not flat level bonuses.
    const research = Object.freeze({
        shield: [
            { name: '강철 방패', detail: '체력 ×1.5', factors: { hp: 1.5 } },
            { name: '중량 장갑', detail: '질량 ×2', factors: { impactMass: 2 } },
            { name: '수호 전열', detail: '화살 보호 범위 ×2', values: { guardReach: 2 } },
        ],
        archer: [
            { name: '장궁', detail: '사거리 ×1.5', factors: { range: 1.5 } },
            { name: '속사', detail: '공격 속도 ×2', factors: { periodMs: 0.5 } },
            { name: '관통 화살', detail: '일직선 최대 3명', values: { pierce: 3 } },
        ],
        spear: [
            { name: '강철 창', detail: '공격력 ×2', factors: { damage: 2 } },
            { name: '강철 전열', detail: '돌격 저지 충격 ×2', values: { braceForce: 2 } },
            { name: '관통 찌르기', detail: '최대 3명 동시 찌르기', values: { cleave: 3 } },
        ],
        charger: [
            { name: '강습', detail: '돌격 넉백 ×1.5', values: { chargeForce: 1.5 } },
            { name: '질주', detail: '이동 속도 ×1.5', factors: { speed: 1.5 } },
            { name: '연쇄 충격', detail: '충돌 전달 충격 ×1.5', values: { chainForce: 1.5 } },
        ],
        thrower: [
            { name: '대형 포탄', detail: '폭발 반경 ×2', factors: { blast: 2 } },
            { name: '장거리 투척', detail: '사거리 ×1.5', factors: { range: 1.5 } },
            { name: '분출 폭탄', detail: '폭발 띄우기 강화', values: { blastLift: 2 } },
        ],
    });
    const tactics = Object.freeze({
        meteor: {
            name: '운석 낙하',
            detail: '운석이 떨어져 광역 피해와 띄우기',
            radius: 150,
            damage: combatBaseline.damage * 6,
            push: 50,
            windupMs: 500,
        },
        lightning: {
            name: '연쇄 번개',
            detail: '가까운 적에게 차례로 번개가 전이',
            jumpRadius: 125,
            damage: combatBaseline.damage * 3.5,
            maxHits: 20,
            intervalMs: 100,
        },
        blackhole: {
            name: '블랙홀',
            detail: '적을 끌어모은 뒤 압축 폭발',
            radius: 180,
            damage: combatBaseline.damage * 4.5,
            push: 40,
            pullSpeed: 240,
            windupMs: 900,
        },
        laser: {
            name: '섬멸 광선',
            detail: '가장 많은 적을 맞히는 직선 관통',
            halfLength: 250,
            halfWidth: 45,
            damage: combatBaseline.damage * 5,
            windupMs: 300,
        },
        tornado: {
            name: '화염 회오리',
            detail: '전진하는 회오리가 적에게 반복 피해',
            radius: 100,
            distance: 300,
            durationMs: 1600,
            intervalMs: 400,
            damage: combatBaseline.damage * 2,
        },
    });
    function tacticPosition(spell, ageMs) {
        if (spell.kind !== 'tornado') return { x: spell.x, y: spell.y };
        const spec = tactics.tornado;
        const p = clamp(ageMs / spec.durationMs, 0, 1);
        const start = clamp(
            spell.x - ((spell.side === 0 ? 1 : -1) * spec.distance) / 2,
            0,
            settings.width,
        );
        const end = clamp(
            spell.x + ((spell.side === 0 ? 1 : -1) * spec.distance) / 2,
            0,
            settings.width,
        );
        return { x: start + (end - start) * p, y: spell.y };
    }
    function inLaser(unit, spell) {
        const spec = tactics.laser;
        const dx = unit.x - spell.x;
        const dy = unit.y - spell.y;
        const cos = Math.cos(spell.angle);
        const sin = Math.sin(spell.angle);
        return (
            Math.abs(dx * cos + dy * sin) <= spec.halfLength &&
            Math.abs(-dx * sin + dy * cos) <= spec.halfWidth
        );
    }
    const blankResearch = () => Object.fromEntries(Object.keys(types).map((type) => [type, 0]));
    function researchedSpec(base, type, level) {
        if (!level) return base;
        const spec = { ...base };
        for (const upgrade of research[type].slice(0, level)) {
            for (const [stat, factor] of Object.entries(upgrade.factors ?? {}))
                spec[stat] = combatInteger((spec[stat] ?? 100) * factor);
            Object.assign(spec, upgrade.values);
        }
        return spec;
    }
    const roles = Object.freeze({
        archer: {
            description: '뒤에서 화살을 쏴요. 적이 붙으면 장전하면서 물러나요.',
            strongAgainst: ['spear'],
        },
        shield: {
            description: '앞에서 날아오는 화살을 막고, 바로 뒤 아군을 지켜요.',
            strongAgainst: ['archer'],
        },
        charger: {
            description: '빠르게 접근해 돌을 던지는 적을 제압해요.',
            strongAgainst: ['thrower'],
        },
        spear: { description: '긴 창으로 돌격을 멈추고 역습해요.', strongAgainst: ['charger'] },
        thrower: {
            description: '뭉친 적에게 돌을 던져 여럿을 한꺼번에 때려요.',
            strongAgainst: ['shield'],
        },
    });
    const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
    function distance2(a, b) {
        const dx = a.x - b.x,
            dy = a.y - b.y;
        return dx * dx + dy * dy;
    }
    const emptyCounts = () => Object.fromEntries(Object.keys(allTypes).map((key) => [key, 0]));
    function structure(tickTime, kind, id, x, y, side, route) {
        const spec = defense[kind];
        return {
            kind,
            id,
            x,
            y,
            side,
            route,
            isBase: kind === 'base',
            isStructure: true,
            radius: spec.radius,
            hp: spec.hp,
            maxHp: spec.hp,
            attackCharge: tickTime.start(spec.periodMs),
            lastShot: null,
            lastShotKind: null,
            shotCount: 0,
        };
    }
    // Gameplay owns impulses and vertical motion; GameKit solves swept horizontal contacts.
    class ImpactMotion {
        static profiles = {
            arrow: [0.85, 0, 50],
            blocked: [0.7, 0, 60],
            melee: [1, 0, 0],
            thrust: [0.85, 0, 0],
            charge: [1, 0.55, 0],
            brace: [0.8, 0.55, 0],
            blast: [1.8, 0.65, 110],
            defenseBlast: [2.2, 0.65, 240],
            giantBlast: [1.2, 0.6, 0],
            bolt: [1.2, 0, 100],
        };
        constructor(field) {
            this.field = field;
            this.sdk = globalThis.NumoriPhysicsSDK;
            const { ObstacleField, SurfaceMotion, ContactSolver, ContactEvent, SOFT, SOLID } =
                this.sdk;
            this.fp = 100;
            this.minY = field.layout.bounds.minY;
            this.obstacles = new ObstacleField({
                width: 3000,
                height: field.layout.bounds.height,
                fixedPoint: this.fp,
            });
            this.solver = new ContactSolver({
                surface: new SurfaceMotion(this.obstacles),
                fixedPoint: this.fp,
                remainderScale: 10000,
                maxZeroTimeRepeats: 32,
                cellSize: 40,
                pairBudget: 160,
                restitution: 0.25,
            });
            this.solver.setRelations(
                4,
                Uint8Array.of(
                    SOFT,
                    SOLID,
                    SOLID,
                    SOLID,
                    SOLID,
                    SOFT,
                    SOLID,
                    SOLID,
                    SOLID,
                    SOLID,
                    SOLID,
                    SOLID,
                    SOLID,
                    SOLID,
                    SOLID,
                    SOLID,
                ),
            );
            this.event = new ContactEvent();
            this.fallen = [];
            this.bodies = [];
            this.obstacleKey = null;
            this.stats = { airborne: 0, launches: 0, landings: 0, transfers: 0, maxHeight: 0 };
        }
        mass(u) {
            return u.spec?.impactMass ?? (u.isStructure ? 700 : 100);
        }
        driven(u) {
            return (u.z ?? 0) > 0.3 || (u.vz ?? 0) > 0 || Math.hypot(u.vx, u.vy) > 85;
        }
        prepare() {
            for (const list of [this.field.units, this.fallen])
                for (const u of list) {
                    u.impactStartX = u.x;
                    u.impactStartY = u.y;
                }
        }
        hit(target, source, push, style, critical, impact) {
            const dead = target.hp <= 0;
            if (!(push > 0) && !dead) return;
            const [gain, lift, projectileMass] =
                this.constructor.profiles[style] ?? this.constructor.profiles.melee;
            const m = this.mass(target),
                M = projectileMass || this.mass(source);
            let dx = target.x - impact.x,
                dy = target.y - impact.y;
            let len = Math.hypot(dx, dy);
            if (len < 0.001) {
                const a = this.field.random(0x16ab0000 + target.id) * Math.PI * 2;
                dx = Math.cos(a);
                dy = Math.sin(a);
                len = 1;
            }
            // J/m, using the same mass-based momentum formula as Rally Frontier.
            const force =
                style === 'charge'
                    ? (source.spec?.chargeForce ?? 1)
                    : style === 'brace'
                      ? (source.spec?.braceForce ?? 1)
                      : 1;
            const liftBoost = /blast/i.test(style) ? (source.spec?.blastLift ?? 1) : 1;
            const maxSpeed = 320 * force;
            const strength = 1.5 * push * 12 * gain * (critical ? 1.2 : 1) * force;
            const referenceSpeed = (strength * M) / (M + 100);
            const limitedStrength = strength * Math.min(1, maxSpeed / Math.max(1, referenceSpeed));
            let speed = (limitedStrength * M) / (M + m);
            if (dead) speed = Math.max(70, speed);
            target.vx += (dx / len) * speed;
            target.vy += (dy / len) * speed;
            const v = Math.hypot(target.vx, target.vy);
            if (v > maxSpeed) {
                target.vx *= maxSpeed / v;
                target.vy *= maxSpeed / v;
            }
            target.chainForce = source.spec?.chainForce ?? 1;
            const grounded = !(target.z > 0) && !(target.vz > 0);
            const vertical = dead
                ? Math.max(100, Math.min(180, speed * 0.65))
                : Math.min(
                      180 * Math.max(force, liftBoost),
                      speed * (critical ? Math.max(lift, 0.32) : lift) * liftBoost,
                  );
            if (grounded && vertical >= 65) {
                target.vz = vertical;
                target.landedAt = null;
                this.stats.launches++;
            }
        }
        attract(target, center, speed, dt) {
            const dx = center.x - target.x;
            const dy = center.y - target.y;
            const distance = Math.hypot(dx, dy);
            if (distance < 1) return;
            const reach = Math.min(speed * Math.sqrt(100 / this.mass(target)), distance / dt);
            const blend = 1 - Math.exp(-12 * dt);
            target.vx += ((dx / distance) * reach - target.vx) * blend;
            target.vy += ((dy / distance) * reach - target.vy) * blend;
        }
        retire(u) {
            u.deathAt = this.field.time;
            u.landedAt = null;
            u.moving = false;
            u.attack = 0;
            u.hit = 1;
            u.timing.windup = 0;
            this.fallen.push(u);
        }
        solve(dt) {
            const F = this.field,
                fp = this.fp,
                S = this.sdk;
            const liveStructures = F.defenders.filter((b) => b.hp > 0);
            const key = liveStructures.map((b) => b.id).join('/');
            if (key !== this.obstacleKey) {
                this.obstacleKey = key;
                this.obstacles.setCircles(
                    liveStructures.map((b) => ({
                        id: Math.abs(b.id),
                        x: b.x,
                        y: b.y - this.minY,
                        r: b.radius,
                    })),
                );
            }
            this.bodies.length = 0;
            for (const u of F.units) if (u.hp > 0) this.bodies.push(u);
            for (const u of this.fallen) this.bodies.push(u);
            const B = this.solver.begin(this.bodies.length, dt);
            for (let i = 0; i < this.bodies.length; i++) {
                const u = this.bodies[i],
                    dead = u.hp <= 0;
                const dynamic =
                    Math.abs(u.vx) + Math.abs(u.vy) > 1 || (u.z ?? 0) > 0 || (u.vz ?? 0) > 0;
                B.x[i] = Math.round((u.impactStartX ?? u.x) * fp);
                B.y[i] = Math.round(((u.impactStartY ?? u.y) - this.minY) * fp);
                B.steerX[i] = Math.round(u.x * fp);
                B.steerY[i] = Math.round((u.y - this.minY) * fp);
                B.ivx[i] = Math.round(u.vx * fp);
                B.ivy[i] = Math.round(u.vy * fp);
                B.rx[i] = u.impactRx ?? 0;
                B.ry[i] = u.impactRy ?? 0;
                B.radius[i] = u.radius ?? 6.5;
                B.mass[i] = this.mass(u);
                B.key[i] = u.id;
                B.group[i] = u.side + (dynamic ? 2 : 0);
                B.z[i] = u.z ?? 0;
                B.softCap[i] = Math.round(B.radius[i] * fp * 0.25);
                B.flags[i] =
                    S.ACTIVE |
                    S.VERTICAL |
                    (dead ? 0 : S.PAIRS | S.SEPARATE) |
                    (dynamic ? S.DYNAMIC : 0);
            }
            while (this.solver.next(this.event)) {
                const ev = this.event;
                const i = ev.i,
                    j = ev.j;
                const chainI = this.bodies[i]?.chainForce ?? 1;
                const chainJ = j >= 0 ? (this.bodies[j]?.chainForce ?? 1) : 1;
                if (
                    j >= 0 &&
                    !ev.stuck &&
                    (chainI > 1 || chainJ > 1) &&
                    (B.flags[i] & S.DYNAMIC || B.flags[j] & S.DYNAMIC) &&
                    this.solver.closing(ev) > 0
                ) {
                    this.solver.exchange(ev, this.solver.restitution, chainJ, chainI);
                } else this.solver.resolve(ev);
                if (j >= 0 && ev.impulse > 0) this.stats.transfers++;
            }
            this.solver.end();
            this.solver.separate();
            let airborne = 0;
            for (let i = 0; i < this.bodies.length; i++) {
                const u = this.bodies[i],
                    oldZ = u.z ?? 0;
                u.x = B.x[i] / fp;
                u.y = B.y[i] / fp + this.minY;
                const tower = F.towers[1 - u.side][u.route];
                const dir = u.side === 0 ? 1 : -1;
                if (
                    u.hp > 0 &&
                    tower.hp > 0 &&
                    (u.impactStartX - tower.x) * dir < 0 &&
                    (u.x - tower.x) * dir >= 0
                ) {
                    u.x = tower.x - dir * (tower.radius + (u.radius ?? 6.5));
                    B.ivx[i] = 0;
                    B.rx[i] = 0;
                }
                u.impactRx = B.rx[i];
                u.impactRy = B.ry[i];
                u.vx = B.ivx[i] / fp;
                u.vy = B.ivy[i] / fp;
                const vz = u.vz ?? 0;
                u.z = Math.max(0, oldZ + vz * dt - 450 * dt * dt);
                u.vz = u.z > 0 ? vz - 900 * dt : 0;
                if (u.z > 0) {
                    airborne++;
                    this.stats.maxHeight = Math.max(this.stats.maxHeight, u.z);
                } else if (oldZ > 0) {
                    this.stats.landings++;
                    u.landedAt = F.time;
                    F.effect('landing', u.x, u.y, u.side, 0.28, { seed: u.id });
                }
                const decay = Math.exp(-(u.z > 0 ? 0.5 : 6) * dt);
                u.vx *= decay;
                u.vy *= decay;
                if (Math.hypot(u.vx, u.vy) < 1) {
                    u.vx = 0;
                    u.vy = 0;
                    u.impactRx = 0;
                    u.impactRy = 0;
                    u.chainForce = 1;
                }
            }
            this.stats.airborne = airborne;
            F.metrics.collisionCandidates = this.solver.stats.casts;
            let keep = 0;
            for (const u of this.fallen) {
                if (
                    F.time - u.deathAt < 1.8 &&
                    (u.z > 0 || F.time - (u.landedAt ?? u.deathAt) < 0.65)
                ) {
                    this.fallen[keep++] = u;
                } else {
                    F.effect('death', u.x, u.y, u.side, 0.4, { seed: u.id, dx: 0, dy: 0 });
                }
            }
            this.fallen.length = keep;
        }
    }
    class Field {
        constructor(seed = 1, activeRoutes) {
            this.layout = mapLayout(activeRoutes);
            this.seed = Number(seed) >>> 0;
            this.time = 0;
            this.tickTime = NumoriGameKit.tickTime({ tickRate: settings.tickRate });
            this.tick = 0;
            this.nextId = 1;
            this.winner = -1;
            this.units = [];
            this.researchLevels = [blankResearch(), blankResearch()];
            this.reservedPopulation = () => 0;
            this.projectiles = [];
            this.specialBalls = [];
            // Completed poses are presentation output for this tick only, outside gameplay/checkpoints.
            // The renderer can connect the final flight segment before hiding the shot at impact.
            this.finishedProjectiles = [];
            this.effects = [];
            this.damageFx = new Map();
            this.damageSerial = 0;
            this.criticalRollSerial = 0;
            this.shotSerial = 0;
            this.counts = [emptyCounts(), emptyCounts()];
            this.giantCounts = [
                { bulwark: 0, breaker: 0, lobber: 0 },
                { bulwark: 0, breaker: 0, lobber: 0 },
            ];
            this.totals = [0, 0];
            this.threat = [false, false];
            this.bases = [360, 2640].map((x, side) =>
                structure(this.tickTime, 'base', -1 - side, x, 900, side),
            );
            const towerX = 875;
            const routeTowerY = (route) => {
                const [, fork, bend] = routes[route];
                return fork.y + ((bend.y - fork.y) * (towerX - fork.x)) / (bend.x - fork.x);
            };
            const towerIds = {
                upper: (side) => -7 - side,
                bridge: (side) => -3 - 2 * side,
                supply: (side) => -4 - 2 * side,
            };
            this.towers = [towerX, settings.width - towerX].map((x, side) =>
                Object.fromEntries(
                    Object.keys(this.layout.routes).map((route) => [
                        route,
                        structure(
                            this.tickTime,
                            'tower',
                            towerIds[route](side),
                            x,
                            route === 'bridge' ? 900 : routeTowerY(route),
                            side,
                            route,
                        ),
                    ]),
                ),
            );
            this.defenders = [...this.bases, ...this.towers.flatMap(Object.values)];
            this.station = this.layout.routes.supply
                ? {
                      ...this.layout.routes.supply[3],
                      kind: 'giantCamp',
                      owner: -1,
                      claimant: -1,
                      progress: 0,
                      presence: [0, 0],
                      giantKind: null,
                      nextSpawn: null,
                      lastRecruit: null,
                      recruits: [0, 0],
                      rotation: 0,
                  }
                : null;
            this.tacticalStation = this.layout.routes.upper
                ? {
                      ...this.layout.routes.upper[3],
                      progress: 0,
                      claimant: -1,
                      presence: [0, 0],
                      nextSpawn: null,
                      serial: 0,
                      last: null,
                      active: null,
                  }
                : null;
            this.giantOrder = [];
            this.mines = this.station ? [this.station] : [];
            if (this.station) this.appearGiant();
            this.focus = { x: 1500, y: 900 };
            this.stats = {
                attacks: 0,
                hits: 0,
                shots: 0,
                defenseShots: 0,
                defenseHits: 0,
                defenseBlasts: 0,
                towerLosses: [0, 0],
                blasts: 0,
                deaths: [0, 0],
                captures: [0, 0],
                firstCombat: null,
                firstCapture: null,
                firstBaseHit: null,
                peak: 0,
                charges: [0, 0],
                braces: [0, 0],
                blocks: [0, 0],
            };
            this.metrics = { collisionCandidates: 0, targetCandidates: 0, searches: 0 };
            this.grid = new NumoriGameKit.UniformGrid({
                width: 3000,
                height: 1800,
                cellSize: settings.cellSize,
                groups: 2,
                outside: 'clamp',
            });
            this.scratch = [];
            this.secondary = [];
            this.impactPhysics = new ImpactMotion(this);
            this.fallen = this.impactPhysics.fallen;
        }
        count(side) {
            return this.totals[side];
        }
        random(key) {
            return NumoriGameKit.statelessRandom(this.seed, key) / 4294967296;
        }
        appearGiant() {
            const camp = this.station;
            if (!camp) return;
            if (!this.giantOrder.length) {
                const order = Object.keys(giants);
                for (let i = order.length - 1; i > 0; i--) {
                    const j = Math.floor(this.random(0x719ca1 + 3 * camp.rotation + i) * (i + 1));
                    [order[i], order[j]] = [order[j], order[i]];
                }
                if (order[0] === camp.lastRecruit?.giantKind)
                    [order[0], order[1]] = [order[1], order[0]];
                this.giantOrder = order;
            }
            camp.giantKind = this.giantOrder.shift();
            camp.rotation++;
            camp.nextSpawn = null;
            camp.owner = -1;
        }
        upgrade(side, type) {
            if (this.winner >= 0 || !Object.hasOwn(research, type)) return false;
            const level = this.researchLevels[side][type];
            if (level >= research[type].length) return false;
            this.researchLevels[side][type] = level + 1;
            for (const u of this.units) {
                if (u.hp <= 0 || u.side !== side || u.type !== type || u.giantKind) continue;
                const ratio = u.hp / u.maxHp;
                u.spec = researchedSpec(u.baseSpec, type, level + 1);
                u.maxHp = u.spec.hp;
                u.hp = Math.max(1, Math.round(u.maxHp * ratio));
                u.researchLevel = level + 1;
                u.researchAt = this.time;
            }
            return true;
        }
        deployUnit(side, type, spec, x, y, { route, waypoint, offset, giantKind } = {}) {
            const baseSpec = spec;
            const researchLevel = giantKind ? 0 : (this.researchLevels[side][type] ?? 0);
            spec = researchedSpec(baseSpec, type, researchLevel);
            const id = this.nextId++,
                facing = side === 0 ? 1 : -1;
            this.units.push({
                id,
                x,
                y,
                side,
                type,
                spec,
                baseSpec,
                researchLevel,
                researchAt: null,
                hp: spec.hp,
                maxHp: spec.hp,
                born: this.time,
                giantKind,
                radius: spec.radius,
                hit: 0,
                attack: 0,
                moving: true,
                facing,
                timing: {
                    attackCharge: this.tickTime.start(
                        Math.max(0, spec.periodMs - Math.round(this.random(id) * 600)),
                    ),
                    windup: 0,
                    recoil: 0,
                    scan: this.tickTime.start(
                        Math.floor(this.random(id + 15401) * settings.scanPeriodMs),
                    ),
                },
                target: null,
                route,
                waypoint,
                offset: offset ?? (this.random(id + 7919) - 0.5) * 112,
                travel: 0,
                walkDistance: 0,
                braced: false,
                chargeReady: false,
                vx: 0,
                vy: 0,
                z: 0,
                vz: 0,
                impactRx: 0,
                impactRy: 0,
                deathAt: null,
                landedAt: null,
            });
            if (giantKind) this.giantCounts[side][giantKind]++;
            else this.counts[side][type]++;
            this.totals[side]++;
        }
        effect(kind, x, y, side, life = 0.35, detail = {}) {
            if (
                this.effects.length >= settings.maxEffects &&
                ![
                    'summon',
                    'bonus',
                    'capture',
                    'destroy',
                    'towerDestroy',
                    'tacticLightning',
                ].includes(kind)
            )
                return;
            this.effects.push({ kind, x, y, side, born: this.time, age: 0, life, ...detail });
        }
        spawn(
            side,
            type,
            count,
            bonus = false,
            {
                attackMultiplier = 1,
                hpMultiplier = 1,
                equation = null,
                opening = false,
                route = 'bridge',
            } = {},
        ) {
            if (
                this.winner !== -1 ||
                !Object.hasOwn(allTypes, type) ||
                !(side === 0 || side === 1) ||
                !Number.isSafeInteger(count) ||
                count < 1
            )
                return 0;
            if (!Object.hasOwn(this.layout.routes, route)) return 0;
            count = Math.min(count, settings.armyLimit - this.count(side));
            if (count <= 0) return 0;
            const base = this.bases[side],
                archetype = allTypes[type],
                facing = side === 0 ? 1 : -1;
            const hp = archetype.hp * hpMultiplier,
                damage = archetype.damage * attackMultiplier;
            if (
                !Number.isFinite(hpMultiplier) ||
                !Number.isFinite(attackMultiplier) ||
                !(hp > 0) ||
                !Number.isFinite(hp) ||
                damage < 0 ||
                !Number.isFinite(damage)
            )
                return 0;
            // Each projectile carries its firing batch's spec until impact.
            const spec =
                hpMultiplier === 1 && attackMultiplier === 1
                    ? archetype
                    : { ...archetype, hp: combatInteger(hp), damage };
            const cols = Math.ceil(Math.sqrt(count * 0.72));
            const rows = Math.ceil(count / cols);
            const spacing = Math.min(Math.max(15,(archetype.radius??6.5)*2+4), 390 / Math.max(cols, rows));
            const angle = this.random(this.nextId) * 0.28 - 0.14;
            const cos = Math.cos(angle),
                sin = Math.sin(angle);
            let launchX = base.x + facing * 115,
                launchY = base.y;
            let waypoint = route === 'bridge' ? 1 : side === 0 ? 2 : 4;
            if (opening) {
                // A late first deployment defends from its own side of the approaching front.
                const halfDepth = (spacing * ((rows - 1) * cos + (cols - 1) * Math.abs(sin))) / 2;
                let forward = (settings.width / 2 - base.x) * facing - 220;
                for (const foe of this.units) {
                    if (foe.side !== side && foe.hp > 0)
                        forward = Math.min(forward, (foe.x - base.x) * facing - 70 - halfDepth);
                }
                launchX = clamp(
                    base.x + facing * forward,
                    20 + halfDepth,
                    settings.width - 20 - halfDepth,
                );
                if (route !== 'bridge') {
                    const fork = this.layout.routes[route][waypoint - facing],
                        bend = this.layout.routes[route][waypoint];
                    const progress = (launchX - fork.x) / (bend.x - fork.x);
                    launchY = fork.y + (bend.y - fork.y) * clamp(progress, 0, 1);
                    if (progress > 1) waypoint += facing;
                    else if (progress < 0) waypoint -= facing;
                }
            }
            for (let i = 0; i < count; i++) {
                const lateral = ((i % cols) - (cols - 1) / 2) * spacing,
                    depth = (Math.floor(i / cols) - (rows - 1) / 2) * spacing;
                const x = launchX + depth * cos - lateral * sin,
                    y = launchY + depth * sin + lateral * cos;
                this.deployUnit(side, type, spec, x, y, { route, waypoint });
            }
            this.stats.peak = Math.max(this.stats.peak, this.units.length);
            this.effect(bonus ? 'bonus' : 'summon', launchX, launchY, side, bonus ? 1.45 : 1.1, {
                type,
                count,
                equation,
                route,
            });
            return count;
        }
        acquire(u) {
            const radius = Math.max(u.spec.charge ? 174 : 132, u.spec.range + 50);
            const near = this.grid.queryCircle(u.x, u.y, radius, this.scratch, 1 - u.side);
            this.metrics.targetCandidates += near.length;
            this.metrics.searches++;
            let target = null;
            let best = Infinity;
            const tower = this.towers[1 - u.side][u.route];
            const separatedLanes =
                Math.abs(u.x - tower.x) < 175 ||
                Math.abs(u.x - this.towers[u.side][u.route].x) < 175;
            const facing = u.side === 0 ? 1 : -1;
            const beforeTower = tower.hp > 0 && (u.x - tower.x) * facing < 0;
            for (const foe of near) {
                if (foe.hp <= 0) continue;
                if (separatedLanes && foe.route !== u.route) continue;
                if (beforeTower && (foe.x - tower.x) * facing > tower.radius) continue;
                const distance = distance2(u, foe);
                if (distance > radius * radius) continue;
                // A cavalry unit can slip around a front line to catch a nearby ranged unit.
                // It still fights the nearest enemy when an opponent closes to contact.
                const flank =
                    u.spec.charge && foe.spec.shot && foe.spec.blast && distance > 34 ** 2;
                const priority = flank ? 0.48 : 1;
                if (distance * priority < best) {
                    target = foe;
                    best = distance * priority;
                }
            }
            return target;
        }
        // One immutable visual record per actual HP loss, including each blast victim.
        recordDamage(target, source, amount, style, critical = false, impact = source) {
            if (!(amount > 0)) return;
            const key = ++this.damageSerial;
            const dx = target.x - impact.x;
            const dy = target.y - impact.y;
            const distance = Math.hypot(dx, dy) || 1;
            this.damageFx.set(key, {
                born: this.time,
                amount,
                kills: Number(target.hp === 0),
                x: target.x,
                y: target.y,
                height: target.z ?? 0,
                dx: dx / distance,
                dy: dy / distance,
                style,
                side: source.side,
                targetSide: target.side,
                base: !!target.isStructure,
                targetId: target.id,
                critical,
                spread: this.random(0x4f6b2200 + key),
            });
        }
        damage(target, source, power, push, style = 'melee', impact = source) {
            if (target.hp <= 0) return;
            const previousHp = target.hp;
            // Separate deterministic gameplay rolls from presentation event IDs.
            const chance = source.spec?.criticalChance ?? 0;
            const critical =
                power > 0 &&
                chance > 0 &&
                this.random(0x6c720000 + ++this.criticalRollSerial) < chance;
            const criticalPower = critical ? power * settings.criticalMultiplier : power;
            const siegePower = target.isStructure ? (source.spec?.siegePower ?? 1) : 1;
            // Quantize once at the HP boundary, after all attack and target multipliers.
            const damage = combatInteger(
                criticalPower * siegePower * (target.isBase ? settings.siegeDamage : 1),
            );
            target.hp = Math.max(0, target.hp - damage);
            this.recordDamage(target, source, previousHp - target.hp, style, critical, impact);
            if (target.kind === 'tower') {
                if (!target.hp) {
                    this.stats.towerLosses[target.side]++;
                    this.effect('towerDestroy', target.x, target.y, target.side, 1.15, {
                        route: target.route,
                    });
                }
                return;
            }
            if (target.isBase) {
                this.stats.firstBaseHit ??= this.time;
                if (target.hp <= 0 && this.winner === -1) {
                    this.winner = source.side;
                    this.effect('destroy', target.x, target.y, target.side, 2);
                }
                return;
            }
            if (source.isStructure) this.stats.defenseHits++;
            else {
                this.stats.firstCombat ??= this.time;
                this.stats.hits++;
            }
            target.hit = 1;
            this.impactPhysics.hit(target, source, push, style, critical, impact);
            if (!target.hp) {
                this.stats.deaths[target.side]++;
                if (target.giantKind) this.giantCounts[target.side][target.giantKind]--;
                else this.counts[target.side][target.type]--;
                this.totals[target.side]--;
                this.impactPhysics.retire(target);
                // The body flies until landing; the death burst is emitted after settling.
            }
            this.focus.x += (target.x - this.focus.x) * 0.07;
            this.focus.y += (target.y - this.focus.y) * 0.07;
        }
        strike(u, target) {
            const s = u.spec;
            this.stats.attacks++;
            const dx = target.x - u.x;
            const dy = target.y - u.y;
            const distance = Math.hypot(dx, dy) || 1;
            const direction = { dx: dx / distance, dy: dy / distance };
            if (s.shot) {
                const duration = Math.max(0.14, distance / s.shotSpeed);
                this.projectiles.push({
                    x: u.x,
                    y: u.y,
                    z: 4,
                    side: u.side,
                    kind: s.shot,
                    dx,
                    dy,
                    serial: ++this.shotSerial,
                    startX: u.x,
                    startY: u.y,
                    endX: target.x,
                    endY: target.y,
                    age: 0,
                    duration,
                    target,
                    spec: s,
                    giantKind: u.giantKind,
                });
                this.stats.shots++;
            } else if (u.giantKind && s.blast) {
                this.applyBlast(
                    { x: target.x, y: target.y, serial: ++this.shotSerial, ...direction },
                    u,
                    target,
                    s.blast,
                    'giantBlast',
                );
            } else {
                const charged = s.charge && u.travel >= settings.chargeDistance;
                const stopped = charged && target.braced && direction.dx * target.facing <= 0;
                if (stopped) {
                    this.stats.braces[target.side]++;
                    target.lastBraceTime = this.time;
                    this.effect('brace', target.x, target.y, target.side, 0.43, {
                        dx: -direction.dx,
                        dy: -direction.dy,
                    });
                    u.timing.recoil = Math.max(u.timing.recoil, this.tickTime.start(540));
                    this.damage(u, target, target.spec.damage * 2.6, 55, 'brace');
                    this.damage(target, u, s.damage * 0.12, 0, 'charge');
                } else {
                    if (charged) {
                        this.stats.charges[u.side]++;
                        this.effect('charge', target.x, target.y, u.side, 0.36, direction);
                    }
                    let power = s.damage;
                    let push = s.push;
                    if (s.artilleryDamageMultiplier && target.spec?.shot && target.spec.blast)
                        power *= s.artilleryDamageMultiplier;
                    if (charged) {
                        power *= 1.62;
                        push += s.charge;
                    }
                    if (s.brace && target.spec?.charge) {
                        if (target.travel >= settings.chargeDistance) {
                            this.stats.braces[u.side]++;
                            u.lastBraceTime = this.time;
                            this.effect('brace', u.x, u.y, u.side, 0.43, direction);
                        }
                        target.travel = 0;
                        target.chargeReady = false;
                        target.timing.recoil = Math.max(
                            target.timing.recoil,
                            this.tickTime.start(340),
                        );
                        power *= 2.2;
                    }
                    const style = charged ? 'charge' : s.brace ? 'thrust' : 'melee';
                    this.damage(target, u, power, push, style);
                    if (s.cleave && !target.isStructure)
                        this.lineHits(u, target, s.cleave - 1, s.range, 20, style);
                }
            }
            u.travel = 0;
            u.chargeReady = false;
        }
        lineHits(source, target, limit, range, width, style) {
            const dx = target.x - source.x,
                dy = target.y - source.y;
            const length = Math.hypot(dx, dy) || 1;
            const nx = dx / length,
                ny = dy / length;
            const candidates = this.grid.queryCircle(
                target.x,
                target.y,
                range,
                this.secondary,
                1 - source.side,
            );
            const aligned = candidates.filter((u) => {
                if (u === target || u.hp <= 0) return false;
                const x = u.x - source.x,
                    y = u.y - source.y;
                const lead = x * nx + y * ny;
                return (
                    lead > 0 &&
                    Math.abs(x * ny - y * nx) <= width &&
                    (style === 'arrow' ? lead >= length && lead <= length + range : lead <= range)
                );
            });
            aligned.sort((a, b) => distance2(target, a) - distance2(target, b) || a.id - b.id);
            for (const u of aligned.slice(0, limit))
                this.damage(u, source, source.spec.damage, source.spec.push, style);
        }
        fireDefenses() {
            for (const building of this.defenders) {
                if (building.hp <= 0) continue;
                const spec = defense[building.kind];
                building.attackCharge = this.tickTime.charge(building.attackCharge, spec.periodMs);
                if (!this.tickTime.charged(building.attackCharge, spec.periodMs)) continue;
                const near = this.grid.queryCircle(
                    building.x,
                    building.y,
                    spec.range,
                    this.scratch,
                    1 - building.side,
                );
                let target = null,
                    best = spec.range ** 2;
                for (const foe of near) {
                    if (foe.hp <= 0 || (building.route && building.route !== foe.route)) continue;
                    const distance = distance2(building, foe);
                    if (distance < best || (target && distance === best && foe.id < target.id)) {
                        best = distance;
                        target = foe;
                    }
                }
                if (!target) continue;
                const distance = Math.sqrt(best) || 1;
                const lob = ++building.shotCount % mortar.interval === 0;
                const kind = lob ? 'mortar' : 'bolt';
                building.lastShot = this.time;
                building.lastShotKind = kind;
                building.attackCharge = this.tickTime.spend(building.attackCharge, spec.periodMs);
                this.projectiles.push({
                    x: building.x,
                    y: building.y,
                    z: spec.muzzle,
                    side: building.side,
                    kind,
                    sourceId: building.id,
                    dx: (target.x - building.x) / distance,
                    dy: (target.y - building.y) / distance,
                    serial: ++this.shotSerial,
                    startX: building.x,
                    startY: building.y,
                    endX: target.x,
                    endY: target.y,
                    age: 0,
                    duration: lob
                        ? Math.max(mortar.minFlight, distance / mortar.flightSpeed)
                        : Math.max(0.16, distance / spec.shotSpeed),
                    target,
                    spec,
                    arcHeight: lob ? mortar.arcHeight : 0,
                    splashRadius: lob ? mortar.radius : 0,
                });
                this.stats.defenseShots++;
            }
        }
        arrowGuard(target, shot) {
            let guard =
                target.spec?.guard && (shot.startX - target.x) * target.facing >= 0 ? target : null;
            if (
                guard ||
                target.isStructure ||
                target.hp <= 0 ||
                (!this.counts[target.side].shield && !this.giantCounts[target.side].bulwark)
            )
                return guard;
            const nearby = this.grid.queryCircle(
                target.x,
                target.y,
                settings.guardReach * 2,
                this.scratch,
                target.side,
            );
            const dx = shot.startX - target.x;
            const dy = shot.startY - target.y;
            const distance = Math.hypot(dx, dy) || 1;
            let foremost = 5;
            for (const ally of nearby) {
                if (!ally.spec.guard || ally.hp <= 0 || (shot.startX - ally.x) * ally.facing < 0)
                    continue;
                const offsetX = ally.x - target.x;
                const offsetY = ally.y - target.y;
                const lead = (offsetX * dx + offsetY * dy) / distance;
                const lateral = Math.abs(offsetX * dy - offsetY * dx) / distance;
                const reach = ally.spec.guardReach ?? 1;
                if (
                    lead > foremost &&
                    lead < distance &&
                    offsetX * offsetX + offsetY * offsetY <= (settings.guardReach * reach) ** 2 &&
                    lateral < (ally.radius ?? 11) * reach
                ) {
                    foremost = lead;
                    guard = ally;
                }
            }
            return guard;
        }
        applyBlast(impact, source, target, radius, style) {
            const spec = source.spec;
            const radialFalloff = style === 'blast';
            const near = this.grid.queryCircle(
                impact.x,
                impact.y,
                radius,
                this.scratch,
                1 - source.side,
            );
            for (const foe of near) {
                const distance = distance2(impact, foe);
                if (distance > radius * radius) continue;
                const scale = radialFalloff ? 1 - (0.45 * Math.sqrt(distance)) / radius : 1;
                const armorScale = foe.spec.guard ? (spec.shieldDamageMultiplier ?? 1) : 1;
                this.damage(
                    foe,
                    source,
                    spec.damage * scale * armorScale,
                    spec.push * scale,
                    style,
                    impact,
                );
            }
            this.stats.blasts++;
            if (style === 'defenseBlast') this.stats.defenseBlasts++;
            this.effect(style, impact.x, impact.y, source.side, 0.68, {
                seed: impact.serial,
                dx: impact.dx,
                dy: impact.dy,
                radius,
                giantKind: source.giantKind,
            });
            if (target.isStructure) this.damage(target, source, spec.damage, 0, style);
        }
        advanceShots(dt) {
            let keep = 0;
            for (const p of this.projectiles) {
                p.age += dt;
                const t = Math.min(1, p.age / p.duration);
                if (p.kind !== 'stone' && p.kind !== 'mortar' && p.target.hp > 0) {
                    p.endX = p.target.x;
                    p.endY = p.target.y;
                }
                p.x = p.startX + (p.endX - p.startX) * t;
                p.y = p.startY + (p.endY - p.startY) * t;
                const launchHeight = p.sourceId ? p.spec.muzzle : 4;
                const arc = p.arcHeight ?? (p.kind === 'stone' ? 48 : 12);
                p.z = 4 + (launchHeight - 4) * (1 - t) + arc * 4 * t * (1 - t);
                if (t < 1) {
                    this.projectiles[keep++] = p;
                    continue;
                }
                this.finishedProjectiles.push(p);
                const s = p.spec,
                    source = {
                        x: p.startX,
                        y: p.startY,
                        side: p.side,
                        isStructure: !!p.sourceId,
                        spec: s,
                        giantKind: p.giantKind,
                    };
                const splashRadius = p.splashRadius || s.blast;
                if (splashRadius) {
                    const style =
                        p.kind === 'mortar' ? 'defenseBlast' : p.giantKind ? 'giantBlast' : 'blast';
                    this.applyBlast(p, source, p.target, splashRadius, style);
                } else {
                    const guard = this.arrowGuard(p.target, p);
                    if (guard) {
                        const dx = guard.x - source.x;
                        const dy = guard.y - source.y;
                        const distance = Math.hypot(dx, dy) || 1;
                        this.stats.blocks[guard.side]++;
                        guard.lastBlockTime = this.time;
                        this.effect('block', guard.x, guard.y, guard.side, 0.25, {
                            dx: -dx / distance,
                            dy: -dy / distance,
                        });
                        const arrowGuard = guard.spec.arrowGuard ?? guard.spec.guard;
                        const guardRatio = p.kind === 'arrow' ? arrowGuard : guard.spec.guard;
                        this.damage(guard, source, s.damage * guardRatio, s.push * 0.25, 'blocked');
                    } else this.damage(p.target, source, s.damage, s.push, p.kind);
                    if (s.pierce && p.kind === 'arrow' && !(guard ?? p.target).isStructure)
                        this.lineHits(source, guard ?? p.target, s.pierce - 1, 75, 12, 'arrow');
                }
            }
            this.projectiles.length = keep;
        }
        advanceUnit(u, dt) {
            const s = u.spec,
                foeBase = this.bases[1 - u.side],
                dir = u.side === 0 ? 1 : -1;
            const tower = this.towers[1 - u.side][u.route],
                gate = tower.x - dir * tower.radius * 0.55;
            const waitingAtTower = tower.hp > 0 && (u.x - tower.x) * dir < 0;
            if (u.target && (u.target.hp <= 0 || distance2(u, u.target) > 65000)) u.target = null;
            if (waitingAtTower && u.target && (u.target.x - tower.x) * dir > tower.radius)
                u.target = null;
            const timing = u.timing;
            if (this.impactPhysics.driven(u)) {
                timing.windup = 0;
                timing.recoil = this.tickTime.advance(timing.recoil);
                timing.attackCharge = this.tickTime.charge(timing.attackCharge, s.periodMs);
                u.attack = 0;
                u.moving = false;
                u.braced = false;
                u.chargeReady = false;
                u.travel = 0;
                u.hit = Math.max(0, u.hit - dt * 4.6);
                return;
            }
            const scanDue = this.tickTime.fires(timing.scan, settings.scanPeriodMs) > 0;
            timing.scan = this.tickTime.everyOnce(timing.scan, settings.scanPeriodMs);
            if (!timing.windup && scanDue) u.target = this.acquire(u);
            const road = this.layout.routes[u.route];
            let waypoint = road[u.waypoint];
            const atStation = u.route === 'supply' && u.waypoint === 3;
            const atTactic =
                u.route === 'upper' && u.waypoint === 3 && this.tacticalStation?.nextSpawn == null;
            const fullArmyCanAdvance =
                atStation &&
                this.station.claimant === u.side &&
                this.station.progress === 1 &&
                this.count(u.side) >= settings.armyLimit;
            if (
                waypoint &&
                waypoint.x !== foeBase.x &&
                (u.x - waypoint.x) * dir >= -20 &&
                (!atStation || !this.station.giantKind || fullArmyCanAdvance) &&
                !atTactic
            ) {
                u.waypoint += dir;
                waypoint = road[u.waypoint];
            }
            const approachTower =
                waitingAtTower &&
                (u.route === 'bridge' || (u.waypoint - 3) * dir > 0) &&
                (tower.x - u.x) * dir <= Math.max(165, s.range + tower.radius + 8);
            const nearBase =
                !waitingAtTower && distance2(u, foeBase) < (s.range + foeBase.radius + 6) ** 2;
            const target = u.target || (approachTower ? tower : nearBase ? foeBase : null);
            u.structureTarget = target?.isStructure ? target : null;
            let gx, gy;
            if (target) {
                gx = target.x;
                gy = target.y;
            } else {
                gx = waypoint.x;
                gy = waypoint.y + u.offset * Math.min(1, Math.abs(foeBase.x - u.x) / 220);
            }
            const dx = gx - u.x,
                dy = gy - u.y,
                d = Math.sqrt(dx * dx + dy * dy) || 0.001;
            const range = s.range + (target?.radius || 0);
            const inRange = target && d <= range;
            // Spearmen plant their feet when an opposing charge enters their reach.
            // Bracing is visible before impact, with no manual order required.
            u.braced = !!(
                s.brace &&
                target &&
                !target.isStructure &&
                d <= s.range + 8 &&
                !timing.recoil
            );
            timing.recoil = this.tickTime.advance(timing.recoil);
            u.chargeReady = !!(s.charge && u.travel >= settings.chargeDistance && !timing.recoil);
            timing.attackCharge = this.tickTime.charge(timing.attackCharge, s.periodMs);
            u.attack = Math.max(0, u.attack - dt * 3.8);
            u.hit = Math.max(0, u.hit - dt * 4.6);
            u.facing = Math.abs(dx) > 0.5 ? Math.sign(dx) : u.facing;
            if (timing.recoil > 0) {
                timing.windup = 0;
            } else if (timing.windup > 0) {
                timing.windup = this.tickTime.advance(timing.windup);
                if (!timing.windup && target && d < range + 14) this.strike(u, target);
            } else if (inRange && this.tickTime.charged(timing.attackCharge, s.periodMs)) {
                timing.windup = this.tickTime.start(settings.windupMs);
                timing.attackCharge = this.tickTime.spend(timing.attackCharge, s.periodMs);
                u.attack = 1;
            }
            // Archers step away while reloading if a melee enemy has pushed inside their range.
            const retreat =
                s.shot === 'arrow' &&
                target &&
                !target.isStructure &&
                !target.spec.shot &&
                d < 59 &&
                d > 7 &&
                timing.attackCharge < this.tickTime.start(s.periodMs - 240) &&
                (u.x - this.bases[u.side].x) * dir > 120;
            u.moving = (!inRange || retreat) && !u.braced && !timing.windup && !timing.recoil;
            if (u.moving) {
                const stride = retreat
                    ? -0.66
                    : u.chargeReady && target && !target.isStructure
                      ? 1.2
                      : 1;
                const move = Math.min(d, s.speed * dt) * stride;
                u.x += (dx / d) * move;
                u.y += (dy / d) * move;
                u.walkDistance += Math.abs(move);
                if (move > 0) u.travel += move;
            }
            if (waitingAtTower && (u.x - gate) * dir > 0) u.x = gate;
            if (Math.abs(u.x - foeBase.x) < 290 && Math.abs(u.y - foeBase.y) < 300)
                this.threat[1 - u.side] = true;
        }
        captureTactics(dt) {
            const camp = this.tacticalStation;
            if (!camp) return;
            if (camp.nextSpawn !== null) {
                if (this.time + 1e-8 < camp.nextSpawn) return;
                camp.nextSpawn = null;
            }
            camp.presence.fill(0);
            for (const u of this.units)
                if (
                    u.hp > 0 &&
                    u.z <= 0 &&
                    !u.giantKind &&
                    u.route === 'upper' &&
                    distance2(u, camp) < settings.captureRadius ** 2
                )
                    camp.presence[u.side]++;
            const [a, b] = camp.presence;
            if (a === b) {
                if (!a) {
                    camp.claimant = -1;
                    camp.progress = 0;
                }
                return;
            }
            const side = a > b ? 0 : 1;
            if (camp.claimant !== side) {
                camp.claimant = side;
                camp.progress = 0;
            }
            const progress = camp.progress + dt / settings.tacticCaptureSeconds;
            camp.progress = progress >= 1 - 1e-8 ? 1 : progress;
            if (camp.progress < 1) return;
            const enemies = this.units.filter((u) => u.hp > 0 && u.side !== side);
            if (!enemies.length) return;
            // Choose a populated 100-unit cell, then use its soldiers' actual center.
            const cells = new Map();
            for (const u of enemies) {
                const key = Math.floor(u.x / 100) + ':' + Math.floor(u.y / 100);
                if (!cells.has(key)) cells.set(key, []);
                cells.get(key).push(u);
            }
            const cluster = [...cells.values()].reduce(
                (best, cell) => (cell.length > best.length ? cell : best),
                [],
            );
            const serial = ++camp.serial;
            const pool = Object.keys(tactics);
            const kind = pool[Math.floor(this.random(0x63ac0000 + serial) * pool.length)];
            const x = cluster.reduce((n, u) => n + u.x, 0) / cluster.length;
            const y = cluster.reduce((n, u) => n + u.y, 0) / cluster.length;
            let angle = 0;
            if (kind === 'laser') {
                let best = -1;
                for (let i = 0; i < 8; i++) {
                    const candidate = (i * Math.PI) / 8;
                    const hits = enemies.filter((u) =>
                        inLaser(u, { x, y, angle: candidate }),
                    ).length;
                    if (hits > best) {
                        best = hits;
                        angle = candidate;
                    }
                }
            }
            camp.last = {
                side,
                kind,
                route: cluster[0].route,
                time: this.time,
                serial,
                x,
                y,
                angle,
            };
            camp.active = { ...camp.last, step: 0, hits: [], fromX: x, fromY: y };
            camp.progress = 0;
            camp.claimant = -1;
            camp.nextSpawn = this.time + settings.tacticRespawnSeconds;
            if (kind !== 'blackhole') this.advanceTactic(dt);
        }
        advanceTactic(dt) {
            const camp = this.tacticalStation;
            const spell = camp?.active;
            if (!spell) return;
            const spec = tactics[spell.kind];
            const ageMs = Math.max(0, Math.round((this.time - spell.time) * 1000));
            const enemies = this.units.filter((u) => u.hp > 0 && u.side !== spell.side);
            const center = tacticPosition(spell, ageMs);
            const source = {
                ...center,
                side: spell.side,
                spec: { impactMass: 240, criticalChance: 0 },
            };
            const finish = () => {
                camp.active = null;
            };
            const blast = () => {
                for (const u of enemies)
                    if (distance2(u, center) <= spec.radius ** 2)
                        this.damage(u, source, spec.damage, spec.push, 'defenseBlast', source);
            };
            if (spell.kind === 'meteor') {
                if (ageMs < spec.windupMs) return;
                blast();
                finish();
            } else if (spell.kind === 'blackhole') {
                if (ageMs < spec.windupMs) {
                    for (const u of enemies)
                        if (distance2(u, center) <= spec.radius ** 2)
                            this.impactPhysics.attract(u, center, spec.pullSpeed, dt);
                    return;
                }
                blast();
                finish();
            } else if (spell.kind === 'laser') {
                if (ageMs < spec.windupMs) return;
                for (const u of enemies)
                    if (inLaser(u, spell)) this.damage(u, source, spec.damage, 0, 'bolt');
                finish();
            } else if (spell.kind === 'lightning') {
                if (ageMs < spell.step * spec.intervalMs) return;
                const from = { x: spell.fromX, y: spell.fromY };
                let target = null;
                const first = spell.step === 0;
                let best = first ? Infinity : -1;
                for (const u of enemies) {
                    if (spell.hits.includes(u.id)) continue;
                    const distance = distance2(u, from);
                    if (distance > spec.jumpRadius ** 2) continue;
                    if (first ? distance > best : distance < best) continue;
                    if (distance === best && target && u.id > target.id) continue;
                    best = distance;
                    target = u;
                }
                if (!target) {
                    finish();
                    return;
                }
                this.effect('tacticLightning', target.x, target.y, spell.side, 0.45, {
                    dx: from.x - target.x,
                    dy: from.y - target.y,
                    seed: target.id,
                    count: spell.step,
                });
                this.damage(target, source, spec.damage, 0, 'bolt');
                spell.hits.push(target.id);
                spell.fromX = target.x;
                spell.fromY = target.y;
                if (++spell.step >= spec.maxHits) finish();
            } else if (spell.kind === 'tornado') {
                if (ageMs < spell.step * spec.intervalMs) return;
                for (const u of enemies)
                    if (distance2(u, center) <= spec.radius ** 2)
                        this.damage(u, source, spec.damage, 0, 'blast');
                if (++spell.step * spec.intervalMs > spec.durationMs) finish();
            }
        }
        capture(dt) {
            const camp = this.station;
            if (!camp) return;
            camp.presence.fill(0);
            if (!camp.giantKind) {
                if (this.time + 1e-8 < camp.nextSpawn) return;
                this.appearGiant();
            }
            for (const u of this.units) {
                if (
                    u.route === 'supply' &&
                    !u.giantKind &&
                    u.z <= 0 &&
                    distance2(u, camp) < settings.captureRadius ** 2
                )
                    camp.presence[u.side]++;
            }
            const [a, b] = camp.presence;
            if (a === b) {
                if (!a) {
                    camp.progress = 0;
                    camp.claimant = -1;
                }
                return;
            }
            const leader = a > b ? 0 : 1;
            if (leader !== camp.claimant) {
                camp.progress = 0;
                camp.claimant = leader;
            }
            const progress = camp.progress + dt / settings.captureSeconds;
            camp.progress = progress >= 1 - 1e-8 ? 1 : progress;
            if (camp.progress < 1 || this.count(leader) >= settings.armyLimit) return;

            const giantKind = camp.giantKind,
                spec = giants[giantKind];
            this.deployUnit(leader, spec.unitType, spec, camp.x, camp.y, {
                route: 'supply',
                waypoint: leader === 0 ? 4 : 2,
                offset: 0,
                giantKind,
            });
            camp.owner = leader;
            camp.claimant = -1;
            camp.progress = 0;
            camp.giantKind = null;
            camp.nextSpawn = this.time + settings.giantRespawn;
            camp.lastRecruit = { side: leader, time: this.time, giantKind };
            camp.recruits[leader]++;
            this.stats.firstCapture ??= this.time;
            this.stats.captures[leader]++;
            this.stats.peak = Math.max(this.stats.peak, this.units.length);
            this.effect('capture', camp.x, camp.y, leader, 1, { giantKind });
        }
        step(dt) {
            if (this.winner !== -1 || !(dt > 0)) return;
            this.time += dt;
            this.tick++;
            this.finishedProjectiles.length = 0;
            for (const [key, floating] of this.damageFx) {
                if (this.time - floating.born >= 0.88) this.damageFx.delete(key);
            }
            const metrics = this.metrics;
            metrics.collisionCandidates = metrics.targetCandidates = metrics.searches = 0;
            this.threat.fill(false);
            this.grid.clear();
            for (const u of this.units) {
                this.grid.insert(u, u.x, u.y, u.side);
            }
            this.impactPhysics.prepare();
            this.advanceTactic(dt);
            this.advanceShots(dt);
            this.fireDefenses();
            for (const u of this.units) if (u.hp > 0) this.advanceUnit(u, dt);
            this.impactPhysics.solve(dt);
            if (this.winner < 0) this.captureTactics(dt);
            let keep = 0;
            for (const u of this.units) if (u.hp > 0) this.units[keep++] = u;
            this.units.length = keep;
            this.capture(dt);
            keep = 0;
            for (const e of this.effects) {
                e.age += dt;
                if (e.age < e.life) this.effects[keep++] = e;
            }
            this.effects.length = keep;
        }
    }
    return {
        types,
        allTypes,
        specialTypes,
        specialKeys,
        combinationWeights,
        drawCombination,
        giants,
        research,
        tactics,
        tacticPosition,
        roles,
        settings,
        routes,
        defense,
        mapLayout,
        create: (seed, activeRoutes) => new Field(seed, activeRoutes),
    };
})();
