globalThis.NumoriOpening = (() => {
    const W = 960;
    const H = 540;
    const END = 15840;
    const CUTS = [0, 1320, 2200, 3770, 4620, 6430, 9280, 12030, 14290, END];
    const CONTACT = CUTS[8];
    const BRIDGE_LENGTH = (CUTS[8] - CUTS[7]) / 1000;
    const BLUE = '#45c8eb';
    const RED = '#fc8c78';
    const GOLD = '#ffd569';
    const STORAGE = 'numori-pvp-opening-seen';
    const limits = (p) => Math.max(0, Math.min(1, p));
    const ease = (p) => {
        const t = limits(p);
        return t * t * (3 - 2 * t);
    };
    const easeIn = (p) => limits(p) ** 3;
    const easeOut = (p) => 1 - (1 - limits(p)) ** 3;
    const easeOutQuint = (p) => 1 - (1 - limits(p)) ** 5;
    function paintFactory(canvas, stage) {
        const c = canvas.getContext('2d', { alpha: false });
        if (!c) throw new Error('오프닝 화면을 그릴 수 없습니다.');
        let camera;
        function path(fill, points, stroke = null, width = 3) {
            c.beginPath();
            c.moveTo(...points[0]);
            for (const p of points.slice(1)) c.lineTo(...p);
            if (fill) {
                c.closePath();
                c.fillStyle = fill;
                c.fill();
            }
            if (stroke) {
                c.strokeStyle = stroke;
                c.lineWidth = width;
                c.stroke();
            }
        }
        function oval(fill, x, y, rx, ry, stroke = null) {
            c.beginPath();
            c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
            c.fillStyle = fill;
            c.fill();
            if (stroke) {
                c.lineWidth = 3;
                c.strokeStyle = stroke;
                c.stroke();
            }
        }
        const visual = NumoriWorld.openingAssets(stage.layout);
        const ratios = visual.ratio;
        const stagePlate = document.createElement('canvas');
        stagePlate.width = W;
        stagePlate.height = H;
        const mapContext = stagePlate.getContext('2d', { alpha: false });
        let plateKey = '';
        function battlefield({ x, scale, foot, height, depth, bases = false }) {
            const row = (worldY) => foot + (worldY - 900) * height;
            const widthAt = (v) => scale * (1 + (depth * (v - foot)) / 540);
            const col = (worldX, v) => W / 2 + (worldX - x) * widthAt(v);
            camera = { row, widthAt, col };
            const key = [x, scale, foot, height, depth, bases].join('/');
            if (plateKey === key) {
                c.drawImage(stagePlate, 0, 0);
                return;
            }
            plateKey = key;
            mapContext.imageSmoothingEnabled = true;
            mapContext.fillStyle = '#a4cba0';
            mapContext.fillRect(0, 0, W, H);
            // Resample the actual map from a lower camera angle; rescale sprites at their ground anchors.
            for (let y = 0; y < H; y += 3) {
                const sc = widthAt(y + 1.5);
                const sourceY = (900 + (y - foot) / height) * ratios;
                const sampleH = (3 / height) * ratios;
                const left = col(0, y + 1.5);
                const sourceX = Math.max(0, -left / sc);
                const sampleW = Math.min(
                    visual.terrain.width - sourceX,
                    (W - Math.max(0, left)) / sc,
                );
                if (sampleW <= 0 || sourceY >= visual.terrain.height || sourceY + sampleH <= 0)
                    continue;
                mapContext.drawImage(
                    visual.terrain,
                    sourceX,
                    sourceY,
                    sampleW,
                    sampleH,
                    Math.max(0, left),
                    y,
                    sampleW * sc,
                    3,
                );
            }
            const objects = bases
                ? [
                      ...visual.props.filter((o) => o.y < 900),
                      { x: 360, y: 900, s: 1, sprite: visual.baseArt(0), alpha: 1 },
                      { x: 2640, y: 900, s: 1, sprite: visual.baseArt(1), alpha: 1 },
                      ...visual.props.filter((o) => o.y >= 900),
                  ]
                : visual.props;
            for (const o of objects) {
                const y = row(o.y);
                if (y < -24 || y > H + 140) continue;
                const px = col(o.x, y),
                    z = widthAt(y) * o.s;
                if (px < -140 || px > W + 140) continue;
                mapContext.globalAlpha = o.alpha;
                visual.blit(mapContext, o.sprite, px, y, z);
            }
            mapContext.globalAlpha = 1;
            c.drawImage(stagePlate, 0, 0);
        }
        function glow(x, y, color, amount, t) {
            const strength = limits(amount);
            if (!strength) return;
            c.save();
            c.globalAlpha = strength;
            const g = c.createRadialGradient(x, y, 2, x, y, 109);
            g.addColorStop(0, '#fff3bb');
            g.addColorStop(0.35, color);
            g.addColorStop(1, '#fff3bb00');
            c.fillStyle = g;
            c.fillRect(x - 110, y - 110, 220, 220);
            for (let i = 0; i < 10; i++) {
                const a = (i * 2 * Math.PI) / 10;
                const r = 25 + t * 82;
                const x1 = x + r * Math.cos(a),
                    y1 = y + r * Math.sin(a) * 0.55;
                path(
                    null,
                    [
                        [x1, y1],
                        [x1 + Math.cos(a) * 16, y1 + Math.sin(a) * 11],
                    ],
                    color,
                    3,
                );
            }
            c.restore();
        }
        function text(value, x, y, size, fill = '#fffde5') {
            c.font = `900 ${size}px system-ui, "Malgun Gothic", sans-serif`;
            c.textBaseline = 'middle';
            c.textAlign = 'center';
            c.fillStyle = fill;
            c.fillText(String(value), x, y);
        }
        function summonCircle(x, y, theme, strength) {
            oval('#ffe9bc2b', x, y, 109, 26, theme);
            oval('#ffe9bc22', x, y, 78, 16, theme);
            if (strength > 0) glow(x, y - 6, theme, strength, 1 - strength);
        }
        const { blit, giantSprites, tacticPedestal, tacticCrystal, tacticExplosion, meteorArt } =
            visual;
        const giantArt = giantSprites().bulwark;
        function project(x, y) {
            const sy = camera.row(y);
            return { x: camera.col(x, sy), y: sy, z: camera.widthAt(sy) };
        }
        function filmSprite(sprite, p, lift = 0, m = 1, alpha = 1, angle = 0, facing = 1) {
            if (alpha <= 0) return;
            c.save();
            c.globalAlpha = alpha;
            c.translate(p.x, p.y - lift * p.z);
            c.rotate(angle);
            c.scale(facing, 1);
            blit(c, sprite, 0, 0, p.z * m);
            c.restore();
        }
        function captureBeat(p, ratio, team, t, claim) {
            const age = t - claim;
            const fade = t < claim ? 1 : 1 - easeOut(age / 0.48);
            const radius = 116 * p.z;
            c.save();
            c.globalAlpha = fade;
            oval('#322a4928', p.x, p.y, radius, radius * 0.49, '#f2e3bb8c');
            c.beginPath();
            c.ellipse(
                p.x,
                p.y,
                radius,
                radius * 0.49,
                0,
                -Math.PI / 2,
                -Math.PI / 2 + Math.PI * 2 * ratio,
            );
            c.strokeStyle = team;
            c.lineWidth = Math.max(3, 3.15 * p.z);
            c.stroke();
            c.restore();
            if (age >= 0 && age < 0.5) glow(p.x, p.y, team, fade * 0.82, easeOut(age / 0.5));
        }
        function drawUnits(frame, route) {
            for (const u of frame.units
                .filter((u) => u.route === route)
                .sort((a, b) => a.y - b.y || a.id - b.id)) {
                const p = project(u.x, u.y);
                if (p.x < -160 || p.x > W + 160 || p.y < -30 || p.y > H + 160) continue;
                c.save();
                c.translate(p.x, p.y);
                c.scale(p.z, p.z);
                visual.unitPaint(c, u, frame.time);
                c.restore();
            }
        }
        function projectiles(frame, routeY) {
            for (const shot of frame.projectiles) {
                if (Math.abs(shot.y - routeY) > 120) continue;
                const a = project(shot.x, shot.y);
                const end = project(shot.x - Math.sign(shot.dx) * 15, shot.y);
                path(
                    null,
                    [
                        [end.x, end.y - (shot.z ?? 0) * a.z],
                        [a.x, a.y - (shot.z ?? 0) * a.z],
                    ],
                    '#fce9ae',
                    3,
                );
            }
        }
        function summon(side, t, still, close) {
            const frame = (side === 0 ? stage.blue : stage.red)(t);
            const theme = side === 0 ? BLUE : RED;
            const pan = still ? 0 : ease((t - 0.1) / 2.4);
            const toward = side === 0 ? 1 : -1;
            const x = side === 0 ? 575 : 2425;
            battlefield({
                x: x + toward * 82 * pan,
                scale: close ? 1.72 : 1.03,
                foot: close ? 427 : 400,
                height: close ? 1.14 : 0.66,
                depth: 0.5,
                bases: true,
            });
            const launch = frame.effects.find((e) => e.kind === 'summon');
            if (launch) {
                const p = project(launch.x, launch.y);
                const age = frame.time - launch.born;
                summonCircle(p.x, p.y, theme, 0.9 * (1 - easeOut(age / 1.05)));
            }
            if (!close) {
                const p = project(side === 0 ? 475 : 2525, 900);
                c.save();
                const appear = still ? 1 : easeOut((t - 0.08) / 0.2);
                c.globalAlpha = appear * (1 - 0.3 * easeIn((t - 0.48) / 0.4));
                c.shadowColor = '#172a33';
                c.shadowBlur = 9;
                c.shadowOffsetY = 3;
                text(
                    side === 0 ? '2 × 5 = 10' : '9 + 1 = 10',
                    p.x,
                    p.y - 123 - 21 * easeOut(t / 0.84),
                    46,
                    '#fff3c9',
                );
                c.restore();
            }
            drawUnits(frame, 'bridge');
            return { spawn: !!launch };
        }
        function impactDust(p, age, theme, still) {
            if (age < 0 || age > 0.77) return;
            const life = limits(age / 0.77),
                travel = easeOut(life);
            c.save();
            c.globalAlpha = (1 - life) * 0.78;
            c.beginPath();
            c.ellipse(
                p.x,
                p.y,
                p.z * (12 + travel * 77),
                p.z * (6 + travel * 30),
                0,
                0,
                Math.PI * 2,
            );
            c.strokeStyle = theme;
            c.lineWidth = 4 * (1 - life) + 1;
            c.stroke();
            if (!still)
                for (let i = 0; i < 15; i++) {
                    const a = i * 2.39996;
                    oval(
                        i % 3 === 0 ? '#fff0b5' : theme,
                        p.x + Math.cos(a) * (16 + travel * (42 + (i % 4) * 7)) * p.z,
                        p.y +
                            Math.sin(a) * travel * 36 * p.z -
                            Math.sin(life * Math.PI) * (12 + (i % 3) * 11),
                        (2 + travel * 2.4) * p.z,
                        (1.8 + travel) * p.z,
                    );
                }
            c.restore();
        }
        function wizardCapture(t, still) {
            // Hold a fraction longer on the first cast, not on a made-up impact pose.
            const frame = stage.altars(t <= 0.6 ? t : 0.6 + (t - 0.6) * 0.69);
            const { tactic } = frame;
            const pan = still ? 0.52 : ease((t - 0.25) / 2.35);
            const altar = stage.layout.routes.upper[3];
            battlefield({
                x: 1520 + 106 * pan,
                scale: 1.74 + pan * 0.18,
                foot: 715,
                height: 1.34,
                depth: 0.37,
            });
            const site = project(altar.x, altar.y);
            captureBeat(
                site,
                tactic.recruit ? 1 : tactic.progress,
                BLUE,
                frame.time,
                tactic.recruit?.time ?? Infinity,
            );
            filmSprite(tacticPedestal, site);
            const core = still ? 0 : Math.sin(t * 9) * 6;
            filmSprite(
                tacticCrystal,
                site,
                43 + core,
                0.9,
                tactic.recruit?.time == null
                    ? 1
                    : 0.22 + 0.78 * (1 - easeOut((frame.time - tactic.recruit.time) / 0.48)),
            );
            drawUnits(frame, 'upper');
            projectiles(frame, altar.y);
            if (tactic.wizard?.kind === 'meteor') {
                const cast = tactic.wizard;
                const target = project(cast.x, cast.y);
                if (!tactic.impact) {
                    const fall = easeIn(
                        (frame.time - cast.time) / (Battle.tactics.meteor.windupMs / 1000),
                    );
                    oval(
                        '#ff8e4344',
                        target.x,
                        target.y,
                        target.z * (35 + fall * 24),
                        target.z * (14 + fall * 9),
                        '#ffca72',
                    );
                    filmSprite(
                        meteorArt,
                        { ...target, x: target.x + (1 - fall) * 78 },
                        162 * (1 - fall) + 17,
                        0.87,
                        1,
                        -0.2,
                    );
                } else {
                    const age = frame.time - tactic.impact.time;
                    filmSprite(
                        tacticExplosion,
                        target,
                        20,
                        0.64 + easeOut(age / 0.56) * 0.78,
                        1 - easeOut(age / 0.68),
                    );
                    impactDust(target, age, '#ffd589', still);
                }
            }
            return { capture: !!tactic.recruit, cast: !!tactic.wizard, hit: !!tactic.impact };
        }
        function giantCapture(t, still) {
            const frame = stage.altars(t);
            const pan = still ? 0.45 : ease((t - 0.25) / 2.35);
            const altar = stage.layout.routes.supply[3];
            const { giant, giantHit } = frame;
            battlefield({
                x: 1485 - 88 * pan,
                scale: 1.67 + pan * 0.14,
                foot: 63,
                height: 1.23,
                depth: 0.39,
            });
            const site = project(altar.x, altar.y);
            captureBeat(
                site,
                giant.recruit ? 1 : giant.progress,
                RED,
                frame.time,
                giant.recruit?.time ?? Infinity,
            );
            if (giant.kind)
                filmSprite(giantArt[0], site, still ? 0 : Math.sin(t * 8) * 2, 1, 1, 0, -1);
            drawUnits(frame, 'supply');
            projectiles(frame, altar.y);
            if (giantHit) {
                const pos = project(giantHit.x, giantHit.y);
                const age = frame.time - giantHit.born;
                if (age < 0.32) {
                    c.save();
                    c.globalAlpha = 1 - easeOut(age / 0.32);
                    c.beginPath();
                    c.ellipse(
                        pos.x,
                        pos.y - pos.z * 11,
                        pos.z * (24 + 35 * easeOut(age / 0.32)),
                        pos.z * 16,
                        -0.12,
                        1.65,
                        4.72,
                    );
                    c.strokeStyle = '#fff0bf';
                    c.lineWidth = 5;
                    c.stroke();
                    c.restore();
                }
                impactDust(pos, age, '#ffe0a0', still);
            }
            return { capture: !!giant.recruit, hit: !!giantHit };
        }
        function collision(time, still) {
            const frame = stage.bridge(time);
            const after = frame.bridgeHit ? Math.max(0, frame.time - frame.bridgeHit.born) : 0;
            const impact = easeOutQuint(after / 0.14) * (1 - easeOut(after / 0.58));
            const drive = still ? 1 : 1 + 0.13 * ease(time / BRIDGE_LENGTH) + 0.04 * impact;
            c.save();
            c.translate(480, 367);
            c.scale(drive, drive);
            c.translate(-480, -367);
            battlefield({ x: 1500, scale: 1.65, foot: 414, height: 1.13, depth: 0.47 });
            drawUnits(frame, 'bridge');
            projectiles(frame, 900);
            if (frame.bridgeHit) {
                const p = project(frame.bridgeHit.x, frame.bridgeHit.y);
                glow(p.x, p.y - p.z * 16, GOLD, 1 - easeOut(after / 0.61), easeOut(after / 0.6));
                impactDust(p, after, '#ffe0a0', still);
            }
            c.restore();
            return { hit: !!frame.bridgeHit };
        }
        function draw(shot, t, still) {
            c.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
            // Lens and blocking follow distinct acceleration curves rather than a constant zoom.
            c.save();
            if (!still && shot === 0) {
                const ramp = ease(t / 1.32);
                const push = 1 + 0.067 * ramp;
                c.translate(480 + 13 * ramp, 288);
                c.scale(push, push);
                c.translate(-480, -288);
            } else if (!still && (shot === 1 || shot === 3)) {
                const ramp = easeOut(t / 0.96);
                const push = 1 + 0.077 * ramp;
                c.translate(480 + (shot === 1 ? -13 : 14) * ramp, 300);
                c.scale(push, push);
                c.translate(-480, -300);
            }
            let beats = {};
            if (shot === 0) {
                battlefield({
                    x: 1500,
                    scale: 0.322,
                    foot: 281,
                    height: 0.328,
                    depth: 0,
                    bases: true,
                });
                drawUnits(stage.overview(t), 'bridge');
            } else if (shot === 1 || shot === 2)
                beats = summon(
                    1,
                    t + (shot === 2 ? (CUTS[2] - CUTS[1]) / 1000 : 0),
                    still,
                    shot === 2,
                );
            else if (shot === 3 || shot === 4)
                beats = summon(
                    0,
                    t + (shot === 4 ? (CUTS[4] - CUTS[3]) / 1000 : 0),
                    still,
                    shot === 4,
                );
            else if (shot === 5) beats = wizardCapture(t, still);
            else if (shot === 6) beats = giantCapture(t, still);
            else beats = collision(shot === 8 ? BRIDGE_LENGTH + t : t, still);
            c.restore();
            const grade = c.createLinearGradient(0, 0, 0, H);
            grade.addColorStop(0, '#15233448');
            grade.addColorStop(0.4, '#15233400');
            grade.addColorStop(0.7, '#15233400');
            grade.addColorStop(1, '#19263862');
            c.fillStyle = grade;
            c.fillRect(0, 0, W, H);
            return beats;
        }
        return draw;
    }

    function create(dialog, { prepareAssets, onClose }) {
        const canvas = dialog.querySelector('canvas');
        const logo = dialog.querySelector('.opening-lockup');
        const progress = dialog.querySelector('.opening-progress i');
        const cutLabel = dialog.querySelector('.opening-loading');
        const skip = dialog.querySelector('.opening-skip');
        const motion = matchMedia('(prefers-reduced-motion: reduce)');
        let paint = null;
        let raf = 0,
            run = null,
            serial = 0,
            seen = false;
        try {
            seen = localStorage.getItem(STORAGE) === '1';
        } catch {
            /* Storage is optional. */
        }
        function finish() {
            if (!run) return;
            const current = run;
            run = null;
            cancelAnimationFrame(raf);
            raf = 0;
            dialog.close();
            onClose(current.mode);
        }
        function clock(now) {
            if (!run) return;
            if (run.last !== null) run.ms += Math.min(85, now - run.last);
            run.last = now;
            const ms = Math.min(run.ms, END);
            if (ms >= END) {
                finish();
                return;
            }
            const shot = CUTS.findLastIndex((v) => ms >= v);
            const t = (ms - CUTS[shot]) / 1000;
            dialog.dataset.shot = String(shot + 1);
            logo.hidden = shot !== 8;
            if (shot === 8) {
                const slam = motion.matches ? 1 : easeOutQuint(t / 0.4);
                const settle = motion.matches ? 0 : Math.sin(t * 15) * Math.exp(-t * 7) * 0.09;
                logo.style.scale = String(0.84 + 0.16 * slam + settle);
            }
            progress.style.width = `${(ms / END) * 100}%`;
            const beats = paint(shot, t, motion.matches);
            dialog.dataset.beat = Object.keys(beats)
                .filter((key) => beats[key])
                .join(' ');
            const playEvent = (key, sound) => {
                if (!run.events.has(key)) {
                    run.events.add(key);
                    NumoriAudio.play(sound);
                }
            };
            if (!run.silent) {
                const beat = Math.floor(ms / 425);
                if (beat !== run.beat) {
                    run.beat = beat;
                    if (ms < CONTACT) NumoriAudio.openingDrum(beat % 4 === 0);
                }
                if (beats.spawn) playEvent(shot <= 2 ? 'redSpawn' : 'blueSpawn', 'spawn');
                if (shot === 5 && beats.capture) playEvent('wizardCapture', 'capture');
                if (shot === 5 && beats.cast) playEvent('wizardCast', 'tactic');
                if (shot === 5 && beats.hit) playEvent('wizardHit', 'hit');
                if (shot === 6 && beats.capture) playEvent('giantCapture', 'capture');
                if (shot === 6 && beats.hit) playEvent('giantHit', 'destroy');
                if (shot >= 7 && beats.hit) playEvent('bridgeHit', 'openingClash');
            }
            raf = requestAnimationFrame(clock);
        }
        async function play(mode) {
            if (run || !dialog.showModal) return false;
            const token = ++serial;
            run = {
                token,
                mode,
                ms: 0,
                last: null,
                beat: -1,
                events: new Set(),
                silent: motion.matches,
            };
            if (mode === 'modes') {
                seen = true;
                try {
                    localStorage.setItem(STORAGE, '1');
                } catch {
                    /* Still avoid repeating this session. */
                }
            }
            NumoriAudio.unlock();
            canvas.hidden = true;
            logo.hidden = true;
            cutLabel.hidden = false;
            progress.style.width = '0%';
            dialog.dataset.shot = '0';
            delete dialog.dataset.beat;
            dialog.showModal();
            skip.focus({ preventScroll: true });
            const watchdog = setTimeout(() => {
                if (run?.token === token) finish();
            }, 6500);
            try {
                await prepareAssets();
                if (run?.token !== token) return true;
                paint ??= paintFactory(canvas, globalThis.NumoriOpeningStage.create(BRIDGE_LENGTH));
                canvas.hidden = false;
                cutLabel.hidden = true;
                if (!document.hidden) raf = requestAnimationFrame(clock);
            } catch (error) {
                console.warn('넘모리 오프닝을 생략합니다.', error);
                if (run?.token === token) finish();
            } finally {
                clearTimeout(watchdog);
            }
            return true;
        }
        skip.addEventListener('click', finish);
        dialog.addEventListener('cancel', (event) => {
            event.preventDefault();
            finish();
        });
        document.addEventListener('visibilitychange', () => {
            if (!run || !paint || canvas.hidden) return;
            cancelAnimationFrame(raf);
            raf = 0;
            run.last = null;
            if (!document.hidden) raf = requestAnimationFrame(clock);
        });
        return {
            play,
            get seen() {
                return seen;
            },
            get active() {
                return !!run;
            },
        };
    }
    return Object.freeze({ create });
})();
