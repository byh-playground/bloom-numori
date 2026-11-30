/* Shared skeletal pose channels. Bind coordinates are relative to the 192px art tile.
   Each part inherits its parent's transform, then rotates around its own joint. */
globalThis.NumoriActorRig = (() => {
    'use strict';
    const rest = [0, 0, 0, 1, 1];
    const transform = (x = 0, y = 0, rotation = 0, sx = 1, sy = 1) => [x, y, rotation, sx, sy];
    const key = (t, joints = {}) => ({ t, joints });
    const neutral = [key(0), key(1)];
    const idle = [
        key(0),
        key(0.5, {
            body: transform(0, -1, 0, 0.995, 1.012),
            hand: transform(0, 0, -0.022),
            face: transform(0, -0.45),
        }),
        key(1),
    ];
    // Feet use sole-space targets. During stance the sole stays level while the
    // torso passes over it. The other foot lifts through a compact return arc.
    function gait(running) {
        const stride = running ? 14 : 10;
        const lift = running ? 15 : 12;
        const feet = [
            transform(stride, 0, -0.12),
            transform(stride * 0.65, 0),
            rest,
            transform(-stride * 0.65, 0),
            transform(-stride, 0, 0.16),
            transform(-stride * 0.65, -lift * 0.55, 0.28),
            transform(0, -lift, 0.06),
            transform(stride * 0.72, -lift * 0.6, -0.2),
        ];
        const keys = [];
        for (let step = 0; step <= feet.length; step++) {
            const phase = step % feet.length,
                angle = (phase * Math.PI * 2) / feet.length;
            const swing = Math.cos(angle);
            const lean = running ? 0.12 : 0.02;
            keys.push(
                key(step / feet.length, {
                    body: transform(
                        1.5 * Math.sin(angle),
                        1.8 + 2.3 * Math.cos(angle * 2),
                        lean + 0.025 * swing,
                    ),
                    legL: feet[phase],
                    legR: feet[(phase + feet.length / 2) % feet.length],
                    armL: transform(-2.5 * swing, swing, 0.23 * swing),
                    hand: transform(1.5 * swing, -swing, -0.105 * swing),
                }),
            );
        }
        return keys;
    }
    const walk = gait(false);
    const charge = gait(true);
    const hurt = [
        key(0),
        key(0.15, {
            body: transform(-7, -3, -0.11, 0.96, 1.04),
            hand: transform(-1, -2, -0.16),
            face: transform(0, 1, 0, 1.03, 0.76),
            legR: transform(0, -3, 0.16),
        }),
        key(0.52, { body: transform(1, 2, 0.024, 1.035, 0.975), hand: transform(0, 0, 0.055) }),
        key(1),
    ];
    const attackPhases = Object.freeze([0.34, 0.55, 0.69]);
    const [attackPrepare, attackImpact, attackFollow] = attackPhases;
    // Body, arms and gear use the same rig, with a distinct anticipation and contact for each role.
    const gestures = {
        shield: [
            {
                body: transform(-4, 4, -0.095),
                hand: transform(-5, 2, -0.17),
                armL: transform(1, -2, -0.2),
            },
            {
                body: transform(7, 2, 0.105),
                hand: transform(5, -1, -0.025),
                armL: transform(-2, 2, 0.22),
            },
            {
                body: transform(4, 3, 0.06),
                hand: transform(3, 0, -0.015),
                armL: transform(-2, 0, 0.1),
            },
        ],
        archer: [
            {
                body: transform(-2, 1, -0.06),
                hand: transform(3, -2),
                armL: transform(-9, -1, -0.08),
            },
            {
                body: transform(-3, 0, -0.092),
                hand: transform(2, -2, -0.04),
                armL: transform(-6, -3, 0.22),
            },
            {
                body: transform(-1, 1, -0.046),
                hand: transform(1, 0, 0.05),
                armL: transform(-3, -2, 0.14),
            },
        ],
        spear: [
            {
                body: transform(-4, 3, -0.095),
                hand: transform(-4, 4, 0.72),
                armL: transform(2, 0, -0.22),
            },
            {
                body: transform(8, 3, 0.105),
                hand: transform(4, -1, 1.4),
                armL: transform(-1, 2, 0.26),
            },
            {
                body: transform(6, 4, 0.08),
                hand: transform(3, 2, 1.48),
                armL: transform(-1, 1, 0.18),
            },
        ],
        charger: [
            {
                body: transform(-5, 5, -0.065, 1.02, 0.92),
                hand: transform(-2, 0, -0.2),
                armL: transform(2, -1, 0.2),
                legR: transform(1, -4, 0.13),
            },
            {
                body: transform(8, 0, 0.17, 1.04, 0.95),
                hand: transform(3, -3, 0.24),
                armL: transform(-3, 1, -0.24),
                legL: transform(-3, -4, 0.22),
                legR: transform(4, 1, -0.2),
            },
            {
                body: transform(7, 3, 0.125),
                hand: transform(2, 0, 0.14),
                armL: transform(-1, -1, -0.12),
                legL: transform(-3, -4, 0.17),
            },
        ],
        thrower: [
            {
                body: transform(-3, 3, -0.13),
                hand: transform(0, -3, -0.65),
                armL: transform(0, 1, 0.18),
            },
            {
                body: transform(5, 0, 0.15),
                hand: transform(86, -19, 1.03),
                armL: transform(-1, 1, -0.24),
            },
            {
                body: transform(5, 3, 0.11),
                hand: transform(97, 1, 1.28),
                armL: transform(-1, 2, -0.14),
            },
        ],
        worker: [
            {
                body: transform(-3, 0, -0.085),
                hand: transform(-2, -3, -0.91),
                armL: transform(1, -2, -0.22),
            },
            {
                body: transform(5, 5, 0.12, 1.01, 0.97),
                hand: transform(0, 2, 0.99),
                armL: transform(-2, 1, 0.23),
            },
            {
                body: transform(4, 6, 0.085),
                hand: transform(-1, 2, 1.08),
                armL: transform(-1, 2, 0.14),
            },
        ],
    };
    function clipsFor(type) {
        const [prepare, contact, followThrough] = gestures[type];
        const attack = [key(0), key(attackPrepare, prepare), key(0.41, prepare)];
        if (type === 'thrower') {
            attack.push(
                key(0.49, {
                    body: transform(1, 1, 0.025),
                    hand: transform(32, -28, 0.32),
                    armL: transform(0, 1, -0.05),
                }),
            );
        }
        attack.push(key(attackImpact, contact), key(attackFollow, followThrough));
        if (type === 'thrower') {
            attack.push(
                key(0.85, {
                    body: transform(2, 1, 0.03),
                    hand: transform(54, -11, 0.48),
                    armL: transform(0, 1, -0.05),
                }),
            );
        }
        attack.push(key(1));
        const planted = {
            body: transform(-2, 3, -0.04, 1.03, 0.96),
            hand: transform(3, -2, 0.75),
            weapon: transform(0, 0, 0.18),
            legL: transform(-1, 0, 0.12),
            legR: transform(1, 0, -0.12),
        };
        const block = [
            key(0, { body: transform(-3, 2, -0.06), hand: transform(-1, -2, -0.17) }),
            key(0.2, {
                body: transform(-4, 3, -0.065, 1.04, 0.96),
                hand: transform(3, -3, 0.07),
                legR: transform(2, 0, -0.1),
            }),
            key(0.68, { body: transform(-1, 1, -0.02), hand: transform(2, -1, 0.04) }),
            key(1),
        ];
        return {
            still: neutral,
            idle,
            walk,
            charge,
            attack,
            hurt,
            block,
            brace: [key(0, planted), key(1, planted)],
            dig: attack,
        };
    }
    const identity = new Float64Array([1, 0, 0, 1, 0, 0]);
    const footLift = { shield: { legR: 0.7 }, charger: { legL: 0.7, legR: 0.7 } };
    function makeNode(part) {
        return { part, m: new Float64Array(6), parent: null, rect: part.rect };
    }
    function makeBowString(rect, nodes, byName) {
        const bow = byName.get('weapon'),
            arrow = byName.get('arrow');
        if (!rect || !bow?.part.tips || !arrow?.part.nock) return null;
        const segments = [makeNode({ at: [0, 0], rect }), makeNode({ at: [0, 0], rect })];
        // The archer's body occludes the string wherever it crosses the face.
        const behindArcher = Math.min(
            ...['body', 'hand', 'armL', 'weapon', 'arrow'].map((id) =>
                nodes.indexOf(byName.get(id)),
            ),
        );
        nodes.splice(behindArcher, 0, ...segments);
        return { bow, arrow, segments, points: new Float64Array(6) };
    }
    function mapPoint(m, [x, y], output, offset) {
        output[offset] = m[0] * x + m[2] * y + m[4];
        output[offset + 1] = m[1] * x + m[3] * y + m[5];
    }
    function setSegment(node, x0, y0, x1, y1) {
        const dx = x1 - x0,
            dy = y1 - y0;
        const length = Math.hypot(dx, dy);
        const thickness = 2.8;
        const nx = (-dy * thickness) / length,
            ny = (dx * thickness) / length;
        node.rect = node.part.rect;
        node.m[0] = dx;
        node.m[1] = dy;
        node.m[2] = nx;
        node.m[3] = ny;
        node.m[4] = x0 - nx * 0.5;
        node.m[5] = y0 - ny * 0.5;
    }
    function poseBowString({ bow, arrow, segments, points }) {
        const [top, bottom] = bow.part.tips;
        mapPoint(bow.m, top, points, 0);
        mapPoint(bow.m, bottom, points, 4);
        if (arrow.rect) {
            mapPoint(arrow.m, arrow.part.nock, points, 2);
            setSegment(segments[0], points[0], points[1], points[2], points[3]);
            setSegment(segments[1], points[2], points[3], points[4], points[5]);
        } else {
            setSegment(segments[0], points[0], points[1], points[4], points[5]);
            segments[1].rect = null;
        }
    }
    function create(data, image) {
        if (!image || !data?.roles) return null;
        const rigs = {};
        for (const [type, definitions] of Object.entries(data.roles)) {
            const nodes = definitions.map(makeNode);
            const byName = new Map(nodes.map((n) => [n.part.id, n]));
            for (const node of nodes) {
                const { id, parent, at, rect, sole } = node.part;
                node.parent = byName.get(parent);
                if (id === 'legL' || id === 'legR')
                    node.sole = sole || [at[0] + rect[2] * 0.5, at[1] + rect[3] - 2];
                node.liftScale = footLift[type]?.[id] ?? 1;
            }
            // Painter order is independent of joint order: feet can be drawn behind their parent.
            const depth = (n) => (n.parent ? 1 + depth(n.parent) : 0);
            const parentsFirst = [...nodes].sort((a, b) => depth(a) - depth(b));
            const bowString = makeBowString(data.stringPixel, nodes, byName);
            const body = byName.get('body'),
                legL = byName.get('legL'),
                legR = byName.get('legR');
            const withoutFeet = nodes.filter((n) => !n.sole);
            const stepOrder = (support, lifted) =>
                withoutFeet.flatMap((n) =>
                    n === body
                        ? type === 'charger'
                            ? [support, lifted, n]
                            : [support, n, lifted]
                        : [n],
                );
            const thrown = type === 'thrower' ? byName.get('weapon') : null;
            const projectile = thrown || byName.get('arrow');
            const releaseOrder = thrown
                ? [thrown.parent, ...nodes.filter((n) => n !== thrown.parent)]
                : nodes;
            rigs[type] = {
                nodes,
                leftSupport: stepOrder(legL, legR),
                rightSupport: stepOrder(legR, legL),
                releaseOrder,
                parentsFirst,
                bowString,
                projectile,
                clips: clipsFor(type),
            };
        }
        function evaluate(type, clip, phase) {
            const rig = rigs[type],
                frames = rig.clips[clip] || neutral;
            phase = Math.max(0, Math.min(1, phase));
            let i = 1;
            while (i + 1 < frames.length && frames[i].t < phase) i++;
            const next = frames[i],
                prev = frames[i - 1];
            const stepping = clip === 'walk' || clip === 'charge';
            const progress = (phase - prev.t) / (next.t - prev.t);
            const f = stepping ? progress : (1 - Math.cos(Math.PI * progress)) * 0.5;
            const expression =
                clip === 'hurt'
                    ? 'hurt'
                    : clip === 'attack' ||
                        clip === 'brace' ||
                        clip === 'charge' ||
                        clip === 'block' ||
                        clip === 'dig'
                      ? 'attack'
                      : 'neutral';
            const released = clip === 'attack' && phase >= attackImpact;
            for (const n of rig.parentsFirst) {
                n.rect =
                    released && n === rig.projectile
                        ? null
                        : n.part.variants?.[expression] || n.part.rect;
                const { id } = n.part,
                    footTarget = n.sole,
                    pivot = footTarget || n.part.pivot,
                    parent = footTarget ? identity : n.parent?.m || identity,
                    a = prev.joints[id] || rest,
                    b = next.joints[id] || rest;
                if (a === rest && b === rest) {
                    n.m.set(parent);
                    continue;
                }
                // The shield overlaps the leading boot and the low charger torso overlaps both.
                // Shorten the lift there so their toes still clear the bottom silhouette.
                const liftScale = stepping ? n.liftScale : 1;
                const x = a[0] + (b[0] - a[0]) * f,
                    y = (a[1] + (b[1] - a[1]) * f) * liftScale,
                    angle = a[2] + (b[2] - a[2]) * f;
                const sx = a[3] + (b[3] - a[3]) * f,
                    sy = a[4] + (b[4] - a[4]) * f;
                const co = Math.cos(angle),
                    si = Math.sin(angle);
                const A = co * sx,
                    B = si * sx,
                    C = -si * sy,
                    D = co * sy;
                const tx = pivot[0] + x - A * pivot[0] - C * pivot[1],
                    ty = pivot[1] + y - B * pivot[0] - D * pivot[1];
                const p = parent,
                    m = n.m;
                m[0] = p[0] * A + p[2] * B;
                m[1] = p[1] * A + p[3] * B;
                m[2] = p[0] * C + p[2] * D;
                m[3] = p[1] * C + p[3] * D;
                m[4] = p[0] * tx + p[2] * ty + p[4];
                m[5] = p[1] * tx + p[3] * ty + p[5];
            }
            if (rig.bowString) poseBowString(rig.bowString);
            if (stepping) return phase < 0.5 || phase === 1 ? rig.leftSupport : rig.rightSupport;
            return released ? rig.releaseOrder : rig.nodes;
        }
        function draw(ctx, type, clip, phase, material = image) {
            for (const { part, m, rect } of evaluate(type, clip, phase)) {
                if (!rect) continue;
                ctx.save();
                ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
                ctx.drawImage(
                    material,
                    rect[0],
                    rect[1],
                    rect[2],
                    rect[3],
                    part.at[0],
                    part.at[1],
                    rect[2],
                    rect[3],
                );
                ctx.restore();
            }
        }
        // The GameKit batch applies the camera once to all projected-world quads.
        // Fold the part's bind rectangle into its hierarchy transform, then anchor at the feet.
        function drawGPU(batch, material, type, clip, phase, x, y, scaleX, scaleY, footX, footY) {
            let count = 0;
            for (const { part, m, rect } of evaluate(type, clip, phase)) {
                if (!rect) continue;
                const bx = part.at[0],
                    by = part.at[1];
                const tx = x + scaleX * (m[0] * bx + m[2] * by + m[4] - footX);
                const ty = y + scaleY * (m[1] * bx + m[3] * by + m[5] - footY);
                batch.part(
                    material,
                    rect[0],
                    rect[1],
                    rect[2],
                    rect[3],
                    scaleX * m[0],
                    scaleY * m[1],
                    scaleX * m[2],
                    scaleY * m[3],
                    tx,
                    ty,
                );
                count++;
            }
            return count;
        }
        return { draw, drawGPU };
    }
    return Object.freeze({ create, attackImpact, attackPhases });
})();
