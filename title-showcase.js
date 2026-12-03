/* The title attract scene uses the real Battle/Economy/World presentation stack.
 * It never enters a session, spends a player's resources or persists anything.
 * Only explanatory captions are UI-owned; units, spawning, research and combat
 * below are the same simulation and renderer used in a match. */
globalThis.NumoriTitleShowcase = (() => {
    'use strict';
    const chapters = Object.freeze([
        {
            title: '병종을 먼저 골라요',
            detail: '수식 입력 전 병종 선택 · 누르고 밀어 놓기',
            length: 4900,
            mode: 'formula',
        },
        {
            title: '식 완성! 전선만 고르면 돼요',
            detail: '탭은 중앙 · 좌우로 밀면 상단/하단 출격',
            length: 3600,
            mode: 'launch',
        },
        {
            title: '병사가 알아서 전진해요',
            detail: '병사는 스스로 전진하고 싸워요.',
            length: 3800,
            mode: 'battle',
        },
        {
            title: '병력을 준비하고 조합해요',
            detail: '첫 식은 병력 준비 · 새 식은 조합 출격',
            length: 6500,
            mode: 'combination',
        },
        {
            title: '병종을 골라 연구해요',
            detail: '연구를 누르고 병종에서 놓아요. 수식 3연속 정답!',
            length: 5300,
            mode: 'research',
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
    const combinationFormula = MathCore.op('mul', MathCore.num('8'), MathCore.num('4'));
    const combinationAnswer = MathCore.evaluate(combinationFormula).value;
    if (!answer.ok || answer.value !== 10)
        throw new Error('Title showcase sample equation is invalid.');

    function create(titleScreen, { prepareAssets } = {}) {
        const surface = titleScreen.querySelector('#titleShowcaseWorld');
        const card = titleScreen.querySelector('#titleShowcaseCard');
        const title = card.querySelector('.title-demo-title');
        const detail = card.querySelector('.title-demo-detail');
        const expression = card.querySelector('.title-demo-expression');
        const goal = card.querySelector('.title-demo-goal');
        const picker = globalThis.NumoriUnitPicker.mini(card.querySelector('.title-demo-math'));
        const lanes = document.createElement('div');
        lanes.className = 'title-demo-lanes';
        lanes.hidden = true;
        lanes.innerHTML =
            '<span>← 상단</span><span class="selected">중앙</span><span>하단 →</span>';
        card.querySelector('.title-demo-math').append(lanes);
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
        const demoType = 'archer';
        let previewCount = Economy.config.baseBatch[demoType] * Economy.config.troopMultiplier;
        let demoLaunched = false;
        let demoHeld = false;
        let demoCombination = null;
        let demoResearchStep = -1;
        let demoResearchFormula = '';
        let failed = false;
        let preparing = false;

        function makeBattle(siege = false, combination = false) {
            const sim = Battle.create(siege ? 833 : 749);
            const resources = new Economy({
                seed: siege ? 833 : 749,
                battle: sim,
                computerOpponent: false,
                config: {
                    initial: combination
                        ? { 5: 2, add: 1, 8: 1, 4: 1, mul: 1, '=': 3 }
                        : { 5: 2, add: 1, '=': 3 },
                },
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

        function resetScene(siege, now, combination = false) {
            ({ battle, economy } = makeBattle(siege, combination));
            world.resetPresentation({ battle, economy }, now);
            world.battle();
            // A fixed, wider view is easier to read at phone size than the
            // match's close-up combat camera tracking each engagement.
            world.zoom(0.72);
            accumulator = 0;
        }

        function setChapter(index, now) {
            if (index === chapterIndex) return;
            if (index === 0) {
                resetScene(false, now);
                demoLaunched = false;
                demoHeld = false;
                demoCombination = null;
                demoResearchStep = -1;
                demoResearchFormula = '';
            }
            if (index === 3) resetScene(false, now, true);
            if (index === 4) {
                resetScene(false, now);
                // Showcase-only stock; never reads or modifies a player's match.
                const stock = economy.sides[0].inventory;
                for (const key of [...MathCore.numbers, ...Object.keys(MathCore.ops)])
                    stock[key] = 30;
            }
            if (index === 5) resetScene(true, now);
            picker.hide();
            lanes.hidden = true;
            expression.hidden = goal.hidden = amount.hidden = false;
            chapterIndex = index;
            card.dataset.chapter = chapters[index].mode;
            title.textContent = chapters[index].title;
            detail.textContent = chapters[index].detail;
            goal.textContent = '목표 ' + answer.value;
            amount.textContent = index === 2 ? previewCount + '명 출격' : '';
            counter.textContent = index + 1 + ' / ' + chapters.length;
        }

        function updateCaption() {
            if (chapterIndex < 0) return;
            if (chapterIndex === 0) {
                if (chapterElapsed < 1500) {
                    expression.hidden = goal.hidden = amount.hidden = true;
                    picker.show(chapterElapsed >= 700 ? demoType : null, 'select');
                } else {
                    picker.hide();
                    expression.hidden = goal.hidden = amount.hidden = false;
                    title.textContent = '목표 숫자를 맞혀요';
                    detail.textContent = '선택 병종: 궁병 · 정답을 만들면 출격 가능';
                    const solveMs = chapterElapsed - 1500;
                    expression.textContent =
                        solveMs < 750
                            ? '5'
                            : solveMs < 1550
                              ? '5 +'
                              : solveMs < 2350
                                ? MathCore.format(formula)
                                : MathCore.format(formula) + ' = ' + answer.value;
                }
            } else if (chapterIndex === 1) {
                if (chapterElapsed < 1800) {
                    expression.hidden = goal.hidden = amount.hidden = true;
                    lanes.hidden = false;
                } else {
                    if (!demoLaunched) {
                        const outcome = economy.produce(
                            0,
                            'summon',
                            formula,
                            {},
                            'bridge',
                            demoType,
                        );
                        if (!outcome.ok || !outcome.matched)
                            throw new Error('Title sample failed: ' + outcome.reason);
                        previewCount = outcome.actual;
                        demoLaunched = true;
                    }
                    lanes.hidden = true;
                    expression.hidden = goal.hidden = amount.hidden = false;
                    expression.textContent = MathCore.format(formula) + ' = ' + answer.value;
                    amount.textContent = previewCount + '명 출격';
                    detail.textContent = '중앙 전선 · 궁병 24마리 출격 (정답 3배)';
                }
            } else if (chapterIndex === 2) {
                expression.textContent = '자동 이동 · 자동 전투';
            } else if (chapterIndex === 3) {
                const s = economy.sides[0];
                if (chapterElapsed >= 1100 && !demoHeld) {
                    const held = economy.hold(0, 'summon', formula, {}, 'shield');
                    if (!held.ok) throw new Error('Title preparation failed: ' + held.reason);
                    demoHeld = true;
                    // Two reproducible example goals in this isolated demonstration.
                    s.targets.summon = combinationAnswer;
                }
                if (chapterElapsed >= 3400 && !demoCombination) {
                    const outcome = economy.produce(
                        0,
                        'summon',
                        combinationFormula,
                        {},
                        'bridge',
                        demoType,
                    );
                    if (!outcome.ok || !outcome.combination)
                        throw new Error('Title combination failed: ' + outcome.reason);
                    demoCombination = outcome;
                    world.followDeployment(outcome.route, outcome.unitType);
                }
                if (demoCombination) {
                    const deployed = s.stats.byType[demoCombination.unitType] > 0;
                    goal.textContent = '= 1개';
                    expression.textContent = deployed
                        ? Battle.specialTypes[demoCombination.unitType].name
                        : '방패병 + 궁병';
                    amount.textContent = deployed ? demoCombination.actual + '명' : '조합 중';
                    title.textContent = deployed ? '특수 병력 출격!' : '두 병력을 조합해요';
                    detail.textContent = deployed
                        ? '두 재료를 소비 · 특수 병력만 출격'
                        : '조합 출격할 때 등호 1개 사용';
                } else if (demoHeld) {
                    goal.textContent = '준비 완료';
                    expression.textContent =
                        chapterElapsed < 2000
                            ? '방패병 대기'
                            : MathCore.format(combinationFormula) + ' = ' + combinationAnswer;
                    amount.textContent = '궁병';
                    title.textContent = '새 식으로 조합 출격';
                    detail.textContent = '대기 병력과 새 병력이 합쳐져요.';
                } else {
                    goal.textContent = '목표 ' + answer.value;
                    expression.textContent = MathCore.format(formula) + ' = ' + answer.value;
                    amount.textContent = '준비';
                    title.textContent = '출격 대신 병력 준비';
                    detail.textContent = '방패병 준비 · 등호는 쓰지 않아요.';
                }
            } else if (chapterIndex === 4) {
                if (chapterElapsed < 1500) {
                    expression.hidden = goal.hidden = amount.hidden = true;
                    picker.show(chapterElapsed >= 700 ? demoType : null, 'research');
                } else {
                    picker.hide();
                    expression.hidden = goal.hidden = amount.hidden = false;
                    if (demoResearchStep < 0) {
                        const outcome = economy.startResearch(0, demoType);
                        demoResearchStep = outcome.ok ? 0 : 4;
                    }
                    const r = economy.sides[0].research;
                    if (r && chapterElapsed >= 2100 + demoResearchStep * 850) {
                        demoResearchFormula =
                            MathCore.format(r.question.witness) + ' = ' + r.question.target;
                        economy.submitResearch(0, r.attempt, r.correct, r.question.witness);
                        demoResearchStep++;
                    }
                    goal.textContent = '연구';
                    expression.textContent =
                        demoResearchFormula || '목표 ' + (r?.question.target ?? '—');
                    amount.textContent =
                        demoResearchStep <= 3 ? demoResearchStep + '/3' : '준비 중';
                    if (economy.sides[0].researchResult?.success) {
                        expression.textContent = '궁병 Lv.1';
                        amount.textContent = '완료 ✓';
                        detail.textContent = '사거리 ×1.5 · 기존과 새 궁병 모두 강화';
                    }
                }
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
                economy.tick(0.1);
                battle.step(0.1);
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
            picker.hide();
            lanes.hidden = true;
            expression.hidden = goal.hidden = amount.hidden = false;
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
                    researchLevel: battle?.researchLevels[0][demoType] ?? 0,
                    held: economy?.sides[0].held.length ?? 0,
                    equalsSpent: economy?.sides[0].stats.spent['='] ?? 0,
                    combinationType: demoCombination?.unitType ?? null,
                    combinationDeployed:
                        (demoCombination &&
                            economy?.sides[0].stats.byType[demoCombination.unitType]) ||
                        0,
                    produced: economy?.sides[0].stats.produced ?? 0,
                    backend: world?.renderStats.backend ?? null,
                    drawCalls: world?.renderStats.drawCalls ?? 0,
                };
            },
        };
    }

    return Object.freeze({ create });
})();
