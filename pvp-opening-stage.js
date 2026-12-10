globalThis.NumoriOpeningStage = (() => {
    const tickSeconds = 1 / Battle.settings.tickRate;
    const squad = ['shield', 'spear', 'archer', 'charger'];

    function place(field, side, route, x, y, count, roles = squad) {
        const facing = side === 0 ? 1 : -1;
        const waypoint = route === 'bridge' ? 1 : side === 0 ? 4 : 2;
        for (let i = 0; i < count; i++) {
            const type = roles[i % roles.length];
            field.deployUnit(
                side,
                type,
                Battle.types[type],
                x - facing * (i % 4) * 23,
                y + (Math.floor(i / 4) - 1) * 26,
                { route, waypoint, offset: (Math.floor(i / 4) - 1) * 27 },
            );
        }
    }

    // Only initial positions and capture progress are staged. The same Field used
    // by a match owns enlistment, attacks, damage, recoil, flight and casualties.
    function record(field, duration, beforeTick = () => {}) {
        const time = () => Math.round(field.time * 1000) / 1000;
        let bridgeHit = null;
        let giantHit = null;
        const unitPose = (u) =>
            NumoriPresentation.unitTiming(field, u, {
                ...u,
                target: null,
                structureTarget: null,
                timing: undefined,
                special: u.special ? { ...u.special } : null,
            });
        const shotPose = (shot) => ({ ...shot, target: null });
        function frame() {
            const tactical = field.tacticalStation;
            const camp = field.station;
            const wizard = tactical.last ? { ...tactical.last } : null;
            const impact = wizard?.impact ? { ...wizard.impact } : null;
            for (const event of field.damageFx.values()) {
                if (
                    !bridgeHit &&
                    event.targetId > 0 &&
                    Math.abs(event.y - 900) < 85 &&
                    Math.abs(event.x - 1500) < 145
                )
                    bridgeHit = { ...event };
                if (!giantHit && event.style === 'giantBlast') giantHit = { ...event };
            }
            return {
                time: time(),
                units: [...field.units, ...field.fallen].map(unitPose),
                effects: field.effects.map((e) => ({ ...e })),
                projectiles: field.projectiles.map(shotPose),
                tactic: {
                    progress: tactical.progress,
                    recruit: tactical.lastRecruit,
                    wizard,
                    impact,
                },
                giant: { progress: camp.progress, kind: camp.giantKind, recruit: camp.lastRecruit },
                giantHit,
                bridgeHit,
            };
        }
        const frames = [frame()];
        for (let i = 1; i <= Math.ceil(duration / tickSeconds); i++) {
            beforeTick(field, i);
            field.step(tickSeconds);
            frames.push(frame());
        }
        return (seconds) => {
            const exact = Math.max(0, Math.min(frames.length - 1, seconds / tickSeconds));
            const index = Math.floor(exact + 1e-8);
            const current = frames[index];
            const next = frames[index + 1];
            const alpha = next ? Math.max(0, exact - index) : 0;
            if (!alpha) return current;
            const positions = new Map(next.units.map((u) => [u.id, u]));
            return {
                ...current,
                time: seconds,
                units: current.units.map((u) => {
                    const v = positions.get(u.id);
                    if (!v) return u;
                    const blend = (k) => u[k] + (v[k] - u[k]) * alpha;
                    return {
                        ...u,
                        x: blend('x'),
                        y: blend('y'),
                        z: blend('z'),
                        walkDistance: blend('walkDistance'),
                    };
                }),
            };
        };
    }

    function formulaStage(side) {
        const field = Battle.create(8);
        const equation =
            side === 0
                ? MathCore.op('mul', MathCore.num('2'), MathCore.num('5'))
                : MathCore.op('add', MathCore.num('9'), MathCore.num('1'));
        return record(field, 4, (battle, i) => {
            if (i !== 5) return;
            // Stage the approved equations and feed their real result into normal, same-mode deployment.
            const count = MathCore.evaluate(equation).value;
            battle.spawn(side, 'shield', Math.ceil(count / 2));
            battle.spawn(side, 'spear', Math.floor(count / 2));
            if (side === 0) battle.spawn(0, 'blast', 2);
        });
    }

    function create(bridgeSeconds) {
        const overview = Battle.create(8);
        place(overview, 0, 'bridge', 900, 900, 14);
        place(overview, 1, 'bridge', 2100, 900, 14);

        const field = Battle.create(8); // Reproducible neutral Bulwark and first wizard Meteor.
        const upper = field.tacticalStation,
            supply = field.station;
        upper.claimant = 0;
        upper.progress = 1 - 0.6 / Battle.settings.tacticCaptureSeconds;
        supply.claimant = 1;
        supply.progress = 1 - 0.6 / Battle.settings.captureSeconds;
        for (const [route, side, x, y] of [
            ['upper', 0, 1500, 580],
            ['supply', 1, 1500, 1220],
        ]) {
            const dir = side === 0 ? 1 : -1;
            for (let i = 0; i < 7; i++)
                place(
                    field,
                    side,
                    route,
                    x + ((i % 3) - 1) * 25,
                    y + 26 + (Math.floor(i / 3) - 1) * 28,
                    1,
                    ['shield'],
                );
            for (let i = 0; i < 6; i++)
                place(
                    field,
                    1 - side,
                    route,
                    x + dir * ((route === 'upper' ? 225 : 115) + (i % 3) * 19),
                    y + 26 + (Math.floor(i / 3) - 0.5) * 33,
                    1,
                    ['shield'],
                );
        }
        // Central forces are a separate shot of the same battlefield layout.
        const centre = Battle.create(8);
        place(centre, 0, 'bridge', 1370, 900, 14, ['shield', 'spear', 'charger']);
        place(centre, 1, 'bridge', 1630, 900, 14, ['shield', 'spear', 'charger']);
        const collision = record(centre, 7);
        const first = collision(7).bridgeHit?.born ?? bridgeSeconds;
        return {
            layout: field.layout,
            overview: record(overview, 1.5),
            red: formulaStage(1),
            blue: formulaStage(0),
            altars: record(field, 4),
            // Anchor the title handoff to the recorded first hit, while keeping shot length fixed.
            bridge: (time) =>
                collision(
                    Math.max(
                        0,
                        first + (time - bridgeSeconds) * Math.min(1, first / bridgeSeconds),
                    ),
                ),
        };
    }
    return { create };
})();
