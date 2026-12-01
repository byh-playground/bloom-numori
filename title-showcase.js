/* The title attract scene uses the real Battle/Economy/World presentation stack.
 * It never enters a session, spends a player's resources or persists anything.
 * Only the four explanatory captions are UI-owned; units, spawning and combat
 * below are the same simulation and renderer used in a match. */
globalThis.NumoriTitleShowcase = (() => {
    'use strict';
    const chapters = Object.freeze([
        {
            title: '목표 숫자를 맞혀요',
            detail: '숫자·연산 버튼으로 목표값을 만드세요.',
            length: 3400,
            mode: 'formula',
        },
        {
            title: '정답이면 병력이 출격해요',
            detail: '출격을 누르면 병사가 나가요. 정답이면 3배!',
            length: 3200,
            mode: 'launch',
        },
        {
            title: '병사가 알아서 전진해요',
            detail: '병사는 스스로 전진하고 싸워요.',
            length: 3800,
            mode: 'battle',
        },
        {
            title: '상대 본진을 무너뜨리세요',
            detail: '적 본진을 먼저 파괴하면 승리!',
            length: 4000,
            mode: 'victory',
        },
    ]);
    const totalDuration = chapters.reduce((sum, chapter) => sum + chapter.length, 0);
    const formula = MathCore.op('add', MathCore.num('5'), MathCore.num('5'));
    const answer = MathCore.evaluate(formula);
    if (!answer.ok || answer.value !== 10)
        throw new Error('Title showcase sample equation is invalid.');

    function create(titleScreen, { prepareAssets } = {}) {
        const surface = titleScreen.querySelector('#titleShowcaseWorld');
        const card = titleScreen.querySelector('#titleShowcaseCard');
        const title = card.querySelector('.title-demo-title');
        const detail = card.querySelector('.title-demo-detail');
        const expression = card.querySelector('.title-demo-expression');
        const goal = card.querySelector('.title-demo-goal');
        const amount = card.querySelector('.title-demo-wave');
        const progress = card.querySelector('.title-demo-progress i');
        const counter = card.querySelector('.title-demo-counter');
        const toggle = card.querySelector('.title-demo-toggle');
        const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

        let active = false;
        let playing = !reduceMotion.matches;
        let world = null;
        let battle = null;
        let economy = null;
        let raf = 0;
        let pendingStart = 0;
        let elapsed = 0;
        let lastFrame = 0;
        let accumulator = 0;
        let chapterIndex = -1;
        let chapterElapsed = 0;
        let previewCount =
            Economy.config.baseBatch[Economy.classify(answer).unitType] *
            Economy.config.troopMultiplier;
        let failed = false;
        let preparing = false;

        function makeBattle(siege = false) {
            const sim = Battle.create(siege ? 833 : 749);
            const resources = new Economy({
                seed: siege ? 833 : 749,
                battle: sim,
                computerOpponent: false,
                config: { initial: { 5: 2, add: 1, '=': 3 } },
            });
            resources.sides[0].targets.summon = answer.value;
            if (siege) {
                // A late-game scene near the enemy HQ. Actual attacks determine its HP.
                sim.bases[1].hp = Math.min(360, sim.bases[1].maxHp);
                for (let i = 0; i < 54; i++) {
                    const type = ['spear', 'shield', 'archer', 'charger'][i % 4];
                    sim.deployUnit(
                        0,
                        type,
                        Battle.types[type],
                        2500 - Math.floor(i / 9) * 12,
                        900 + ((i % 9) - 4) * 14,
                        { route: 'bridge', waypoint: 1 },
                    );
                }
                for (let i = 0; i < 14; i++) {
                    const type = i % 2 ? 'shield' : 'archer';
                    sim.deployUnit(
                        1,
                        type,
                        Battle.types[type],
                        2580 + Math.floor(i / 7) * 12,
                        900 + ((i % 7) - 3) * 13,
                        { route: 'bridge', waypoint: 1 },
                    );
                }
            } else {
                // Two active fronts, seeded reproducibly. The 24-unit correct-answer
                // wave below is spawned through Economy.produce(), not painted by hand.
                for (let i = 0; i < 20; i++) {
                    const type = ['spear', 'shield', 'archer', 'charger', 'thrower'][i % 5];
                    const row = Math.floor(i / 5);
                    const across = ((i % 5) - 2) * 20;
                    sim.deployUnit(0, type, Battle.types[type], 1410 - row * 18, 900 + across, {
                        route: 'bridge',
                        waypoint: 1,
                    });
                    sim.deployUnit(1, type, Battle.types[type], 1530 + row * 18, 900 + across + 4, {
                        route: 'bridge',
                        waypoint: 1,
                    });
                }
            }
            return { battle: sim, economy: resources };
        }

        function resetScene(siege, now) {
            ({ battle, economy } = makeBattle(siege));
            world.resetPresentation({ battle, economy }, now);
            world.battle();
            // A fixed, wider view is easier to read at phone size than the
            // match's close-up combat camera tracking each engagement.
            world.zoom(0.72);
            accumulator = 0;
        }

        function setChapter(index, now) {
            if (index === chapterIndex) return;
            if (index === 0) resetScene(false, now);
            if (index === 1) {
                const outcome = economy.produce(0, 'summon', formula, {}, 'bridge');
                if (!outcome.ok || !outcome.matched)
                    throw new Error(
                        'Title showcase failed to produce the sample wave: ' + outcome.reason,
                    );
                previewCount = outcome.actual;
            }
            if (index === 3) resetScene(true, now);
            chapterIndex = index;
            card.dataset.chapter = chapters[index].mode;
            title.textContent = chapters[index].title;
            detail.textContent = chapters[index].detail;
            goal.textContent = '목표 ' + answer.value;
            amount.textContent = index >= 1 && index < 3 ? previewCount + '명 출격' : '';
            counter.textContent = index + 1 + ' / ' + chapters.length;
        }

        function updateCaption() {
            if (chapterIndex < 0) return;
            if (chapterIndex === 0) {
                expression.textContent =
                    chapterElapsed < 750
                        ? '5'
                        : chapterElapsed < 1550
                          ? '5 +'
                          : chapterElapsed < 2350
                            ? MathCore.format(formula)
                            : MathCore.format(formula) + ' = ' + answer.value;
            } else if (chapterIndex === 1) {
                expression.textContent = MathCore.format(formula) + ' = ' + answer.value;
            } else if (chapterIndex === 2) {
                expression.textContent = '자동 이동 · 자동 전투';
            } else {
                const hp = battle?.bases[1];
                expression.textContent = hp?.hp <= 0 ? '적 본진 파괴 · 승리!' : '적 본진을 공격!';
            }
            progress.style.transform =
                'scaleX(' +
                Math.min(1, Math.max(0, chapterElapsed / chapters[chapterIndex].length)) +
                ')';
        }

        function animate(now) {
            raf = 0;
            if (!active || !world || !playing || document.hidden) return;
            // An attract loop does not need the full 60 FPS of active play.
            // Keep the simulation at 10 TPS and cap title drawing to ~30 FPS.
            if (lastFrame && now - lastFrame < 32) {
                raf = requestAnimationFrame(animate);
                return;
            }
            if (!lastFrame) lastFrame = now;
            const delta = Math.min(50, Math.max(0, now - lastFrame));
            lastFrame = now;
            elapsed = (elapsed + delta) % totalDuration;
            let position = elapsed;
            let nextIndex = 0;
            for (; nextIndex < chapters.length - 1; nextIndex++) {
                if (position < chapters[nextIndex].length) break;
                position -= chapters[nextIndex].length;
            }
            setChapter(nextIndex, now);
            chapterElapsed = position;
            accumulator += delta;
            while (accumulator >= 100 && battle.winner === -1) {
                battle.step(0.1);
                economy.tick(0.1);
                world.capture({ battle, economy }, now);
                accumulator -= 100;
            }
            if (battle.winner !== -1) accumulator = 0;
            updateCaption();
            world.render({ battle, economy }, delta / 1000, now);
            titleScreen.classList.add('has-live-showcase');
            raf = requestAnimationFrame(animate);
        }

        function renderFirstFrame() {
            const now = performance.now();
            setChapter(0, now);
            chapterElapsed = 0;
            updateCaption();
            world.render({ battle, economy }, 0, now);
            titleScreen.classList.add('has-live-showcase');
        }

        async function build() {
            pendingStart = 0;
            if (!active || world || failed || preparing) return;
            preparing = true;
            try {
                // Game screens already use this same decoded atlas and rig.
                // The title must wait for them too, without altering a match.
                await prepareAssets?.();
                if (!active || world || failed) return;
                world = NumoriWorld.mount(surface, { localSide: 0, role: 'solo' });
                renderFirstFrame();
                lastFrame = 0;
                if (playing && !document.hidden) raf = requestAnimationFrame(animate);
            } catch (error) {
                failed = true;
                console.error('Title showcase:', error);
                world?.destroy();
                world = null;
                titleScreen.classList.remove('has-live-showcase');
                // The original artwork and plain-language goal remain available.
            } finally {
                preparing = false;
            }
        }

        function start() {
            active = true;
            if (failed || document.hidden) return;
            if (world) {
                lastFrame = 0;
                if (playing && !raf) raf = requestAnimationFrame(animate);
            } else if (!pendingStart && !preparing) {
                // The menu must become responsive before the independent preview
                // allocates its graphics resources.
                pendingStart = window.setTimeout(build, 250);
            }
        }

        function stop() {
            active = false;
            if (pendingStart) window.clearTimeout(pendingStart);
            if (raf) cancelAnimationFrame(raf);
            pendingStart = raf = 0;
            world?.destroy();
            world = null;
            battle = economy = null;
            elapsed = lastFrame = accumulator = 0;
            chapterIndex = -1;
            titleScreen.classList.remove('has-live-showcase');
        }

        function setPlaying(next) {
            playing = next;
            toggle.textContent = playing ? '일시정지' : '재생';
            toggle.setAttribute('aria-pressed', String(!playing));
            if (!playing && raf) {
                cancelAnimationFrame(raf);
                raf = 0;
            }
            if (playing && active && !document.hidden) start();
        }

        toggle.addEventListener('click', () => setPlaying(!playing));
        document.addEventListener('visibilitychange', () => {
            if (document.hidden && raf) {
                cancelAnimationFrame(raf);
                raf = 0;
            } else if (!document.hidden && active) start();
        });
        toggle.textContent = playing ? '일시정지' : '재생';
        toggle.setAttribute('aria-pressed', String(!playing));
        return {
            start,
            stop,
            get diagnostics() {
                return {
                    active,
                    playing,
                    chapter: chapterIndex,
                    units: battle?.units.length ?? 0,
                    wave: previewCount,
                    produced: economy?.sides[0].stats.produced ?? 0,
                    backend: world?.renderStats.backend ?? null,
                    drawCalls: world?.renderStats.drawCalls ?? 0,
                };
            },
        };
    }

    return Object.freeze({ create });
})();
