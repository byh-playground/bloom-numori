// Preview-only game motion policy; the pinned GameKit owns continuous contacts.
globalThis.NumoriPhysicsPreview = class {
    static profiles = {
        arrow: [0.85, 0, 50], blocked: [0.7, 0, 60], melee: [1, 0, 0],
        thrust: [0.85, 0, 0], charge: [1, 0.55, 0], brace: [0.8, 0.55, 0],
        blast: [1.8, 0.65, 110], defenseBlast: [2.2, 0.65, 240],
        giantBlast: [1.2, 0.6, 0], bolt: [1.2, 0, 100],
    };
    constructor(field) {
        this.field = field;
        this.sdk = globalThis.NumoriPhysicsSDK;
        const { ObstacleField, SurfaceMotion, ContactSolver, ContactEvent, SOFT, SOLID } = this.sdk;
        this.fp = 100;
        this.minY = field.layout.bounds.minY;
        this.obstacles = new ObstacleField({
            width: 3000, height: field.layout.bounds.height, fixedPoint: this.fp,
        });
        this.solver = new ContactSolver({
            surface: new SurfaceMotion(this.obstacles), fixedPoint: this.fp,
            remainderScale: 10000, maxZeroTimeRepeats: 32,
            cellSize: 40, pairBudget: 160, restitution: 0.25,
        });
        this.solver.setRelations(4, Uint8Array.of(
            SOFT, SOLID, SOLID, SOLID, SOLID, SOFT, SOLID, SOLID,
            SOLID, SOLID, SOLID, SOLID, SOLID, SOLID, SOLID, SOLID,
        ));
        this.event = new ContactEvent();
        this.fallen = [];
        this.bodies = [];
        this.obstacleKey = null;
        this.stats = { airborne: 0, launches: 0, landings: 0, transfers: 0, maxHeight: 0 };
    }
    mass(u) {
        return u.spec?.impactMass ?? (u.giantKind ? 600 : u.isStructure ? 700 : u.spec?.guard ? 200 : 100);
    }
    driven(u) {
        return (u.z ?? 0) > 0.3 || (u.vz ?? 0) > 0 || Math.hypot(u.vx, u.vy) > 85;
    }
    prepare() {
        for (const list of [this.field.units, this.fallen]) for (const u of list) {
            u.impactStartX = u.x; u.impactStartY = u.y;
        }
    }
    hit(target, source, push, style, critical) {
        const dead = target.hp <= 0;
        if (!(push > 0) && !dead) return;
        const [gain, lift, projectileMass] = this.constructor.profiles[style] ?? this.constructor.profiles.melee;
        const m = this.mass(target), M = projectileMass || this.mass(source);
        let dx = target.x - source.x, dy = target.y - source.y;
        let len = Math.hypot(dx, dy);
        if (len < 0.001) {
            const a = this.field.random(0x16ab0000 + target.id) * Math.PI * 2;
            dx = Math.cos(a); dy = Math.sin(a); len = 1;
        }
        // J/m, using the same mass-based momentum formula as Rally Frontier.
        let speed = 1.5 * push * 12 * M / (M + m) * gain * (critical ? 1.2 : 1);
        if (dead) speed = Math.max(70, speed);
        target.vx += dx / len * speed; target.vy += dy / len * speed;
        const v = Math.hypot(target.vx, target.vy);
        if (v > 320) { target.vx *= 320 / v; target.vy *= 320 / v; }
        const grounded = !(target.z > 0) && !(target.vz > 0);
        const vertical = dead ? Math.max(100, Math.min(180, speed * 0.65)) :
            Math.min(180, speed * (critical ? Math.max(lift, 0.32) : lift));
        if (grounded && vertical >= 65) { target.vz = vertical; this.stats.launches++; }
    }
    retire(u) {
        u.deathAt = this.field.time;
        u.moving = false; u.attack = 0; u.hit = 1; u.timing.windup = 0;
        this.fallen.push(u);
    }
    solve(dt) {
        const F = this.field, fp = this.fp, S = this.sdk;
        const liveStructures = F.defenders.filter(b => b.hp > 0);
        const key = liveStructures.map(b => b.id).join('/');
        if (key !== this.obstacleKey) {
            this.obstacleKey = key;
            this.obstacles.setCircles(liveStructures.map(b => ({
                id: Math.abs(b.id), x: b.x, y: b.y - this.minY, r: b.radius,
            })));
        }
        this.bodies.length = 0;
        for (const u of F.units) if (u.hp > 0) this.bodies.push(u);
        for (const u of this.fallen) this.bodies.push(u);
        const B = this.solver.begin(this.bodies.length, dt);
        for (let i = 0; i < this.bodies.length; i++) {
            const u = this.bodies[i], dead = u.hp <= 0;
            const dynamic = Math.abs(u.vx) + Math.abs(u.vy) > 1 || (u.z ?? 0) > 0 || (u.vz ?? 0) > 0;
            B.x[i] = Math.round((u.impactStartX ?? u.x) * fp);
            B.y[i] = Math.round(((u.impactStartY ?? u.y) - this.minY) * fp);
            B.steerX[i] = Math.round(u.x * fp);
            B.steerY[i] = Math.round((u.y - this.minY) * fp);
            B.ivx[i] = Math.round(u.vx * fp); B.ivy[i] = Math.round(u.vy * fp);
            B.rx[i] = u.impactRx ?? 0; B.ry[i] = u.impactRy ?? 0;
            B.radius[i] = u.radius ?? 6.5; B.mass[i] = this.mass(u); B.key[i] = u.id;
            B.group[i] = u.side + (dynamic ? 2 : 0); B.z[i] = u.z ?? 0;
            B.softCap[i] = Math.round(B.radius[i] * fp * 0.25);
            B.flags[i] = S.ACTIVE | S.VERTICAL | (dead ? 0 : S.PAIRS | S.SEPARATE) | (dynamic ? S.DYNAMIC : 0);
        }
        while (this.solver.next(this.event)) {
            this.solver.resolve(this.event);
            if (this.event.j >= 0 && this.event.impulse > 0) this.stats.transfers++;
        }
        this.solver.end(); this.solver.separate();
        let airborne = 0;
        for (let i = 0; i < this.bodies.length; i++) {
            const u = this.bodies[i], oldZ = u.z ?? 0;
            u.x = B.x[i] / fp; u.y = B.y[i] / fp + this.minY;
            u.impactRx = B.rx[i]; u.impactRy = B.ry[i];
            u.vx = B.ivx[i] / fp; u.vy = B.ivy[i] / fp;
            const vz = u.vz ?? 0;
            u.z = Math.max(0, oldZ + vz * dt - 450 * dt * dt);
            u.vz = u.z > 0 ? vz - 900 * dt : 0;
            if (u.z > 0) { airborne++; this.stats.maxHeight = Math.max(this.stats.maxHeight, u.z); }
            else if (oldZ > 0) { this.stats.landings++; u.landedAt = F.time; }
            const decay = Math.exp(-(u.z > 0 ? 0.5 : 6) * dt);
            u.vx *= decay; u.vy *= decay;
            if (Math.hypot(u.vx, u.vy) < 1) { u.vx = 0; u.vy = 0; u.impactRx = 0; u.impactRy = 0; }
        }
        this.stats.airborne = airborne;
        let keep = 0;
        for (const u of this.fallen) if (F.time - u.deathAt < 1.8 &&
            (u.z > 0 || F.time - (u.landedAt ?? u.deathAt) < 0.65)) this.fallen[keep++] = u;
        this.fallen.length = keep;
    }
};