globalThis.NumoriOpening = (() => {
    const W = 960;
    const H = 540;
    const END = 15200;
    const CUTS = [0, 2000, 4000, 6100, 8300, 10600, 12100, 13600, END];
    const CONTACT = CUTS[7];
    const BLUE = '#45c8eb';
    const RED = '#fc8c78';
    const GOLD = '#ffd569';
    const STORAGE = 'numori-pvp-opening-seen';
    const FOOT = NumoriRigData.foot;
    const SYMBOLS = [
        { left: 3, op: 'add', right: 4, theme: RED },
        { left: 2, op: 'mul', right: 5, theme: BLUE },
        { left: 9, op: 'add', right: 1, theme: RED },
    ].map(({ left, op, right, theme }) => {
        const ast = MathCore.op(op, MathCore.num(String(left)), MathCore.num(String(right)));
        const { value } = MathCore.evaluate(ast);
        return { left, op: MathCore.ops[op].symbol, right, value, theme, exact: value === 10 };
    });
    const limits = (p) => Math.max(0, Math.min(1, p));
    const ease = (p) => {
        const t = limits(p);
        return t * t * (3 - 2 * t);
    };
    // Short one-shot sounds use the same bus, settings and unlock as the game.
    const cues = [
        [2140, 'pick'],
        [2550, 'pick'],
        [2910, 'pick'],
        [3190, 'openingMiss'],
        [4440, 'openingPop'],
        [6450, 'pick'],
        [6880, 'pick'],
        [7290, 'pick'],
        [7620, 'bonus'],
        [8520, 'spawn'],
        [9780, 'ready'],
        [10700, 'pick'],
        [10950, 'pick'],
        [11180, 'pick'],
        [11380, 'bonus'],
        [CONTACT, 'openingClash'],
    ];
    function paintFactory(canvas) {
        const c = canvas.getContext('2d', { alpha: false });
        if (!c) throw new Error('오프닝 화면을 그릴 수 없습니다.');
        const rig = NumoriActorRig.create(NumoriRigData, globalThis.NumoriRigImage);
        // Reposition only the opening's mini spear actor's off-hand. The match rig stays untouched.
        const scratchOffset = [8, -69];
        const moved = ([x, y]) => [x + scratchOffset[0], y + scratchOffset[1]];
        const scratchRig = NumoriActorRig.create(
            {
                ...NumoriRigData,
                roles: {
                    ...NumoriRigData.roles,
                    spear: NumoriRigData.roles.spear.map((part) =>
                        part.id === 'armL'
                            ? { ...part, at: moved(part.at), pivot: moved(part.pivot) }
                            : part,
                    ),
                },
            },
            globalThis.NumoriRigImage,
        );
        const specialMotion = globalThis.NumoriSpecialMotion;
        const people = {
            shield: { base: true },
            spear: { base: true },
            archer: { base: true },
            charger: { base: true },
            blast: {
                parts: globalThis.NumoriSpecialRigData.roles.blast,
                image: globalThis.NumoriSpecialRigImage,
            },
            wizard: {
                parts: globalThis.NumoriWizardRigData.roles.wizard,
                image: globalThis.NumoriWizardRigImage,
            },
        };
        function box(fill, x, y, w, h, radius = 0, outline = null, width = 3) {
            c.beginPath();
            c.roundRect(x, y, w, h, radius);
            c.fillStyle = fill;
            c.fill();
            if (outline) {
                c.lineWidth = width;
                c.strokeStyle = outline;
                c.stroke();
            }
        }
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
        function art(id, x, y, size) {
            c.drawImage(
                globalThis.NumoriEnvironmentImage,
                (id % 4) * 256,
                (id >> 2) * 256,
                256,
                256,
                x - size / 2,
                y - size,
                size,
                size,
            );
        }
        function actor(id, x, y, scale, facing, team, clip = 'idle', p = 0) {
            c.save();
            oval('#14271a53', x, y + 5, 38 * scale, 10 * scale);
            oval(team, x, y + 1, 30 * scale, 3.8 * scale);
            c.translate(x, y);
            c.scale(facing * scale, scale);
            c.translate(-FOOT[0], -FOOT[1]);
            const data = people[id];
            if (clip === 'scratch') scratchRig.draw(c, id, 'idle', limits(p));
            else if (data.base) rig.draw(c, id, clip, limits(p));
            else {
                const pose = specialMotion.sample(
                    id,
                    data.parts,
                    clip === 'walk' ? 'walk' : 'idle',
                    p * 850,
                );
                for (const key of pose.order) {
                    if (pose.hidden.has(key)) continue;
                    const part = data.parts.find((item) => item.id === key);
                    if (!part) continue;
                    const r = part.variants?.[pose.expression] ?? part.rect;
                    c.save();
                    c.transform(...specialMotion.multiply(pose.root, pose.maps[key]));
                    c.drawImage(data.image, ...r, ...part.at, r[2], r[3]);
                    c.restore();
                }
            }
            c.restore();
        }
        function arena(ground, diagonal = 0) {
            const sky = c.createLinearGradient(0, 0, 0, H);
            sky.addColorStop(0, '#8ebfc8');
            sky.addColorStop(0.52, '#e9e5ae');
            sky.addColorStop(1, '#7a9257');
            c.fillStyle = sky;
            c.fillRect(0, 0, W, H);
            oval('#fff2ba', 775, 99, 43, 43);
            path('#9fb891', [
                [0, ground + 30],
                [0, ground - 137],
                [120, ground - 90],
                [270, ground - 163],
                [443, ground - 70],
                [651, ground - 151],
                [813, ground - 79],
                [W, ground - 142],
                [W, ground + 30],
            ]);
            path('#71986d', [
                [0, ground - 5],
                [167, ground - 58],
                [352, ground - 26],
                [594, ground - 56],
                [768, ground - 30],
                [W, ground - 61],
                [W, H],
                [0, H],
            ]);
            path('#6eaebe', [
                [0, ground + 65],
                [W, ground + 33],
                [W, H],
                [0, H],
            ]);
            path('#896f4a', [
                [0, ground + 26],
                [W, ground + 26 + diagonal],
                [W, ground + 104 + diagonal],
                [0, ground + 141],
            ]);
            path('#e5cf99', [
                [0, ground + 11],
                [W, ground + 11 + diagonal],
                [W, ground + 85 + diagonal],
                [0, ground + 119],
            ]);
            path(
                null,
                [
                    [0, ground + 112],
                    [W, ground + 79 + diagonal],
                ],
                '#af8e5c',
                5,
            );
            for (const [id, x, y, s] of [
                [5, 51, ground + 14, 142],
                [4, 181, ground - 13, 85],
                [4, 897, ground + 8, 145],
                [6, 941, ground + 119, 120],
            ])
                art(id, x, y, s);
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
        function chief(x, y, side, theme, time, nervous = false) {
            c.save();
            c.translate(x, y);
            c.scale(side, 1);
            const twitch = nervous ? Math.sin(time * 18) * 4 : 0;
            path('#16243a', [
                [-98, 193],
                [-78, 65],
                [-42, 43],
                [38, 42],
                [85, 68],
                [108, 193],
            ]);
            path(theme, [
                [-83, 74],
                [-40, 41],
                [-14, 57],
                [-61, 105],
            ]);
            path(theme, [
                [41, 44],
                [80, 69],
                [59, 90],
                [22, 58],
            ]);
            oval('#161f33', 0, twitch, 46, 55);
            path('#18223b', [
                [-45, -16],
                [-45, -73],
                [-19, -49],
                [0, -79],
                [22, -50],
                [46, -75],
                [45, -12],
            ]);
            path(theme, [
                [-36, -29],
                [-18, -15],
                [19, -15],
                [35, -29],
                [35, -16],
                [20, -5],
                [-20, -5],
                [-36, -17],
            ]);
            oval('#fff2bf', -11, -4 + twitch, 5, 5);
            oval('#fff2bf', 17, -5 + twitch, 5, 5);
            path(
                null,
                [
                    [34, 82],
                    [70, 55 + twitch],
                    [103, 38 + twitch],
                ],
                '#172741',
                17,
            );
            oval(theme, 106, 35 + twitch, 13, 10);
            c.restore();
        }
        function formula(index, t) {
            const { theme, exact, left, op, right, value } = SYMBOLS[index];
            const rapid = index === 2;
            const reveal = rapid ? [0, 0.16, 0.36, 0.66] : [0, 0.42, 0.81, 1.12];
            const settled = t >= reveal[3];
            const rightTeam = index !== 1;
            arena(343, rightTeam ? -45 : 24);
            art(rightTeam ? 1 : 0, rightTeam ? 807 : 214, 404, 245);
            chief(rightTeam ? 146 : 828, 387, rightTeam ? 1 : -1, theme, t, rightTeam && !settled);
            c.save();
            if (!rightTeam) c.translate(-258, 0);
            box('#142b38', 346, 96, 548, 304, 22, theme, 4);
            box('#283c4c', 667, 116, 199, 66, 12, '#f9e7a593', 2);
            text('목표', 711, 149, 21, '#f5dfad');
            text(10, 807, 149, 43, settled && exact ? GOLD : '#fff5ce');
            const items = [left, op, right, '=', settled ? value : '?'];
            for (let i = 0; i < items.length; i++) {
                const x = 384 + i * 100;
                box(
                    i === 4 ? '#293c48' : '#203747',
                    x,
                    211,
                    90,
                    95,
                    11,
                    i === 4 && settled ? (exact ? GOLD : RED) : '#b2cccd6e',
                    i === 4 ? 3 : 1,
                );
                text(
                    i < 3 && t < reveal[i] ? '·' : items[i],
                    x + 45,
                    259,
                    i === 1 ? 44 : 50,
                    i === 4 && settled ? (exact ? GOLD : RED) : '#fff7d6',
                );
            }
            if (settled) {
                const result = exact ? '10 = 10' : '7 ≠ 10';
                text(result, 621, 351, 40, exact ? GOLD : RED);
                glow(839, 263, exact ? GOLD : RED, 1 - limits((t - reveal[3]) * 3), 0.7);
            }
            c.restore();
        }
        function establishing(t, still) {
            // The establishing shot looks down on the map, unlike the eye-level reverses that follow.
            box('#aac583', 0, 0, W, H);
            path('#8db27c', [
                [0, 0],
                [209, 0],
                [384, 134],
                [366, 224],
                [0, 180],
            ]);
            path('#8db27c', [
                [762, 304],
                [960, 297],
                [960, 540],
                [601, 540],
                [581, 470],
            ]);
            path('#83aba0', [
                [469, 0],
                [619, 0],
                [544, 126],
                [554, 271],
                [501, 414],
                [555, 540],
                [397, 540],
                [358, 424],
                [425, 270],
                [401, 125],
            ]);
            path('#73aec2', [
                [479, 0],
                [605, 0],
                [535, 124],
                [542, 270],
                [491, 416],
                [538, 540],
                [407, 540],
                [370, 424],
                [435, 267],
                [414, 125],
            ]);
            for (const [x, y] of [
                [487, 72],
                [506, 101],
                [483, 152],
                [507, 354],
                [406, 410],
                [430, 492],
            ]) {
                path(
                    null,
                    [
                        [x - 14, y],
                        [x, y - 3],
                        [x + 13, y],
                    ],
                    '#b0e1d9',
                    3,
                );
            }
            path('#d7be88', [
                [0, 214],
                [960, 214],
                [960, 309],
                [0, 309],
            ]);
            box('#a58c5c', 402, 214, 162, 99, 5, '#665947', 4);
            box('#ead4a0', 408, 219, 150, 85, 3, '#cbaf75', 3);
            for (let i = 0; i < 6; i++)
                path(
                    null,
                    [
                        [413 + i * 26, 224],
                        [413 + i * 26, 300],
                    ],
                    '#aa8c59',
                    2,
                );
            box('#8f754d', 398, 210, 170, 8, 4);
            box('#8f754d', 398, 306, 170, 8, 4);
            for (const [id, x, y, size] of [
                [4, 76, 156, 116],
                [5, 277, 143, 105],
                [5, 680, 179, 126],
                [6, 890, 133, 92],
                [5, 145, 494, 128],
                [7, 322, 451, 79],
                [5, 701, 485, 125],
                [4, 870, 464, 146],
            ])
                art(id, x, y, size);
            art(0, 153, 315, 219);
            art(1, 807, 315, 219);
            for (let i = 0; i < 3; i++) {
                actor(
                    i === 1 ? 'shield' : 'spear',
                    293 + i * 36,
                    282 - i * 15,
                    0.59,
                    1,
                    BLUE,
                    'brace',
                    still ? 0 : t % 1,
                );
                actor(
                    i === 1 ? 'shield' : 'charger',
                    674 - i * 36,
                    271 + i * 15,
                    0.59,
                    -1,
                    RED,
                    'brace',
                    still ? 0 : t % 1,
                );
            }
        }
        function gag(t, still) {
            arena(333, -38);
            art(1, 209, 373, 258);
            const p = ease((t - 0.12) / 0.56);
            const hop = still ? 0 : Math.sin(p * Math.PI) * 75;
            chief(224, 390, -1, RED, t, t > 0.87);
            oval('#f9ce8f28', 690, 417, 143, 33, RED);
            oval('#f9ce8f20', 690, 417, 105, 22, '#ffb37d');
            glow(690, 411, RED, 1 - limits((t - 0.23) * 2), p);
            if (t > 0.21) {
                const scratch = t > 0.95;
                actor('spear', 697, 415 - hop, 0.6, 1, RED, scratch ? 'scratch' : 'idle', t % 1);
                if (scratch) {
                    const blink = still ? 0 : Math.sin(t * 14) * 5;
                    path(
                        null,
                        [
                            [681, 339],
                            [675, 330 + blink],
                            [670, 336],
                        ],
                        '#fff1aa',
                        3,
                    );
                }
            }
            if (t > 1.1) text('?', 743, 316, 43, '#fff4b3');
        }
        function march(t, still) {
            arena(319, -46);
            oval('#fce39938', 121, 392, 110, 22, GOLD);
            glow(123, 388, GOLD, 1 - limits(t * 0.9), limits(t));
            // These two stage actors are already on the field before the regular wave reaches them.
            actor(
                'blast',
                646 + ease(t / 2.3) * 75,
                370,
                0.82,
                1,
                BLUE,
                'walk',
                still ? 0 : (t % 0.73) / 0.73,
            );
            actor('wizard', 797 + ease(t / 2.3) * 30, 349, 0.7, 1, BLUE, 'idle', t % 1);
            for (let i = 7; i >= 0; i--) {
                const x = -104 + i * 38 + ease(t / 2.15) * 515;
                const y = 438 - i * 7;
                actor(
                    ['spear', 'shield', 'archer'][i % 3],
                    x,
                    y,
                    1.24 - i * 0.042,
                    1,
                    BLUE,
                    'walk',
                    still ? 0 : (t * 1.6 + i * 0.22) % 1,
                );
            }
        }
        function collision(progress, time, still) {
            arena(304, 0);
            const p = ease(progress);
            for (let i = 6; i >= 0; i--) {
                const d = 77 + i * 45 + (1 - p) * 109;
                const y = 457 - i * 15;
                const id = ['shield', 'spear', 'archer', 'blast', 'wizard', 'spear', 'archer'][i];
                const clip = p > 0.86 ? 'attack' : 'walk';
                const phase = p > 0.86 ? 0.48 : still ? 0 : (time * 2 + i * 0.15) % 1;
                actor(id, 480 - d, y, 1.33 - i * 0.106, 1, BLUE, clip, phase);
                actor(id, 480 + d, y, 1.33 - i * 0.106, -1, RED, clip, phase);
            }
            if (p > 0.45) {
                path(
                    null,
                    [
                        [312, 258],
                        [376, 282],
                        [451, 358],
                    ],
                    BLUE,
                    4,
                );
                path(
                    null,
                    [
                        [653, 258],
                        [590, 284],
                        [511, 357],
                    ],
                    RED,
                    4,
                );
            }
            glow(480, 365, GOLD, limits((p - 0.75) * 4), p);
        }
        function draw(shot, t, still) {
            c.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
            if (shot === 0) establishing(t, still);
            else if (shot === 1) formula(0, t);
            else if (shot === 2) gag(t, still);
            else if (shot === 3) formula(1, t);
            else if (shot === 4) march(t, still);
            else if (shot === 5) formula(2, t);
            else collision(shot === 7 ? 1 : limits(t / 1.5), shot === 7 ? 1.5 : t, still);
            const grade = c.createLinearGradient(0, 0, 0, H);
            grade.addColorStop(0, '#15233448');
            grade.addColorStop(0.4, '#15233400');
            grade.addColorStop(0.7, '#15233400');
            grade.addColorStop(1, '#19263862');
            c.fillStyle = grade;
            c.fillRect(0, 0, W, H);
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
            logo.hidden = shot !== 7;
            progress.style.width = `${(ms / END) * 100}%`;
            paint(shot, t, motion.matches);
            if (!run.silent) {
                const beat = Math.floor(ms / 425);
                if (beat !== run.beat) {
                    run.beat = beat;
                    if (ms < CONTACT && (ms < 3950 || ms >= 6020))
                        NumoriAudio.openingDrum(beat % 4 === 0);
                }
                while (run.cue < cues.length && cues[run.cue][0] <= ms) {
                    NumoriAudio.play(cues[run.cue++][1]);
                }
            }
            raf = requestAnimationFrame(clock);
        }
        async function play(mode) {
            if (run || !dialog.showModal) return false;
            const token = ++serial;
            run = { token, mode, ms: 0, last: null, beat: -1, cue: 0, silent: motion.matches };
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
            dialog.showModal();
            skip.focus({ preventScroll: true });
            const watchdog = setTimeout(() => {
                if (run?.token === token) finish();
            }, 6500);
            try {
                await prepareAssets();
                if (run?.token !== token) return true;
                paint ??= paintFactory(canvas);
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
