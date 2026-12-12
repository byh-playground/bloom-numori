/* The title attract scene uses the real Battle/Economy/World presentation stack.
 * It never enters a session, spends a player's resources or persists anything.
 * Only explanatory captions are UI-owned; units, spawning, research and combat
 * below are the same simulation and renderer used in a match. */
globalThis.NumoriTitleShowcase = (() => {
    'use strict';
    const chapters = Object.freeze([
        {
            title: '병종을 먼저 골라요',
            detail: '병종 선택을 누른 채 위아래로 밀고 놓아요.',
            length: 4900,
            mode: 'formula',
        },
        {
            title: '전선을 골라 출격해요',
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
            title: '조합 준비하고 출격해요',
            detail: '위로 밀어 조합 준비 · 새 식으로 조합 출격',
            length: 9100,
            mode: 'combination',
        },
        {
            title: '대기 병력만 보내려면',
            detail: '준비된 병력 슬롯을 누르면 단독 출격',
            length: 3900,
            mode: 'solo-release',
        },
        {
            title: '병종을 골라 연구해요',
            detail: '연구를 누른 채 위아래로 골라요. 3연속 정답!',
            length: 6500,
            mode: 'research',
        },
        {
            title: '적 본진을 무너뜨려요',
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

    // The title shows a non-interactive excerpt of the current workbench.
    // Faces and snap states are shared with NumoriEditor; it does not mount
    // another input controller or dispatch synthetic gameplay events.
    function createWorkbench(host) {
        const view = NumoriEditor.view;
        const M = MathCore;
        const expression = host.querySelector('.title-demo-expression');
        const goal = host.querySelector('.title-demo-goal');
        const amount = host.querySelector('.title-demo-wave');
        const score = document.createElement('div');
        score.className = 'title-demo-score';
        const equation = document.createElement('div');
        equation.className = 'title-demo-equation';
        const equals = document.createElement('span');
        equals.className = 'title-demo-equals';
        equals.textContent = '=';
        equation.append(expression, equals, goal);
        const info = document.createElement('div');
        info.className = 'title-demo-info';
        const unit = document.createElement('span');
        unit.className = 'title-demo-unit';
        const status = document.createElement('span');
        status.className = 'title-demo-status';
        info.append(status, unit, amount);
        score.append(equation, info);

        const tools = document.createElement('div');
        tools.className = 'title-demo-tools';
        for (const [key, label] of [
            ['new', '담기'],
            ['undo', '되돌리기'],
            ['clear', '지우기'],
            ['research', '연구'],
            ['hint', '힌트'],
        ]) {
            const tool = document.createElement('span');
            tool.className = 'title-demo-tool';
            tool.dataset.demoControl = key;
            tool.innerHTML = view.toolIcon(key, label);
            tools.append(tool);
        }
        const queue = document.createElement('span');
        queue.className = 'title-demo-queue';
        queue.dataset.demoControl = 'release';
        queue.hidden = true;
        tools.append(queue);

        const keys = document.createElement('div');
        keys.className = 'title-demo-keys';
        const digits = document.createElement('div');
        digits.className = 'title-demo-digits';
        const ops = document.createElement('div');
        ops.className = 'title-demo-operators ne-operators';
        const keyNodes = new Map();
        for (const [container, entries, isOp] of [
            [digits, M.numbers, false],
            [ops, Object.keys(M.ops), true],
        ]) {
            for (const key of entries) {
                const node = document.createElement('span');
                node.className = 'ne-key';
                node.dataset.demoControl = key;
                node.innerHTML = view.keyFace(key, isOp);
                keyNodes.set(key, node);
                container.append(node);
            }
        }
        const launch = document.createElement('span');
        launch.className = 'title-demo-dispatch';
        launch.dataset.demoControl = 'produce';
        const launchLabel = document.createElement('b');
        const launchDetail = document.createElement('small');
        launch.append(launchLabel, launchDetail);
        keys.append(digits, ops, launch);

        const bench = document.createElement('div');
        bench.className = 'title-demo-bench numori-editor';
        bench.setAttribute('aria-hidden', 'true');
        bench.append(score, tools, keys);
        host.append(bench);

        const picker = globalThis.NumoriUnitPicker.mini(host);
        const lanes = view.createSnapCue('title-demo-lanes');
        host.append(lanes);
        const pointer = document.createElement('i');
        pointer.className = 'title-demo-pointer';
        pointer.hidden = true;
        pointer.setAttribute('aria-hidden', 'true');
        host.append(pointer);
        let highlighted = null;
        let queueFace = '';
        const write = (node, value) => {
            if (node.textContent !== value) node.textContent = value;
        };
        const center = (node) => {
            const box = node.getBoundingClientRect();
            const frame = host.getBoundingClientRect();
            return {
                x: box.left + box.width / 2 - frame.left,
                y: box.top + box.height / 2 - frame.top,
            };
        };
        function render({
            side,
            ast = null,
            target = side.targets.summon,
            type = 'archer',
            focus = null,
            snap = null,
            pickerMode = null,
            pickerType = null,
            research = null,
            receipt = '',
            solved = false,
            slide = 1,
        }) {
            const result = M.evaluate(ast);
            const exact = M.matches(result, target);
            const used = M.cost(ast);
            write(expression, ast ? M.format(ast) : '□');
            write(goal, '목표 ' + (target ?? '—'));
            score.dataset.exact = String(exact);
            write(
                status,
                receipt || (exact ? '✓ 정답 · 추천 ' + M.format(ast) : '숫자와 연산자 선택'),
            );
            write(
                unit,
                research ? '연구 ' + research.correct + '/3' : Battle.types[type].name + ' ↕',
            );
            write(amount, exact && !research ? '3배' : '');
            const order = side.held[0];
            queue.hidden = !order || !!research;
            if (order && !research) {
                const face = view.heldFace(order, order.raw);
                if (queueFace !== face) {
                    queue.innerHTML = face;
                    queueFace = face;
                }
            }
            for (const [key, node] of keyNodes) {
                const available = Math.max(0, (side.inventory[key] || 0) - (used[key] || 0));
                write(node.lastElementChild, research ? '' : String(available));
                node.dataset.unavailable = String(!research && available === 0);
            }
            const selection = !exact;
            launch.dataset.mode = research ? 'research' : selection ? 'select' : 'route';
            write(
                launchLabel,
                research
                    ? '연구 제출'
                    : selection
                      ? '↕ 병종 선택'
                      : order
                        ? '● 조합 출격'
                        : '● 출격',
            );
            write(
                launchDetail,
                research
                    ? (solved ? '✓ 정답' : '수식 완성') + ' · ' + research.seconds + '초'
                    : '= ' +
                          (side.inventory['='] || 0) +
                          '/5' +
                          (exact && !order ? ' · ↑조합' : ''),
            );
            if (pickerMode) {
                const { types } = globalThis.NumoriUnitPicker;
                const steps = pickerType ? types.length - types.indexOf(pickerType) : 0;
                const index = types.length - Math.round(slide * steps);
                picker.show(types[index] ?? null, pickerMode);
            } else picker.hide();
            lanes.hidden = !snap;
            if (snap) view.paintSnapCue(lanes, snap);

            const control = focus && bench.querySelector('[data-demo-control="' + focus + '"]');
            if (highlighted !== control) {
                highlighted?.classList.remove('demo-active');
                highlighted = control;
                highlighted?.classList.add('demo-active');
            }
            let destination = control;
            if (snap) destination = lanes.querySelector('[data-flick="' + snap.selected + '"]');
            else if (pickerMode && pickerType)
                destination = host.querySelector(
                    '.up-mini [data-unit-choice="' + pickerType + '"]',
                );
            pointer.hidden = !control || !destination;
            if (!pointer.hidden) {
                const a = center(control);
                const b = center(destination);
                // The choice list sits beside the thumb. Only vertical travel changes the unit.
                if (pickerMode) b.x = a.x;
                pointer.style.setProperty(
                    '--picker-travel',
                    (pickerMode ? (a.y - b.y) * slide : 0) + 'px',
                );
                pointer.style.transform =
                    'translate(' +
                    (a.x + (b.x - a.x) * slide) +
                    'px,' +
                    (a.y + (b.y - a.y) * slide) +
                    'px)';
            }
        }
        function hide() {
            picker.hide();
            lanes.hidden = true;
            pointer.hidden = true;
        }
        return { render, hide };
    }

    // Three taps are visible before an exact binary expression appears.
    function draftAt(ast, progress) {
        const M = MathCore;
        if (progress < 0) return { ast: null };
        if (progress < 1 / 3) return { ast: ast.args[0], focus: ast.args[0].key };
        if (progress < 2 / 3) return { ast: M.op(ast.id, ast.args[0], null), focus: ast.id };
        return { ast, focus: progress < 1 ? ast.args[1].key : null };
    }

    function create(titleScreen, { prepareAssets } = {}) {
        const surface = titleScreen.querySelector('#titleShowcaseWorld');
        const card = titleScreen.querySelector('#titleShowcaseCard');
        const title = card.querySelector('.title-demo-title');
        const detail = card.querySelector('.title-demo-detail');
        const workbench = createWorkbench(card.querySelector('.title-demo-math'));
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
        let demoSolo = null;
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
                demoSolo = null;
            }
            if (index === 3) resetScene(false, now, true);
            if (index === 4) {
                resetScene(false, now, true);
                const held = economy.hold(0, 'summon', formula, {}, 'shield');
                if (!held.ok) throw new Error('Title solo preparation failed: ' + held.reason);
                demoSolo = null;
            }
            if (index === 5) {
                resetScene(false, now);
                // Showcase-only stock; never reads or modifies a player's match.
                const stock = economy.sides[0].inventory;
                for (const key of [...MathCore.numbers, ...Object.keys(MathCore.ops)])
                    stock[key] = 30;
            }
            if (index === 6) resetScene(true, now);
            workbench.hide();
            chapterIndex = index;
            card.dataset.chapter = chapters[index].mode;
            title.textContent = chapters[index].title;
            detail.textContent = chapters[index].detail;
            counter.textContent = index + 1 + ' / ' + chapters.length;
        }

        function updateCaption() {
            if (chapterIndex < 0) return;
            const t = chapterElapsed;
            const side = economy.sides[0];
            const view = { side };
            const snap = (selected, prepare = true) => ({
                prepare,
                selected,
                canHold: prepare && !side.held.length,
                canLaunch: (side.inventory['='] || 0) > 0,
                held: side.held.length > 0,
            });
            if (chapterIndex === 0) {
                if (t < 1500) {
                    view.focus = 'produce';
                    view.pickerMode = 'select';
                    view.pickerType = t >= 450 ? demoType : null;
                    view.slide = Math.min(1, Math.max(0, (t - 450) / 550));
                } else {
                    title.textContent = '목표 숫자를 맞혀요';
                    detail.textContent = '숫자와 연산자를 눌러 식을 완성해요.';
                    Object.assign(view, draftAt(formula, (t - 1500) / 2400));
                }
            } else if (chapterIndex === 1) {
                if (t < 1800) {
                    view.ast = formula;
                    view.focus = 'produce';
                    view.snap = snap('bridge');
                    view.slide = Math.min(1, t / 650);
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
                        world.followDeployment(outcome.route, outcome.unitType);
                    }
                    view.receipt = '✓ 5 + 5 = 10 · ' + previewCount + '마리';
                    detail.textContent = '궁병 ' + previewCount + '마리 출격 · 정답 3배';
                }
            } else if (chapterIndex === 2) {
                view.receipt = '궁병 ' + previewCount + '마리 자동 전투';
            } else if (chapterIndex === 3) {
                if (t >= 2400 && !demoHeld) {
                    const held = economy.hold(0, 'summon', formula, {}, 'shield');
                    if (!held.ok) throw new Error('Title preparation failed: ' + held.reason);
                    demoHeld = true;
                    side.targets.summon = combinationAnswer;
                }
                if (t >= 7000 && !demoCombination) {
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
                    const deployed = side.stats.byType[demoCombination.unitType] > 0;
                    title.textContent = deployed ? '특수 병력 출격!' : '두 병력을 조합해요';
                    view.receipt = deployed
                        ? Battle.specialTypes[demoCombination.unitType].name +
                          ' ' +
                          demoCombination.actual +
                          '마리'
                        : '방패병 + 궁병 · 조합 중';
                    detail.textContent = deployed
                        ? '두 재료를 소비 · 특수 병력만 출격'
                        : '조합 출격할 때 등호 1개 사용';
                } else if (demoHeld) {
                    title.textContent = '새 식으로 조합 출격';
                    detail.textContent = '대기 슬롯을 남겨 두고 새 수식을 만들어요.';
                    if (t < 3800) {
                        view.receipt = '✓ 조합 준비 완료 · 등호 0개';
                        view.focus = 'produce';
                        view.pickerMode = 'select';
                        view.pickerType = t >= 2850 ? demoType : null;
                        view.slide = Math.min(1, Math.max(0, (t - 2850) / 500));
                    } else {
                        Object.assign(view, draftAt(combinationFormula, (t - 3800) / 1800));
                        if (t >= 5800) {
                            view.focus = 'produce';
                            view.snap = snap('bridge');
                            view.slide = Math.min(1, (t - 5800) / 550);
                            detail.textContent = '조합 출격을 누르면 특수 병력이 나와요.';
                        }
                    }
                } else {
                    view.type = 'shield';
                    view.ast = formula;
                    title.textContent = '↑ 조합 준비';
                    detail.textContent = '출격 버튼을 누르고 위로 밀어요 · 등호 0개';
                    if (t >= 650) {
                        view.focus = 'produce';
                        view.snap = snap(t >= 1050 ? 'hold' : 'bridge');
                        view.slide = Math.min(1, Math.max(0, (t - 1050) / 600));
                    }
                }
            } else if (chapterIndex === 4) {
                view.type = 'shield';
                if (t >= 1700 && !demoSolo) {
                    demoSolo = economy.release(0, 0, 'bridge');
                    if (!demoSolo.ok)
                        throw new Error('Title solo release failed: ' + demoSolo.reason);
                    world.followDeployment(demoSolo.route, demoSolo.unitType);
                }
                if (demoSolo) {
                    title.textContent = '준비 병력만 출격!';
                    detail.textContent = '새 수식 없이 단독 출격 · 등호 1개';
                    view.receipt = '✓ 방패병 ' + demoSolo.actual + '마리 단독 출격';
                } else {
                    view.focus = 'release';
                    view.receipt = '대기 중 · 새 수식 불필요';
                }
            } else if (chapterIndex === 5) {
                if (t < 1500) {
                    view.focus = 'research';
                    view.pickerMode = 'research';
                    view.pickerType = t >= 500 ? demoType : null;
                    view.slide = Math.min(1, Math.max(0, (t - 500) / 550));
                } else {
                    if (demoResearchStep < 0) {
                        const outcome = economy.startResearch(0, demoType);
                        if (!outcome.ok)
                            throw new Error('Title research failed: ' + outcome.reason);
                        demoResearchStep = 0;
                    }
                    const r = side.research;
                    const questionElapsed = t - 1500 - demoResearchStep * 1400;
                    if (r && questionElapsed >= 1400) {
                        economy.submitResearch(0, r.attempt, r.correct, r.question.witness);
                        demoResearchStep++;
                    }
                    const next = side.research;
                    if (next) {
                        const ms = t - 1500 - demoResearchStep * 1400;
                        Object.assign(view, draftAt(next.question.witness, ms / 1050));
                        view.target = next.question.target;
                        view.research = {
                            correct: next.correct,
                            seconds: Math.max(
                                0,
                                Math.ceil((next.deadlineMs - economy.time * 1000) / 1000),
                            ),
                        };
                        view.solved = ms >= 700;
                        if (ms >= 1100) view.focus = 'produce';
                    } else if (side.researchResult?.success) {
                        view.receipt = '✓ 궁병 Lv.1 연구 완료';
                        detail.textContent = '사거리 ×1.5 · 기존과 새 궁병 모두 강화';
                    }
                }
            } else {
                view.receipt =
                    battle.bases[1].hp <= 0 ? '✓ 적 본진 파괴 · 승리!' : '적 본진 공격 중';
            }
            workbench.render(view);
            progress.style.transform =
                'scaleX(' + Math.min(1, Math.max(0, t / chapters[chapterIndex].length)) + ')';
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
            workbench.hide();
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
                    soloReleased: demoSolo?.actual ?? 0,
                    backend: world?.renderStats.backend ?? null,
                    drawCalls: world?.renderStats.drawCalls ?? 0,
                };
            },
        };
    }

    return Object.freeze({ create });
})();
