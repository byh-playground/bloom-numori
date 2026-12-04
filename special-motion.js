/* Numori special-unit motion samples. Presentation only; no damage or battle state.
 * Times in ms, translations in the existing 192 px bind frame. Positive X = right.
 * Render adapters can use the part matrices with the original atlas and 96,168 foot.
 * Attack phases in the preview are examples, not an authoritative combat clock. */
globalThis.NumoriSpecialMotion = (() => {
    'use strict';
    const TAU = Math.PI * 2,
        FOOT = [96, 168];
    const I = [1, 0, 0, 1, 0, 0];
    const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
    const smooth = (x) => {
        x = clamp(x);
        return x * x * (3 - 2 * x);
    };
    const lerp = (a, b, p) => a + (b - a) * p;
    const mix = (a, b, p) => [lerp(a[0], b[0], p), lerp(a[1], b[1], p)];
    const center = (p) => [p.at[0] + p.rect[2] / 2, p.at[1] + p.rect[3] / 2];
    const sole = (p) => [p.at[0] + p.rect[2] / 2, p.at[1] + p.rect[3] - 2];
    const matrix = (pivot, x = 0, y = 0, angle = 0, sx = 1, sy = 1) => {
        const [px, py] = pivot,
            c = Math.cos(angle),
            s = Math.sin(angle),
            a = c * sx,
            b = s * sx,
            d = c * sy,
            k = -s * sy;
        return [a, b, k, d, px + x - a * px - k * py, py + y - b * px - d * py];
    };
    const multiply = (p, q) => [
        p[0] * q[0] + p[2] * q[1],
        p[1] * q[0] + p[3] * q[1],
        p[0] * q[2] + p[2] * q[3],
        p[1] * q[2] + p[3] * q[3],
        p[0] * q[4] + p[2] * q[5] + p[4],
        p[1] * q[4] + p[3] * q[5] + p[5],
    ];
    const point = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
    const translate = (x, y) => [1, 0, 0, 1, x, y];
    const place = (part, pos, sx = 1, sy = sx, angle = 0) => {
        const p = center(part);
        return matrix(p, pos[0] - p[0], pos[1] - p[1], angle, sx, sy);
    };
    const specialDurationMs = 5200,
        walkDurationMs = 4200,
        gaitMs = 680;
    const wizardReleaseMs = 350,
        wizardCastMs = 910;
    const WALK_SPEED = 75,
        WALK_STRIDE = (WALK_SPEED * gaitMs) / 4000;
    function comboPreviewTime(id, elapsed) {
        if (id === 'sweeper' && elapsed >= 600) {
            const age = elapsed - 600;
            return 2600 + Math.min(age, 1000) + 420 * clamp((age - 1000) / 300);
        }
        if (id === 'bowler') {
            const age = elapsed % 1500;
            if (age < 200) return 2600 + (age * 360) / 200;
            if (age < 300) return 2960 + ((age - 200) * 320) / 100;
            if (age < 600) return 3280 + ((age - 300) * 340) / 300;
            return 3620 + age - 600;
        }
        return elapsed;
    }
    function sample(id, parts, mode, timeMs, runtime = null) {
        if (id === 'bowler' && mode === 'attack') mode = 'special';
        const nodes = Object.fromEntries(parts.map((p) => [p.id, p]));
        const local = {},
            absolute = {},
            hidden = new Set(),
            order = parts.map((p) => p.id),
            effects = [];
        let x = 0,
            z = 0,
            root = I,
            stage = '대기',
            expression = 'neutral',
            count = 0,
            rollAngle = null,
            groundCenter = null,
            ball = null;
        const elapsed = clamp(timeMs, 0, mode === 'walk' ? walkDurationMs : specialDurationMs);
        const t =
            mode === 'special' && !runtime?.attackPose ? comboPreviewTime(id, elapsed) : elapsed;
        const set = (name, dx = 0, dy = 0, a = 0, sx = 1, sy = 1) => {
            if (nodes[name]) local[name] = matrix(nodes[name].pivot, dx, dy, a, sx, sy);
        };
        const foot = (name, dx, dy, a = 0, sx = 1, sy = 1) => {
            absolute[name] = matrix(sole(nodes[name]), dx, dy, a, sx, sy);
        };
        const centerMove = (name, pos, sx = 1, sy = sx, a = 0) => {
            absolute[name] = place(nodes[name], pos, sx, sy, a);
        };
        const idle = () => {
            set('body', 0, -0.7 * Math.sin(t / 800), 0, 1, 1 + 0.004 * Math.sin(t / 800));
        };
        // During the stance half of the cycle the foot moves backward exactly as
        // fast as the body advances. During swing it lifts and advances forward.
        const gait = (tt, speed = WALK_SPEED) => {
            x = (speed * tt) / 1000;
            const q = (tt / gaitMs) % 1,
                stride = (speed * gaitMs) / 4000;
            stage = '이동 →';
            set('body', 0, -1.5 + 1.5 * Math.cos(q * 4 * Math.PI), 0.028 * Math.sin(q * TAU));
            for (const [name, phase] of [
                ['legL', q],
                ['legR', (q + 0.5) % 1],
            ]) {
                const stance = phase < 0.5,
                    swing = (phase - 0.5) * 2;
                const fx = stance ? stride * (1 - 4 * phase) : lerp(-stride, stride, swing);
                const fy = stance ? 0 : -11 * Math.sin(Math.PI * swing);
                foot(name, fx, fy, stance ? 0 : -0.2 * Math.sin(Math.PI * swing));
            }
            set(
                'armL',
                2.8 * Math.cos(q * TAU),
                -1.1 * Math.sin(q * TAU),
                0.08 * Math.cos(q * TAU),
            );
            set(
                'hand',
                -2.8 * Math.cos(q * TAU),
                1.1 * Math.sin(q * TAU),
                -0.08 * Math.cos(q * TAU),
            );
        };
        const tuckRoll = () => {
            const body = nodes.body,
                cp = center(body),
                radius = body.rect[3] / 2;
            const tuckMs = 260,
                rollMs = 2960,
                recoverMs = 280;
            const p = clamp((t - tuckMs) / rollMs),
                fold =
                    t < tuckMs
                        ? smooth(t / tuckMs)
                        : t < tuckMs + rollMs
                          ? 1
                          : 1 - smooth((t - tuckMs - rollMs) / recoverMs);
            // 1 whole revolution. Angular distance is obtained from traveled
            // distance, not an independent spin animation. The pivot is the
            // shell's own center, not the ground / normal body joint.
            const progress = p * p * (3 - 2 * p);
            x = radius * TAU * progress;
            rollAngle = runtime?.rollAngle ?? x / radius;
            root = multiply(
                translate(0, (FOOT[1] - cp[1] - radius) * fold),
                matrix(cp, 0, 0, rollAngle),
            );
            groundCenter = point(root, ...cp);
            stage =
                t < tuckMs
                    ? '손발 접기'
                    : t < tuckMs + rollMs
                      ? '구르기 →'
                      : t < tuckMs + rollMs + recoverMs
                        ? '펼치기'
                        : '대기';
            expression = fold > 0.6 ? 'attack' : 'neutral';
            for (const name of ['legL', 'legR', 'armL', 'hand']) {
                const c = center(nodes[name]);
                const dest = mix(c, cp, fold * 0.86);
                centerMove(name, dest, 1 - fold * 0.66);
            }
            // Tucked appendages remain underneath the shell. No separated hands.
            if (fold > 0.15)
                order.splice(
                    0,
                    order.length,
                    'legL',
                    'legR',
                    'armL',
                    'hand',
                    'body',
                    'face',
                    'weapon',
                );
            if (fold > 0.94) for (const name of ['legL', 'legR', 'armL', 'hand']) hidden.add(name);
        };
        // A punch follows a short anticipation, quick contact and longer return.
        const punch = (p, name) => {
            const f =
                p < 0.35
                    ? -0.13 * smooth(p / 0.35)
                    : p < 0.55
                      ? lerp(-0.13, 1, smooth((p - 0.35) / 0.2))
                      : 1 - smooth((p - 0.55) / 0.45);
            set(
                'body',
                (id === 'sweeper' || id === 'bowler' ? 10 : 5) * f,
                0,
                0.09 * f,
                1 + 0.04 * Math.abs(f),
                1 - 0.035 * Math.abs(f),
            );
            const c = center(nodes[name]),
                travel = name === 'armL' ? 97 : id === 'sweeper' ? 33 : id === 'bowler' ? 21 : 18;
            centerMove(
                name,
                [c[0] + travel * f, c[1] - 5 * Math.max(0, f)],
                1 + 0.15 * Math.max(0, f),
                1 + 0.1 * Math.max(0, f),
                0.08 * f,
            );
            expression = 'attack';
        };
        const ballRest = nodes.weapon ? center(nodes.weapon) : null;
        const bowlingHip = ballRest ? [ballRest[0] - 33, ballRest[1] - 6] : null;
        const carryBowlingBall = (tt) => {
            const carry = smooth(tt / 160),
                pos = mix(ballRest, bowlingHip, carry);
            centerMove('weapon', pos);
            centerMove('armL', mix(center(nodes.armL), [pos[0] - 22, pos[1] + 6], carry));
        };
        if (mode === 'walk') {
            if (id === 'roller') tuckRoll();
            else gait(Math.min(t, walkDurationMs));
        } else if (mode === 'hurt') {
            const p = clamp(t / 450),
                f = Math.sin(Math.PI * p);
            set('body', -8 * f, -3 * f, -0.1 * f, 1 + 0.03 * f, 1 - 0.03 * f);
            expression = p < 1 ? 'hurt' : 'neutral';
            stage = '피격';
        } else if (mode === 'attack') {
            if (id === 'roller') tuckRoll();
            else {
                const p = (t % 800) / 800;
                punch(p, 'hand');
                stage = '기본 공격';
            }
        } else if (mode === 'special') {
            if (id === 'roller') tuckRoll();
            else if (id === 'wizard') {
                const afterRelease = t - wizardReleaseMs;
                const load = smooth(t / wizardReleaseMs) * (1 - smooth(afterRelease / 180));
                const cast = smooth(afterRelease / 145) * (1 - smooth((t - 600) / 310));
                set('body', -3 * load + 3 * cast, 2 * load, -0.045 * load + 0.055 * cast);
                set('hat', 0, -0.9 * cast, -0.045 * cast);
                set('cape', 0, 0, -0.11 * cast);
                set('armL', -2 * cast, -2 * load, -0.12 * cast);
                set(
                    'hand',
                    -1.5 * load + 8.5 * cast,
                    -3 * load - 2 * cast,
                    -0.18 * load + 1.12 * cast,
                );
                expression = cast > 0.15 ? 'attack' : 'neutral';
                stage = afterRelease < 0 ? '충전' : '시전';
            } else if (id === 'leaper') {
                const crouchEnd = 380,
                    land = 1300,
                    recoveryEnd = 1840;
                const flight = clamp((t - crouchEnd) / (land - crouchEnd));
                const crush =
                    t < 280
                        ? smooth(t / 280)
                        : t < crouchEnd
                          ? 1 - smooth((t - 280) / (crouchEnd - 280))
                          : t < land
                            ? 0
                            : t < land + 130
                              ? smooth((t - land) / 130)
                              : 1 - smooth((t - land - 130) / (recoveryEnd - land - 130));
                const compression = clamp(crush) * 0.5;
                // Spring feet are scaled at the sole. Move the torso down by
                // the same change in spring height, keeping sockets attached.
                const springHeight = (nodes.legL.rect[3] + nodes.legR.rect[3]) / 2;
                for (const name of ['legL', 'legR'])
                    foot(name, 0, 0, 0, 1 + 0.1 * compression, 1 - compression);
                set('body', 0, springHeight * compression, 0, 1 + 0.025 * compression, 1);
                x = 260 * flight;
                z = 4 * 118 * flight * (1 - flight);
                if (t >= crouchEnd && t < land) {
                    const lean = 0.085 * Math.sin(flight * Math.PI);
                    root = matrix([96, 100], 0, 0, lean);
                    expression = 'attack';
                    stage = flight < 0.48 ? '도약 · 상승' : '도약 · 하강';
                } else if (t < crouchEnd) {
                    stage = '스프링 압축';
                    expression = 'attack';
                } else if (t < recoveryEnd) {
                    stage = '착지 · 충격';
                    expression = 'attack';
                } else stage = '착지 후 회복';
                if (t >= land && t < land + 600)
                    effects.push({
                        kind: 'impact',
                        x: 0,
                        y: 0,
                        age: (t - land) / 600,
                        radius: 112,
                        color: '#f4b648',
                    });
            } else if (id === 'sweeper' || id === 'bowler') {
                const basicMs = 300,
                    basicEnd = 2600,
                    p = t / basicMs;
                if (t < basicEnd) {
                    const beat = Math.floor(p),
                        phase = p % 1;
                    count = beat + Number(phase >= 0.55);
                    punch(phase, 'hand');
                    if (phase >= 0.55 && phase < 0.82)
                        effects.push({
                            kind: 'punch',
                            x: 103,
                            y: -54,
                            age: (phase - 0.55) / 0.27,
                        });
                    stage = `평타 ${beat + 1}/2`;
                } else {
                    expression = 'attack';
                    if (id === 'sweeper') {
                        count = 2;
                        const windEnd = 3100,
                            activeEnd = 3600,
                            recoveryEnd = 4020;
                        const wind = smooth((t - basicEnd) / (windEnd - basicEnd)),
                            p = clamp((t - windEnd) / (activeEnd - windEnd)),
                            recover = smooth((t - activeEnd) / (recoveryEnd - activeEnd));
                        const fistL = center(nodes.armL),
                            fistR = center(nodes.hand),
                            cx = (fistL[0] + fistR[0]) / 2,
                            cy = (fistL[1] + fistR[1]) / 2;
                        const restRadius = (fistR[0] - fistL[0]) / 2,
                            radius = lerp(restRadius, 82, wind * (1 - recover));
                        const angle = p * Math.PI - 0.35 * wind;
                        // Two opposing fists sweep a half turn in the horizontal
                        // plane, together covering 360 degrees, with depth order.
                        const left = [cx - radius * Math.cos(angle), cy - 27 * Math.sin(angle)],
                            right = [cx + radius * Math.cos(angle), cy + 27 * Math.sin(angle)];
                        centerMove(
                            'armL',
                            mix(left, fistR, recover),
                            1 + 0.11 * wind * (1 - recover),
                        );
                        centerMove(
                            'hand',
                            mix(right, fistL, recover),
                            1 + 0.11 * wind * (1 - recover),
                        );
                        const prep = wind * (1 - p);
                        set(
                            'body',
                            0,
                            4 * prep - 0.8 * Math.sin(p * Math.PI),
                            -0.11 * prep + 0.08 * Math.sin(p * TAU),
                            1 + 0.025 * prep - 0.07 * Math.sin(p * Math.PI),
                            1 - 0.04 * prep + 0.02 * Math.sin(p * Math.PI),
                        );
                        if (recover < 0.95 && Math.abs(Math.sin(angle)) > 0.04) {
                            const back = Math.sin(angle) > 0 ? 'armL' : 'hand',
                                front = back === 'armL' ? 'hand' : 'armL';
                            order.splice(
                                0,
                                order.length,
                                'legL',
                                'legR',
                                back,
                                'body',
                                'face',
                                front,
                            );
                        }
                        stage =
                            t < windEnd
                                ? '3타 · 양팔 준비'
                                : t < activeEnd
                                  ? '360° 휩쓸기'
                                  : t < recoveryEnd
                                    ? '회복'
                                    : '대기';
                        if (t >= windEnd) {
                            count = 3;
                            if (t < activeEnd + 240)
                                effects.push({
                                    kind: 'sweep',
                                    angle,
                                    age: clamp((t - activeEnd) / 240),
                                    radius: 115,
                                });
                        }
                        // After the two arms exchange sides, they remain there for the recovery.
                    } else {
                        const backEnd = 2960,
                            release = 3280,
                            followEnd = 3620;
                        const rest = bowlingHip,
                            ballR = nodes.weapon.rect[3] / 2;
                        const backswing = [34, 109],
                            releasePoint = [181, FOOT[1] - ballR];
                        let bpos = rest;
                        if (t < backEnd) {
                            const p = smooth((t - basicEnd) / (backEnd - basicEnd));
                            bpos = mix(rest, backswing, p);
                            set('body', -6 * p, -2 * p, -0.12 * p);
                        } else if (t < release) {
                            const p = smooth((t - backEnd) / (release - backEnd));
                            bpos = [
                                lerp(backswing[0], releasePoint[0], p),
                                lerp(backswing[1], releasePoint[1], p) + 16 * Math.sin(p * Math.PI),
                            ];
                            set('body', lerp(-6, 8, p), 0, lerp(-0.12, 0.11, p));
                        } else {
                            const p = smooth((t - release) / (followEnd - release));
                            set('body', 8 * (1 - p), 0, 0.11 * (1 - p));
                        }
                        if (t < release) {
                            centerMove('weapon', bpos);
                            const grip = smooth((t - basicEnd) / 140),
                                a = clamp((t - backEnd) / (release - backEnd)) * Math.PI;
                            const held = [
                                bpos[0] + 27 * Math.cos(a),
                                bpos[1] -
                                    13 -
                                    14 * Math.sin(a) +
                                    18 * clamp((t - backEnd) / (release - backEnd)),
                            ];
                            centerMove('hand', mix(center(nodes.hand), held, grip));
                            const support = center(nodes.armL),
                                p = smooth((t - basicEnd) / (backEnd - basicEnd));
                            centerMove('armL', mix([bpos[0] - 22, bpos[1] + 6], support, p));
                        } else {
                            if (t < followEnd) hidden.add('weapon');
                            else carryBowlingBall(160);
                            count = 1;
                            const q = clamp((t - release) / (followEnd - release)),
                                hand0 = [releasePoint[0] - 27, releasePoint[1] + 5];
                            const handRest = center(nodes.hand),
                                p = smooth(q);
                            centerMove('hand', [
                                lerp(hand0[0], handRest[0], p),
                                lerp(hand0[1], handRest[1], p) - 37 * Math.sin(Math.PI * q),
                            ]);
                            // The free ball starts exactly at the last held center.
                            // It rolls on the ground and its spin uses distance/radius.
                            const dt = (t - release) / 1000,
                                travel = 310 * dt - 30 * dt * dt;
                            ball = {
                                x: releasePoint[0] + travel,
                                y: releasePoint[1],
                                angle: travel / ballR,
                                radius: ballR,
                                part: nodes.weapon,
                            };
                        }
                        stage =
                            t < backEnd
                                ? '볼링공 준비'
                                : t < release
                                  ? '언더핸드 투구'
                                  : t < followEnd
                                    ? '공 놓기 · 팔로스루'
                                    : '공 굴러감';
                    }
                }
            } else if (id === 'blast') {
                const start = 680,
                    burst = 1180,
                    land = 1990;
                if (t < start) {
                    gait(t, 90);
                    stage = '접근';
                } else if (t < burst) {
                    x = (90 * start) / 1000;
                    set('body', 0, 3, 0, 1.025, 0.98);
                    stage = '폭발 준비';
                    expression = 'attack';
                    effects.push({
                        kind: 'warning',
                        x: 0,
                        y: 0,
                        radius: 103,
                        age: (t - start) / (burst - start),
                    });
                } else {
                    const p = clamp((t - burst) / (land - burst));
                    x = (90 * start) / 1000 - 122 * p;
                    z = 4 * 68 * p * (1 - p);
                    root = matrix([96, 88], 0, 0, -0.3 * Math.sin(p * Math.PI));
                    expression = p < 1 ? 'hurt' : 'neutral';
                    stage = p < 1 ? '폭발 반동' : '재접근 준비';
                    if (t < burst + 640)
                        effects.push({
                            kind: 'blast',
                            x: 122 * p,
                            y: 0,
                            radius: 115,
                            age: (t - burst) / 640,
                        });
                }
            } else if (id === 'flame' || id === 'electric' || id === 'gunner') {
                const active = t >= 520 && t < (id === 'gunner' ? 1920 : 1520);
                stage =
                    t < 520
                        ? '조준'
                        : active
                          ? id === 'gunner'
                              ? '7연사'
                              : id === 'flame'
                                ? '화염 방사'
                                : '연쇄 전격'
                          : '재장전';
                if (active) {
                    expression = 'attack';
                    const p = (t - 520) / 1000;
                    set('body', -0.8 * Math.abs(Math.sin(p * TAU * 5)));
                    if (id === 'gunner') set('hand', -4 * Math.max(0, 1 - ((t - 520) % 200) / 90));
                    effects.push({ kind: id, age: p });
                }
            }
        } else idle();
        const maps = {};
        function rec(part) {
            if (maps[part.id]) return maps[part.id];
            const parent = nodes[part.parent],
                m =
                    absolute[part.id] ??
                    multiply(
                        part.id === 'legL' || part.id === 'legR' || !parent ? I : rec(parent),
                        local[part.id] ?? I,
                    );
            return (maps[part.id] = m);
        }
        for (const part of parts) rec(part);
        return {
            x,
            z,
            root,
            maps,
            hidden,
            order,
            effects,
            stage,
            expression,
            count,
            rollAngle,
            groundCenter,
            ball,
        };
    }
    return Object.freeze({
        sample,
        point,
        center,
        wizardReleaseMs,
        wizardCastMs,
        sole,
        multiply,
        matrix,
        FOOT,
        specialDurationMs,
        walkDurationMs,
        gaitMs,
        WALK_SPEED,
        WALK_STRIDE,
    });
})();
