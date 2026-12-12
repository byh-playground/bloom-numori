/* First-time experience observes authoritative solo-match actions.
 * Only the explicit tutorial may request the Economy's practice support.
 * Normal AI and campaign coaching never modify match resources or rules. */
globalThis.NumoriFTUE = (() => {
    'use strict';
    const completedKey = 'numori.first-deployment.v3';

    function firstTime(query) {
        if (query.get('ftue') === '1') return true;
        if (query.get('ftue') === '0' || query.get('debug') === '1') return false;
        try {
            return localStorage.getItem(completedKey) !== 'done';
        } catch {
            return true;
        }
    }

    function remember() {
        try {
            localStorage.setItem(completedKey, 'done');
        } catch {
            // Private browsing must not prevent anyone from playing.
        }
    }

    function firstNumber(node) {
        while (node?.type === 'op') node = node.args[0];
        return node?.type === 'num' ? node.key : null;
    }
    function needsNumber(node) {
        if (!node) return true;
        return node.type === 'op' && node.args.some(needsNumber);
    }

    function guideActions(sample) {
        const actions = [];
        const M = globalThis.MathCore;
        const add = (ast, selector, label) =>
            actions.push({ ast: JSON.stringify(ast), selector, label });
        const number = (node) => '[data-number="' + node.key + '"]';
        const operator = (node) => '[data-op="' + node.id + '"]';
        function fill(node, wrap) {
            if (node.type === 'num') {
                add(wrap(null), number(node), node.key);
                return;
            }
            add(wrap(null), operator(node), M.ops[node.id].symbol);
            fill(node.args[0], (part) => wrap(M.op(node.id, part, null)));
            fill(node.args[1], (part) => wrap(M.op(node.id, node.args[0], part)));
        }
        function root(node) {
            if (node.type === 'num') {
                add(null, number(node), node.key);
                return;
            }
            root(node.args[0]);
            add(node.args[0], operator(node), M.ops[node.id].symbol);
            fill(node.args[1], (part) => M.op(node.id, node.args[0], part));
        }
        if (sample) root(sample);
        return actions;
    }

    function create({
        screen,
        guide,
        economy,
        side,
        editor,
        route,
        routeName,
        onOpening,
        onOpeningEnd,
        guided = false,
        practice = false,
        fixedOperator = null,
    }) {
        const label = guide.querySelector('#guideCount');
        const message = guide.querySelector('#guideText');
        const skip = guide.querySelector('[data-act="guideEnd"]');
        let stage = '';
        let need = '';
        let timer = 0;
        let active = true;
        let suggested = null;
        let guidedSample = null;
        let guidedGoal = null;
        let guidedActions = [];
        let launched = false;
        let opening = null;
        let lessonDone = false;
        let recommendedType = null;
        let combinationType = null;
        let lastResearchResult = null;

        function removeFocus() {
            suggested?.classList.remove('is-ftue-suggested');
            suggested = null;
        }
        function focus(node) {
            if (suggested !== node) {
                removeFocus();
                suggested = node;
            }
            suggested?.classList.add('is-ftue-suggested');
        }
        function paintNotice(next, caption, copy, node, close = false) {
            if (!active) return;
            stage = next;
            need = '';
            screen.dataset.ftue = stage;
            delete screen.dataset.ftueNeed;
            guide.dataset.step = stage;
            guide.hidden = false;
            if (label.textContent !== caption) label.textContent = caption;
            if (message.textContent !== copy) message.textContent = copy;
            skip.textContent = close ? '닫기' : '건너뛰기';
            skip.setAttribute('aria-label', close ? '안내 닫기' : '연습 안내 건너뛰기');
            focus(node);
        }
        function editorControl(selector) {
            return screen.querySelector('#editor ' + selector);
        }
        function researchReady(retry = '') {
            const unit = recommendedType ?? editor.selectedType?.() ?? 'archer';
            const option = document.querySelector(
                '.up-picker[data-mode="research"]:not([hidden]) [data-unit-choice="' + unit + '"]',
            );
            paintNotice(
                'research-ready',
                '연구 연습 · 문제당 ' + economy.researchDuration(1) / 1000 + '초',
                retry
                    ? retry + ' · 연습 블록 보충! 다시 연구해요.'
                    : '연구를 누른 채 위아래로 밀고 원하는 병종에서 놓아요.',
                option ?? editorControl('#researchOpen'),
            );
        }
        function researchQuestion(r) {
            const ast = editor.researchAst?.();
            const M = globalThis.MathCore;
            const caption = '연구 연습 · ' + (r.correct + 1) + '/' + economy.config.researchStreak;
            const sample = r.question.witness;
            const formula = M.format(sample) + ' = ' + r.question.target;
            const result = ast && M.evaluate(ast);
            if (Economy.researchMatches(result, r.question)) {
                paintNotice(
                    'research-submit',
                    caption,
                    '정답! 연구 제출을 눌러요. · ' +
                        (r.correct + 1) +
                        '/' +
                        economy.config.researchStreak,
                    editorControl('[data-action="produce"]'),
                );
                return;
            }
            const step = guideActions(sample).find((action) => action.ast === JSON.stringify(ast));
            const copy = step
                ? step.label + ' 선택 · ' + formula
                : '예: ' + formula + ' · 식을 고쳐봐요.';
            paintNotice(
                'research-solve',
                caption,
                copy,
                step
                    ? editorControl(step.selector)
                    : editorControl('[data-action="clear"]:enabled'),
            );
        }
        function combinationPractice(s) {
            const deployed = Battle.specialKeys.find((type) => s.stats.byType[type] > 0);
            if (deployed) {
                combinationType = deployed;
                complete();
                return;
            }
            if (s.pendingCombinations.length) {
                paintNotice(
                    'combo-reveal',
                    '조합 연습 · 3/3',
                    '조합 중! 특수 병력이 출격해요.',
                    null,
                );
                return;
            }
            const held = s.held.length > 0;
            const reserved = editor.otherCosts();
            if (economy.prepareCombinationPractice(side, reserved)) editor.refresh();
            const goal = s.targets.summon;
            const sample = economy.summonHint(side, reserved);
            const ast = editor.ast();
            const result = economy.preview(
                side,
                'summon',
                ast,
                reserved,
                route(),
                !held,
                editor.selectedType?.() ?? null,
            );
            const caption = held ? '조합 연습 · 2/3' : '조합 연습 · 1/3';
            if (result.ok) {
                paintNotice(
                    held ? 'combo-launch' : 'combo-hold',
                    caption,
                    held
                        ? '조합 출격! 두 병력이 특수 병력으로 바뀌어요. 등호 1개 사용.'
                        : '출격 버튼을 위로 밀어 조합 준비! 등호는 쓰지 않아요.',
                    editorControl('[data-action="produce"]'),
                );
                return;
            }
            if (held && !(s.inventory['='] > 0) && MathCore.matches(MathCore.evaluate(ast), goal)) {
                paintNotice(
                    'combo-charge',
                    caption,
                    '식은 완성됐어요. 등호가 충전되면 조합 출격해요.',
                    null,
                );
                return;
            }
            const step = guideActions(sample).find((action) => action.ast === JSON.stringify(ast));
            const example = sample ? MathCore.format(sample) + ' = ' + goal : '';
            const prefix = held ? '새 식을 만들어요. ' : '조합 준비용 식을 만들어요. ';
            paintNotice(
                'combo-solve',
                caption,
                prefix + (step ? step.label + ' 선택 · ' + example : example || '블록을 모아요.'),
                step
                    ? editorControl(step.selector)
                    : editorControl('[data-action="clear"]:enabled'),
            );
        }
        function complete(engagement = null) {
            if (practice) remember();
            if (engagement) {
                paintNotice(
                    'success',
                    routeName(engagement.route) + ' · 첫 교전',
                    economy.sides[side].stats.combinations
                        ? '내가 보낸 병력이 싸우고 있어요. 적 본진을 부수세요!'
                        : '출격 버튼을 위로 밀어 병력을 준비한 뒤, 새 식으로 출격하면 조합해요.',
                    null,
                    true,
                );
            } else show('success');
            if (practice) {
                const result = economy.sides[side].researchResult;
                const detail = result && Battle.research[result.type][result.level - 1]?.detail;
                label.textContent = '조합 완료!';
                message.textContent =
                    Battle.specialTypes[combinationType].name +
                    ' 출격! ' +
                    (detail ? '연구도 완료했어요. ' : '') +
                    '적 본진을 부숴요.';
            }
            window.clearTimeout(timer);
            timer = window.setTimeout(() => dismiss(false), 4600);
        }
        function refresh() {
            if (!active || !practice || stage === 'success') return;
            const s = economy.sides[side];
            if (s.research) {
                researchQuestion(s.research);
                return;
            }
            if (Object.values(economy.battle.researchLevels[side]).some(Boolean)) {
                lessonDone = true;
                if (launched) {
                    combinationPractice(s);
                    return;
                }
                // A player may learn research before deploying; resume the unfinished lesson.
                if (stage.startsWith('research-')) {
                    stage = '';
                    onExpression(editor.ast());
                }
                return;
            }
            if (!launched) {
                if (stage.startsWith('research-')) {
                    stage = '';
                    onExpression(editor.ast());
                }
                return;
            }
            const result = s.researchResult;
            if (result && !result.success && result.attempt !== lastResearchResult?.attempt)
                lastResearchResult = result;
            // Wait until the dispatch draft is restored/cleared by the real editor before
            // computing the protected stock. Retry support only fills the actual shortage.
            if (economy.prepareResearchPractice(side, editor.reservations())) editor.refresh();
            researchReady(lastResearchResult?.reason ?? '');
        }

        function show(next, nextNeed = '') {
            if (!active || (!guided && next === stage && nextNeed === need)) return;
            stage = next;
            need = nextNeed;
            removeFocus();
            screen.dataset.ftue = stage;
            if (need) screen.dataset.ftueNeed = need;
            else delete screen.dataset.ftueNeed;
            guide.dataset.step = stage;
            guide.hidden = false;

            const goal = economy.sides[side].targets.summon;
            const sample = economy.summonHint(side, editor.otherCosts());
            const example = sample ? MathCore.format(sample) : '';
            if (guided && stage !== 'success') {
                if (guidedGoal !== goal || !guidedSample) {
                    guidedGoal = goal;
                    guidedSample = sample;
                    guidedActions = guideActions(sample);
                }
                const step = guidedActions.find(
                    (action) => action.ast === JSON.stringify(editor.ast()),
                );
                label.textContent = '스테이지 ' + economy.sides[side].kidStage + ' · 자유 사칙연산';
                const formula = guidedSample ? MathCore.format(guidedSample) + ' = ' + goal : '';
                if (stage === 'launch') {
                    message.textContent =
                        '정답! 출격을 눌러요. 사칙연산을 자유롭게 조합해 병력을 만들어요.';
                    suggested = screen.querySelector('#editor [data-action="produce"]');
                } else if (step) {
                    message.textContent = step.label + ' 선택 · ' + formula;
                    suggested = screen.querySelector('#editor ' + step.selector);
                } else {
                    message.textContent = '다른 식도 만들 수 있어요. 예: ' + formula;
                }
                suggested?.classList.add('is-ftue-suggested');
            } else if (stage === 'start') {
                label.textContent = '첫 출격 · 1/3';
                const number = firstNumber(sample);
                message.textContent = number
                    ? '병종을 먼저 고를 수 있어요. 목표 ' +
                      goal +
                      ' · 숫자 ' +
                      number +
                      '를 눌러봐요.'
                    : '병종 선택 후 목표 ' + goal + '에 맞게 숫자를 눌러요.';
                if (number) {
                    suggested = screen.querySelector('#editor [data-number="' + number + '"]');
                    suggested?.classList.add('is-ftue-suggested');
                }
            } else if (stage === 'solve') {
                label.textContent = '첫 출격 · 2/3';
                if (fixedOperator)
                    message.textContent =
                        '숫자 두 개로 목표 ' +
                        goal +
                        '을 맞혀요.' +
                        (example ? ' 예: ' + example : '');
                else if (need === 'number')
                    message.textContent =
                        '빈칸에 숫자를 넣어요.' + (example ? ' 예: ' + example : '');
                else
                    message.textContent =
                        '연산자를 눌러 목표 ' +
                        goal +
                        '을 맞혀요.' +
                        (example ? ' 예: ' + example : '');
            } else if (stage === 'launch') {
                label.textContent = '첫 출격 · 3/3';
                message.textContent = '좋아요! 출격 탭은 중앙, 좌우로 밀면 상단·하단 전선이에요.';
            } else {
                label.textContent = '첫 출격 성공!';
                message.textContent =
                    '출격 버튼을 위로 밀어 조합 준비하고 새 식으로 출격해요. 적 본진을 부수세요!';
            }
            skip.textContent = stage === 'success' ? '닫기' : '건너뛰기';
            skip.setAttribute(
                'aria-label',
                stage === 'success' ? '안내 닫기' : '첫 출격 안내 건너뛰기',
            );
        }

        function onExpression(ast) {
            if (!active || stage === 'success' || stage === 'deploying' || stage === 'marching')
                return;
            if (practice && (launched || economy.sides[side].research)) {
                refresh();
                return;
            }
            if (!ast) {
                show('start', 'number');
                return;
            }
            const routeKey = route();
            const result = economy.preview(
                side,
                'summon',
                ast,
                editor.otherCosts(),
                routeKey,
                false,
                editor.selectedType?.() ?? null,
            );
            show(
                result.ok && (!guided || result.matched) ? 'launch' : 'solve',
                result.ok && (!guided || result.matched)
                    ? ''
                    : needsNumber(ast)
                      ? 'number'
                      : 'operator',
            );
        }

        function advanceOpening() {
            if (!active || stage !== 'deploying') return false;
            const formation = economy.battle.effects.findLast(
                (effect) => effect.side === side && effect.firstUnitId !== undefined,
            );
            if (!formation) return false;
            opening = formation;
            paintNotice(
                'marching',
                '첫 출격 성공!',
                Battle.allTypes[formation.type].name +
                    ' ' +
                    formation.count +
                    '마리 · ' +
                    routeName(formation.route) +
                    ' · 이동 중',
                null,
                true,
            );
            onOpening(formation);
            return true;
        }

        function endOpening() {
            if (!opening) return;
            opening = null;
            onOpeningEnd();
        }

        function onDamage(battleView) {
            if (!opening) return;
            const { firstUnitId, count } = opening;
            const inFirstWave = (id) => id >= firstUnitId && id < firstUnitId + count;
            for (const damage of battleView.damageFx.values()) {
                if (damage.born > battleView.time) continue;
                const dealt =
                    damage.side === side &&
                    damage.targetSide === 1 - side &&
                    inFirstWave(damage.attackerId);
                const received =
                    damage.side === 1 - side &&
                    damage.targetSide === side &&
                    inFirstWave(damage.targetId);
                if (!dealt && !received) continue;
                const engagement = opening;
                endOpening();
                complete(engagement);
                return;
            }
        }

        function onLaunch(outcome) {
            if (!active || !outcome?.ok || stage === 'success') return;
            if (practice) {
                if (launched) return;
                launched = true;
                recommendedType =
                    outcome.materials?.[0] ??
                    outcome.unitType ??
                    editor.selectedType?.() ??
                    'archer';
                if (
                    !lessonDone &&
                    !Object.values(economy.battle.researchLevels[side]).some(Boolean)
                ) {
                    researchReady();
                    return;
                }
                refresh();
                return;
            }
            if (guided) {
                complete();
                return;
            }
            if (launched) return;
            launched = true;
            remember();
            stage = 'deploying';
            if (!advanceOpening())
                paintNotice(
                    'deploying',
                    '첫 출격 준비',
                    routeName(outcome.route) + '에 병력이 출격할 거예요.',
                    null,
                    true,
                );
            return true;
        }

        function dismiss(save = true) {
            if (!active) return;
            if (save && !guided) remember();
            active = false;
            window.clearTimeout(timer);
            timer = 0;
            endOpening();
            removeFocus();
            guide.hidden = true;
            delete guide.dataset.step;
            delete screen.dataset.ftue;
            delete screen.dataset.ftueNeed;
        }

        onExpression(null);
        return {
            onExpression,
            onLaunch,
            advanceOpening,
            onDamage,
            get showingOpening() {
                return active && (stage === 'deploying' || stage === 'marching');
            },
            refresh,
            dismiss,
            destroy: () => dismiss(false),
            get diagnostics() {
                return {
                    active,
                    stage,
                    goal: economy.sides[side].targets.summon,
                    practice,
                    launched,
                    lessonDone,
                    combinationType,
                };
            },
        };
    }

    return Object.freeze({ firstTime, create });
})();
