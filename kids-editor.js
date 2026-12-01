/* Kids-only two-slot editor. Reuses the real MathCore, Economy.preview
 * and NumoriMatch.produce. No game rules or resources live in this view. */
globalThis.NumoriKidsEditor = (() => {
    'use strict';
    const M = globalThis.MathCore;
    const K = globalThis.NumoriKids;
    const display = (node) => (node === null ? '□' : String(node));
    function mount(element, options) {
        const digits = [null, null];
        let selected = 0;
        let awaiting = false;
        let destroyed = false;
        let goalKey = '';
        let hintRequested = false;
        let mistakes = 0;
        let lastInteraction = performance.now();
        let lastQualified = false;
        let notice = '';
        let noticeAt = 0;
        let gesture = null;
        let suppressedClick = null;
        element.classList.add('kids-editor');
        element.innerHTML = `
            <div class="ki-head">
                <div class="ki-level">
                    <strong class="ki-lv">Lv.1</strong>
                    <span class="ki-level-name">더하기</span>
                    <div class="ki-xp-track" aria-hidden="true"><i class="ki-xp-fill"></i></div>
                </div>
                <div class="ki-goal"><span>목표</span><strong>—</strong></div>
            </div>
            <div class="ki-equation" aria-label="숫자 두 개로 목표 숫자 만들기">
                <button type="button" data-slot="0" aria-label="첫 번째 숫자 칸">□</button>
                <strong class="ki-op">+</strong>
                <button type="button" data-slot="1" aria-label="두 번째 숫자 칸">□</button>
                <strong class="ki-equals">=</strong><strong class="ki-answer">?</strong>
            </div>
            <div class="ki-feedback" role="status" aria-live="polite"></div>
            <div class="ki-guide"><span class="ki-example"></span><button type="button" data-action="hint">💡 힌트</button></div>
            <div class="ki-numbers" role="group" aria-label="보유한 숫자">
                ${M.numbers.map((n) => '<button type="button" data-number="' + n + '"><b>' + n + '</b><small></small></button>').join('')}
            </div>
            <div class="ki-bottom">
                <span class="ki-route-note"></span>
                <button type="button" data-action="produce" class="ki-produce" aria-keyshortcuts="Enter">출격</button>
            </div>`;
        const $ = (selector) => element.querySelector(selector);
        const hint = $('.ki-example');
        const routeTip = $('.ki-route-note');
        const launch = $('.ki-produce');
        const cue = document.createElement('div');
        cue.className = 'ki-route-cue';
        cue.hidden = true;
        cue.setAttribute('aria-hidden', 'true');
        cue.innerHTML =
            '<span data-route="upper">← 상단</span><span data-route="bridge">중앙</span><span data-route="supply">하단 →</span>';
        document.body.append(cue);
        const reduced = matchMedia('(prefers-reduced-motion: reduce)');
        const set = (selector, value) => {
            const node = $(selector);
            if (node.textContent !== value) node.textContent = value;
        };
        const current = () => options.target();
        function ast() {
            const op = current().op;
            return op && digits.every((n) => n !== null)
                ? M.op(op, M.num(digits[0]), M.num(digits[1]))
                : null;
        }
        function available(number, replacing = selected) {
            const stock = current().inventory;
            return (
                (stock[number] || 0) >
                digits.reduce((used, n, i) => used + Number(i !== replacing && n === number), 0)
            );
        }
        function refresh() {
            if (destroyed) return;
            const target = current();
            const key = [target.goal, target.op, target.level].join('/');
            if (key !== goalKey) {
                goalKey = key;
                digits[0] = digits[1] = null;
                selected = 0;
                mistakes = 0;
                hintRequested = false;
                lastQualified = false;
                lastInteraction = performance.now();
            }
            element.dataset.level = String(target.level);
            element.dataset.op = target.op || '';
            set('.ki-lv', 'Lv.' + target.level);
            set('.ki-level-name', K.stage(target.level).name);
            set('.ki-goal strong', target.goal == null ? '…' : String(target.goal));
            set('.ki-op', K.symbol[target.op] || '·');
            const progress = K.progress(target.xp);
            $('.ki-xp-fill').style.width =
                (progress.next ? Math.min(100, (100 * progress.current) / progress.next) : 100) +
                '%';
            const first = digits[0],
                second = digits[1];
            for (const [i, digit] of digits.entries()) {
                const node = element.querySelector('[data-slot="' + i + '"]');
                if (node.textContent !== display(digit)) node.textContent = display(digit);
                node.classList.toggle('is-selected', selected === i);
                node.setAttribute('aria-pressed', String(selected === i));
                node.setAttribute(
                    'aria-label',
                    (i ? '두 번째' : '첫 번째') + ' 숫자 ' + (digit ?? '빈칸'),
                );
            }
            const ready = !!ast();
            const result = ready ? M.evaluate(ast()) : null;
            const value = result?.ok ? result.value : null;
            const evaluation = ready ? options.preview(ast(), {}, options.route()) : null;
            const correct = !!evaluation?.ok && evaluation.matched;
            const rawCorrect = value === target.goal && value !== null;
            set('.ki-answer', value === null ? '?' : String(value));
            $('.ki-answer').classList.toggle('is-correct', correct);
            const feedback = !target.op
                ? '숫자를 가져오는 중…'
                : notice && performance.now() - noticeAt < 2600
                  ? notice
                  : correct
                    ? '✓ 정답! 출격!'
                    : value !== null
                      ? value < target.goal
                          ? '↑ 조금 더 크게!'
                          : '↓ 조금 더 작게!'
                      : first === null
                        ? '숫자를 골라봐!'
                        : second === null
                          ? '한 개 더 골라봐!'
                          : '숫자를 바꿔봐!';
            set('.ki-feedback', feedback);
            launch.disabled = !correct || awaiting || options.active?.() === false;
            launch.textContent = correct ? '출격 · ' + evaluation.actual + '명' : '출격';
            launch.setAttribute(
                'aria-label',
                correct
                    ? options.routeName(options.route()) + ' · ' + evaluation.actual + '명 출격'
                    : '정답을 맞히면 출격할 수 있어요',
            );
            if (correct && !lastQualified) options.onExact?.();
            lastQualified = correct;
            for (const keyNode of $('.ki-numbers').children) {
                const n = keyNode.dataset.number;
                const count = Math.max(
                    0,
                    (target.inventory[n] || 0) - digits.filter((d) => d === n).length,
                );
                keyNode.lastElementChild.textContent = count + '개';
                keyNode.disabled = !available(n, selected) || !target.op || awaiting;
                keyNode.classList.toggle('is-suggested', false);
            }
            const xpWithinStage = progress.current;
            const showDetailed = hintRequested || mistakes >= 2 || xpWithinStage === 0;
            const showPartial =
                !showDetailed &&
                (xpWithinStage < 2 || mistakes >= 1 || performance.now() - lastInteraction > 7000);
            const sample = target.sample?.args;
            let example = '';
            if (sample && (showDetailed || showPartial)) {
                const a = sample[0].key,
                    b = sample[1].key;
                const symbol = K.symbol[target.op];
                example = showDetailed
                    ? a + ' ' + symbol + ' ' + b + ' = ' + target.goal
                    : '●'.repeat(Number(a)) + ' ' + symbol + ' ' + '●'.repeat(Number(b));
                if (showDetailed && first === null) {
                    const recommended = element.querySelector('[data-number="' + a + '"]');
                    recommended?.classList.add('is-suggested');
                }
            }
            if (example !== hint.textContent) hint.textContent = example;
            hint.hidden = !example;
            const routes = K.routes(target.level);
            routeTip.textContent =
                routes.length === 1
                    ? ''
                    : routes.length === 2
                      ? '누르면 중앙 · ← 밀면 상단'
                      : '← 상단 · 누르면 중앙 · 하단 →';
            const now = performance.now();
            if (notice && now - noticeAt >= 2600) notice = '';
            element.dataset.ready = String(correct || rawCorrect);
        }
        function pick(number) {
            if (destroyed || awaiting || options.active?.() === false) return;
            const n = String(number);
            if (!available(n)) {
                notice = '같은 숫자가 더 필요해요';
                noticeAt = performance.now();
                refresh();
                return;
            }
            digits[selected] = n;
            selected = selected === 0 && digits[1] === null ? 1 : selected;
            hintRequested = false;
            lastInteraction = performance.now();
            notice = '';
            const formula = ast();
            if (formula && !options.preview(formula, {}, options.route()).matched) mistakes++;
            refresh();
            options.onChange?.(formula);
        }
        function pickSlot(i) {
            selected = i;
            lastInteraction = performance.now();
            refresh();
        }
        async function deploy(route) {
            if (destroyed || awaiting || !ast() || !K.routes(current().level).includes(route))
                return;
            const formula = ast();
            if (!options.preview(formula, {}, route).ok) return;
            awaiting = true;
            refresh();
            let result;
            try {
                result = await options.produce(formula, {}, route);
            } catch {
                result = { ok: false, reason: '다시 출격해봐요' };
            }
            if (destroyed) return;
            awaiting = false;
            if (result?.ok) {
                digits[0] = digits[1] = null;
                selected = 0;
                hintRequested = false;
                mistakes = 0;
                options.onSuccess?.(result);
                notice = result.levelUp
                    ? '★ Lv.' + result.kidLevel + ' · 새 연산을 배워요!'
                    : '✓ 잘했어! 다음 목표!';
                noticeAt = performance.now();
                const pulse = launch;
                if (!reduced.matches && pulse.animate)
                    pulse.animate(
                        [
                            { transform: 'scale(0.94)' },
                            { transform: 'scale(1.07)' },
                            { transform: 'scale(1)' },
                        ],
                        { duration: 300, easing: 'ease-out' },
                    );
                if (!reduced.matches) navigator.vibrate?.(15);
            } else {
                notice = result?.reason || '다시 해봐요';
                noticeAt = performance.now();
            }
            refresh();
            options.onChange?.(ast());
        }
        function routeForX(dx) {
            const wanted = dx <= -30 ? 'upper' : dx >= 30 ? 'supply' : 'bridge';
            return K.routes(current().level).includes(wanted) ? wanted : 'bridge';
        }
        function routeCue(route, visible) {
            cue.hidden = !visible || K.routes(current().level).length === 1;
            if (!cue.hidden)
                for (const node of cue.children) {
                    node.hidden = !K.routes(current().level).includes(node.dataset.route);
                    node.classList.toggle('chosen', node.dataset.route === route);
                }
            options.onAim?.(visible ? route : null);
        }
        function onPointerDown(event) {
            if (
                gesture ||
                event.target.closest('.ki-produce') !== launch ||
                launch.disabled ||
                (event.pointerType === 'mouse' && event.button !== 0)
            )
                return;
            gesture = { id: event.pointerId, x: event.clientX, y: event.clientY };
            if (K.routes(current().level).length > 1) {
                const rect = launch.getBoundingClientRect();
                const width = Math.min(250, window.innerWidth - 12);
                cue.style.width = width + 'px';
                cue.style.left =
                    Math.max(
                        6,
                        Math.min(window.innerWidth - width - 6, rect.x + (rect.width - width) / 2),
                    ) + 'px';
                cue.style.top = Math.max(6, rect.top - 50) + 'px';
            }
            launch.setPointerCapture(event.pointerId);
            event.preventDefault();
        }
        function onPointerMove(event) {
            if (gesture?.id !== event.pointerId) return;
            const route = routeForX(event.clientX - gesture.x);
            if (Math.abs(event.clientX - gesture.x) > 8) routeCue(route, true);
        }
        function onPointerUp(event, cancelled = false) {
            if (gesture?.id !== event.pointerId) return;
            const dx = event.clientX - gesture.x;
            const dy = event.clientY - gesture.y;
            gesture = null;
            routeCue('bridge', false);
            suppressedClick = true;
            if (!cancelled && !(Math.abs(dy) > 65 && Math.abs(dy) > Math.abs(dx) * 1.5))
                void deploy(routeForX(dx));
            event.preventDefault();
        }
        function onClick(event) {
            const node = event.target.closest('button');
            if (!node || !element.contains(node)) return;
            if (node === launch && suppressedClick && event.detail !== 0) {
                suppressedClick = false;
                return;
            }
            if (node === launch) {
                suppressedClick = false;
                void deploy('bridge');
            } else if ('number' in node.dataset) pick(node.dataset.number);
            else if ('slot' in node.dataset) pickSlot(Number(node.dataset.slot));
            else if (node.dataset.action === 'hint') {
                hintRequested = true;
                lastInteraction = performance.now();
                refresh();
            }
        }
        element.addEventListener('click', onClick);
        launch.addEventListener('pointerdown', onPointerDown);
        launch.addEventListener('pointermove', onPointerMove);
        launch.addEventListener('pointerup', onPointerUp);
        launch.addEventListener('pointercancel', (e) => onPointerUp(e, true));
        refresh();
        return {
            refresh,
            ast,
            otherCosts: () => ({}),
            reservations: () => ({}),
            get digits() {
                return digits.slice();
            },
            destroy() {
                destroyed = true;
                element.removeEventListener('click', onClick);
                cue.remove();
                element.replaceChildren();
                element.classList.remove('kids-editor');
            },
        };
    }
    return Object.freeze({ mount });
})();
