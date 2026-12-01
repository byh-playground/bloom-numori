/* First-time experience is a thin player-facing coach on the real solo match.
 * It observes the editor and the authoritative production result; it never
 * changes goals, resources, the match clock or the battle simulation. */
globalThis.NumoriFTUE = (() => {
    'use strict';
    const completedKey = 'numori.first-deployment.v1';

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

    function create({ screen, guide, economy, side, editor, route }) {
        const label = guide.querySelector('#guideCount');
        const message = guide.querySelector('#guideText');
        const skip = guide.querySelector('[data-act="guideEnd"]');
        let stage = '';
        let need = '';
        let timer = 0;
        let active = true;
        let suggested = null;

        function removeFocus() {
            suggested?.classList.remove('is-ftue-suggested');
            suggested = null;
        }

        function show(next, nextNeed = '') {
            if (!active || (next === stage && nextNeed === need)) return;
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
            if (stage === 'start') {
                label.textContent = '첫 출격 · 1/3';
                const number = firstNumber(sample);
                message.textContent = number
                    ? '목표 ' + goal + '! 먼저 숫자 ' + number + '를 눌러봐요.'
                    : '목표 ' + goal + '! 숫자를 눌러 시작해요.';
                if (number) {
                    suggested = screen.querySelector('#editor [data-number="' + number + '"]');
                    suggested?.classList.add('is-ftue-suggested');
                }
            } else if (stage === 'solve') {
                label.textContent = '첫 출격 · 2/3';
                if (need === 'number')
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
                message.textContent = '좋아요! 출격을 눌러 병사를 보내세요.';
            } else {
                label.textContent = '첫 출격 성공!';
                message.textContent = '병사는 자동으로 싸워요. 적 본진을 먼저 부수세요!';
            }
            skip.textContent = stage === 'success' ? '닫기' : '건너뛰기';
            skip.setAttribute(
                'aria-label',
                stage === 'success' ? '안내 닫기' : '첫 출격 안내 건너뛰기',
            );
        }

        function onExpression(ast) {
            if (!active || stage === 'success') return;
            if (!ast) {
                show('start', 'number');
                return;
            }
            const routeKey = route();
            const result = economy.preview(side, 'summon', ast, editor.otherCosts(), routeKey);
            show(
                result.ok ? 'launch' : 'solve',
                result.ok ? '' : needsNumber(ast) ? 'number' : 'operator',
            );
        }

        function onLaunch(outcome) {
            if (!active || !outcome?.ok) return;
            remember();
            show('success');
            window.clearTimeout(timer);
            timer = window.setTimeout(() => dismiss(false), 4600);
        }

        function dismiss(save = true) {
            if (!active) return;
            if (save) remember();
            active = false;
            window.clearTimeout(timer);
            timer = 0;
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
            dismiss,
            destroy: () => dismiss(false),
            get diagnostics() {
                return { active, stage, goal: economy.sides[side].targets.summon };
            },
        };
    }

    return Object.freeze({ firstTime, create });
})();
