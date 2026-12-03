/* Shared two-slot learning editor. Reuses the real MathCore, Economy.preview
 * and NumoriMatch.produce. No game rules or resources live in this view. */
globalThis.NumoriKidsEditor = (() => {
    'use strict';
    const M = globalThis.MathCore;
    const Coach = globalThis.NumoriLearningCoach;
    const display = (node) => (node === null ? '□' : String(node));
    function mathPart(part) {
        if (part && typeof part === 'object' && 'slot' in part) {
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.slot = String(part.slot);
            button.textContent = '□';
            return button;
        }
        const node = document.createElement('span');
        if (part && typeof part === 'object' && part.rows) {
            node.className = 'ki-matrix';
            node.style.gridTemplateColumns = 'repeat(' + part.rows[0].length + ', auto)';
            for (const [r, row] of part.rows.entries()) {
                for (const [c, cell] of row.entries()) {
                    const child = mathPart(cell);
                    if (part.compareRows && cell !== part.compareRows[r]?.[c]) {
                        child.classList.add('is-mismatch');
                        child.setAttribute('aria-label', String(cell) + ', 목표와 다른 성분');
                    }
                    node.append(child);
                }
            }
        } else if (part && typeof part === 'object' && 'sup' in part) {
            node.className = 'ki-sup';
            node.append(mathPart(part.sup));
        } else if (part && typeof part === 'object' && 'sub' in part) {
            node.className = 'ki-sub';
            node.append(mathPart(part.sub));
        } else if (part && typeof part === 'object' && part.digits) {
            node.className = 'ki-digit-pair';
            node.append(...part.digits.map(mathPart));
        } else if (part && typeof part === 'object' && 'root' in part) {
            node.className = 'ki-radical';
            node.append('√', mathPart(part.root));
        } else {
            node.className = 'ki-math-symbol';
            node.textContent = String(part);
        }
        return node;
    }
    function mount(element, options) {
        const K = options.curriculum ?? globalThis.NumoriKids;
        const adult = !!options.adult;
        const digits = [null, null];
        let selected = 0;
        let awaiting = false;
        let destroyed = false;
        let goalKey = '';
        let hintRequested = false;
        let hintLevel = 0;
        let hintUsed = false;
        let holdDismissed = false;
        let lastHintMarkup = '';
        let mistakes = 0;
        let lastInteraction = performance.now();
        let lastQualified = false;
        let actualKey = '';
        let notice = '';
        let noticeAt = 0;
        let gesture = null;
        let suppressedClick = null;
        let introStage = 0;
        let lastPlayerLevel = null;
        let introUntil = 0;
        element.classList.add('kids-editor');
        element.classList.toggle('adult-editor', adult);
        element.innerHTML = `
            <div class="ki-head">
                <div class="ki-level">
                    <strong class="ki-level-name">스테이지 1 · 더하기</strong>
                    <strong class="ki-lv">Lv.1</strong>
                    <span class="ki-xp-text">0 / 150 XP</span>
                    <div class="ki-xp-track" aria-hidden="true"><i class="ki-xp-fill"></i></div>
                </div>
            </div>
            <div class="ki-equation" role="group" aria-label="빈칸 두 개를 채워 목표 결과 만들기">
                <div class="ki-expression"></div>
                <div class="ki-rhs">
                    <strong class="ki-equals">=</strong>
                    <div class="ki-goal"><span class="ki-target-label">목표</span><strong class="ki-answer">—</strong></div>
                </div>
            </div>
            <div class="ki-feedback" role="status" aria-live="polite" aria-atomic="true">
                <span class="ki-status"></span>
                <span class="ki-calculation" hidden>계산 결과 <strong class="ki-actual"></strong></span>
                <span class="ki-feedback-message"></span>
            </div>
            <div class="ki-guide"><span class="ki-example"></span>${adult ? '' : '<button type="button" class="ki-voice" data-action="voice" aria-label="다시 듣기">🔊</button><button type="button" data-action="resume" hidden>재개</button>'}<button type="button" data-action="hint">💡 힌트</button></div>
            <div class="ki-numbers" role="group" aria-label="보유한 숫자">
                ${M.numbers.map((n) => '<button type="button" data-number="' + n + '"><b>' + n + '</b>' + (adult ? '' : Coach.keyDots(n)) + '<small></small></button>').join('')}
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
        const intro = document.createElement('div');
        intro.className = 'ki-stage-toast';
        intro.hidden = true;
        intro.setAttribute('role', 'status');
        intro.setAttribute('aria-live', 'polite');
        const introTitle = document.createElement('strong');
        const introText = document.createElement('span');
        const introExample = document.createElement('small');
        intro.append(introTitle, introText, introExample);
        (element.closest('#gameScreen')?.querySelector('.field') ?? element).append(intro);
        const reduced = matchMedia('(prefers-reduced-motion: reduce)');
        const set = (selector, value) => {
            const node = $(selector);
            if (node.textContent !== value) node.textContent = value;
        };
        const current = () => options.target();
        function ast() {
            const target = current();
            if (!target.op || digits.some((n) => n === null)) return null;
            return adult
                ? target.question && K.makeAnswer(target.question, digits[0], digits[1])
                : M.op(target.op, M.num(digits[0]), M.num(digits[1]));
        }
        function showIntro(target) {
            introTitle.textContent =
                '스테이지 ' + target.stage + ' · ' + K.stage(target.stage).name;
            introText.textContent =
                K.use(target.stage, target.op) +
                (adult && target.op === 'pow'
                    ? ' ' + K.constraint(target.question)
                    : !adult && target.op === 'mul'
                      ? ' ' + K.constraint(target.op)
                      : '');
            introExample.textContent = adult ? K.example(target.question) : '';
            introExample.hidden = !introExample.textContent;
            introUntil = performance.now() + 8500;
            intro.hidden = false;
        }
        function showLevelUp(progress) {
            introTitle.textContent = 'Lv.' + progress.level + ' · 레벨 UP!';
            introText.textContent =
                '스테이지 ' + progress.level + '까지 해금됐어요. 현재 전투는 그대로 진행해요.';
            introExample.hidden = true;
            introUntil = performance.now() + 3500;
            intro.hidden = false;
            options.onLevelUp?.();
        }
        function renderQuestion(target) {
            const expression = $('.ki-expression');
            const goal = $('.ki-goal strong');
            const question = target.question;
            if (adult && !question) {
                expression.textContent = '숫자를 가져오는 중…';
            } else if (adult) {
                expression.replaceChildren(...K.expression(question).map(mathPart));
            } else {
                const op = document.createElement('strong');
                op.className = 'ki-op';
                op.textContent = K.symbol[target.op] || '·';
                expression.replaceChildren(mathPart({ slot: 0 }), op, mathPart({ slot: 1 }));
            }
            const result = adult ? question?.target : null;
            const text = adult
                ? (result?.text ?? '—')
                : target.goal == null
                  ? '—'
                  : String(target.goal);
            goal.replaceChildren(mathPart(result?.kind === 'matrix' ? result : text));
            goal.setAttribute('aria-label', '목표 ' + text);
            element.dataset.resultKind = result?.kind === 'matrix' ? 'matrix' : 'scalar';
        }
        function checkAnswer(target, formula) {
            if (!formula) return { matched: false, result: null };
            if (adult) {
                const answer = K.evaluateAnswer(target.question, formula);
                return {
                    matched: !!answer?.matched,
                    mathMatched: !!answer?.mathMatched,
                    result: answer?.result ?? null,
                    constraint:
                        answer?.mathMatched && !answer.matched ? K.constraint(target.question) : '',
                };
            }
            const result = M.evaluate(formula);
            const mathMatched = M.matches(result, target.goal);
            const matched = mathMatched && K.isTwoDigits(formula, target.op);
            return {
                matched,
                mathMatched,
                result: result.ok ? result : null,
                constraint: mathMatched && !matched ? K.constraint(target.op) : '',
            };
        }
        function formatValue(n) {
            const rounded = Number(n.toPrecision(4));
            return rounded === n ? String(n) : '약 ' + rounded;
        }
        function renderFeedback(target, check, evaluation, ready, correct) {
            const result = check.result;
            const wrong = ready && !check.matched;
            const constrained = wrong && check.mathMatched;
            const state = !target.op
                ? 'waiting'
                : constrained
                  ? 'constraint'
                  : wrong
                    ? 'wrong'
                    : check.matched
                      ? 'correct'
                      : 'editing';
            element.dataset.answerState = state;
            element.classList.toggle('ki-correct', check.matched);
            element.classList.toggle('ki-wrong', wrong && !constrained);
            element.classList.toggle('ki-constraint', constrained);
            set('.ki-equals', wrong && result && !check.mathMatched ? '≠' : '=');
            let status = '';
            let message;
            let actual = null;
            if (!target.op) {
                message = '숫자를 가져오는 중…';
            } else if (constrained) {
                status = '조건 확인';
                message = check.constraint;
            } else if (wrong) {
                status = adult ? '× 오답' : '다시 해봐!';
                if (!result) {
                    message =
                        target.op === 'log'
                            ? target.question?.form !== 'two-digit' &&
                              !['2', '3'].includes(digits[0])
                                ? '로그의 밑은 2 또는 3으로 골라요'
                                : '밑의 거듭제곱이 되는 진수를 골라요'
                            : target.op === 'tan'
                              ? '각도 칸은 2 또는 4를 골라요'
                              : ['sin', 'cos'].includes(target.op)
                                ? '각도 칸은 2, 3, 4 중에서 골라요'
                                : target.op === 'pow'
                                  ? '계산 범위를 넘었어요. 더 작은 지수를 골라요'
                                  : '계산할 수 없는 조합이에요';
                } else if (adult && result.kind === 'matrix') {
                    const expected = target.question.target.rows;
                    const count = result.rows.reduce(
                        (total, row, r) =>
                            total + row.filter((cell, c) => cell !== expected[r]?.[c]).length,
                        0,
                    );
                    actual = { ...result, compareRows: expected };
                    message = count + '개 성분이 달라요';
                } else if (adult) {
                    actual = result.text;
                    message = '목표와 달라요';
                } else {
                    actual = formatValue(result.value);
                    const gap = Math.abs(target.goal - result.value);
                    message =
                        result.value < target.goal
                            ? formatValue(gap) + ' 더 필요해요'
                            : formatValue(gap) + ' 더 많아요';
                }
            } else if (check.matched) {
                status = '✓ 정답';
                message = correct ? '출격할 수 있어요!' : evaluation?.reason || '출격 준비 중…';
            } else if (notice && performance.now() - noticeAt < 2600) {
                message = notice;
            } else {
                message = digits[0] === null ? '첫 번째 숫자를 골라봐!' : '빈칸을 한 개 더 채워봐!';
            }
            set('.ki-status', status);
            set('.ki-feedback-message', message);
            const actualNode = $('.ki-actual');
            const nextKey = actual === null ? '' : JSON.stringify(actual);
            if (nextKey !== actualKey) {
                actualKey = nextKey;
                actualNode.replaceChildren(...(actual === null ? [] : [mathPart(actual)]));
            }
            $('.ki-calculation').hidden = actual === null;
        }
        function available(number, replacing = selected) {
            const target = current();
            if (target.op === 'div' && replacing === 1 && number === '1') return false;
            const stock = target.inventory;
            return (
                (stock[number] || 0) >
                digits.reduce((used, n, i) => used + Number(i !== replacing && n === number), 0)
            );
        }
        function refresh() {
            if (destroyed) return;
            const target = current();
            const key = [target.goal, target.op, target.stage, target.question?.id].join('/');
            if (key !== goalKey) {
                goalKey = key;
                digits[0] = digits[1] = null;
                selected = 0;
                mistakes = 0;
                hintRequested = false;
                hintLevel = 0;
                hintUsed = false;
                holdDismissed = false;
                lastQualified = false;
                lastInteraction = performance.now();
                renderQuestion(target);
            }
            if (target.op && introStage !== target.stage) {
                introStage = target.stage;
                if (adult) showIntro(target);
            }
            if (performance.now() >= introUntil) intro.hidden = true;
            const progress = target.progress;
            if (lastPlayerLevel !== null && progress.level > lastPlayerLevel) showLevelUp(progress);
            lastPlayerLevel = progress.level;
            element.dataset.stage = String(target.stage);
            element.dataset.level = String(progress.level);
            element.dataset.op = target.op || '';
            element.dataset.form = target.question?.form ?? '';
            set('.ki-lv', 'Lv.' + progress.level);
            const stageName = '스테이지 ' + target.stage + ' · ' + K.stage(target.stage).name;
            set('.ki-level-name', stageName);
            $('.ki-level-name').title = stageName;
            set('.ki-xp-text', progress.stageLabel);
            const sample = target.sample?.args;
            const showDetailed = hintRequested || mistakes >= 2 || target.solved === 0;
            const showPartial =
                !showDetailed &&
                (target.solved < 2 || mistakes >= 1 || performance.now() - lastInteraction > 7000);
            $('.ki-xp-fill').style.width = progress.stageRatio * 100 + '%';
            for (const [i, digit] of digits.entries()) {
                const node = element.querySelector('[data-slot="' + i + '"]');
                if (!node) continue;
                if (node.textContent !== display(digit)) node.textContent = display(digit);
                node.classList.toggle('is-selected', selected === i);
                node.setAttribute('aria-pressed', String(selected === i));
                node.setAttribute(
                    'aria-label',
                    (i ? '두 번째' : '첫 번째') + ' 숫자 ' + (digit ?? '빈칸'),
                );
            }
            const formula = ast();
            const ready = !!formula;
            const check = checkAnswer(target, formula);
            const evaluation = ready ? options.preview(formula, {}, options.route()) : null;
            const correct = !!evaluation?.ok && evaluation.matched;
            const rawCorrect = check.matched;
            renderFeedback(target, check, evaluation, ready, correct);
            launch.disabled = !correct || awaiting || options.active?.() === false;
            launch.textContent = correct ? '출격 · ' + evaluation.actual + '명' : '출격';
            launch.setAttribute(
                'aria-label',
                correct
                    ? options.routeName(options.route()) + ' · ' + evaluation.actual + '명 출격'
                    : rawCorrect
                      ? evaluation?.reason || '출격 준비 중'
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
                keyNode.lastElementChild.textContent = count + (adult ? '개' : '장');
                if (!adult) keyNode.setAttribute('aria-label', n + ' · 보유 ' + count + '장');
                keyNode.disabled = !available(n, selected) || !target.op || awaiting;
                keyNode.classList.toggle('is-suggested', false);
            }
            let example = '';
            if (!adult) {
                const holding = !!target.op && !rawCorrect && hintLevel > 0 && !holdDismissed;
                options.onLearningHold?.(holding);
                const resume = $('[data-action="resume"]');
                resume.hidden = !holding;
                $('[data-action="voice"]').disabled = !Coach.canSpeak() || !target.op;
                resume.setAttribute('aria-label', '학습 도움을 닫고 전투 재개');
                const hintButton = $('[data-action="hint"]');
                hintButton.disabled = !target.op || rawCorrect;
                hintButton.textContent =
                    hintLevel === 0
                        ? '💡 힌트'
                        : hintLevel === 1
                          ? '그림 힌트'
                          : hintLevel === 2
                            ? '정답 보기'
                            : '다시 보기';
                let markup = '';
                let modelLabel = '';
                if (target.op) {
                    if (rawCorrect) {
                        modelLabel = '수량';
                        markup =
                            Coach.quantity(target.goal) ||
                            Coach.model(target.op, Number(digits[0]), Number(digits[1]));
                    } else if (ready && check.result) {
                        modelLabel = '비교';
                        markup = Coach.compare(check.result.value, target.goal);
                    }
                    if (!rawCorrect && sample && hintLevel >= 2) {
                        const a = sample[0].key;
                        const b = sample[1].key;
                        modelLabel = '그림';
                        markup =
                            Coach.model(target.op, Number(a), Number(b)) ||
                            Coach.quantity(target.goal);
                        if (hintLevel >= 3) {
                            markup = a + ' ' + K.symbol[target.op] + ' ' + b + ' = ' + target.goal;
                            const recommended = element.querySelector(
                                '[data-number="' + sample[selected].key + '"]',
                            );
                            recommended?.classList.add('is-suggested');
                        }
                    }
                    if (!markup && (target.solved < 3 || hintLevel > 0 || mistakes > 0)) {
                        modelLabel = '목표';
                        markup = Coach.quantity(target.goal) || Coach.guidance[target.op];
                    }
                    if (!markup) markup = Coach.guidance[target.op];
                }
                if (markup.startsWith('<svg') && modelLabel)
                    markup = '<span class="kc-guide-label">' + modelLabel + '</span>' + markup;
                if (lastHintMarkup !== markup) {
                    lastHintMarkup = markup;
                    hint.innerHTML = markup;
                }
                hint.hidden = !markup;
                element.dataset.hintLevel = String(hintLevel);
                element.dataset.learningHold = String(holding);
            } else if (sample && (showDetailed || showPartial)) {
                const a = sample[0].key,
                    b = sample[1].key;
                const symbol = K.symbol[target.op];
                if (showDetailed) {
                    example = adult
                        ? '① ' + a + ' → ② ' + b + ' 순서대로'
                        : a + ' ' + symbol + ' ' + b + ' = ' + target.goal;
                    if (!rawCorrect) {
                        const recommended = element.querySelector(
                            '[data-number="' + sample[selected].key + '"]',
                        );
                        recommended?.classList.add('is-suggested');
                    }
                } else {
                    example = adult
                        ? K.rule(target.op)
                        : '●'.repeat(Number(a)) + ' ' + symbol + ' ' + '●'.repeat(Number(b));
                }
            }
            if (adult) {
                if (example !== hint.textContent) hint.textContent = example;
                if (!example && target.question?.target.basisNote) {
                    example = '병종 기준 ' + target.goal + ' · ' + target.question.target.basisNote;
                    hint.textContent = example;
                }
                hint.hidden = !example;
            }
            const routes = K.routes(target.stage);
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
            const previous = digits[selected];
            digits[selected] = n;
            selected = selected === 0 && digits[1] === null ? 1 : selected;
            lastInteraction = performance.now();
            notice = '';
            const target = current();
            const formula = ast();
            const wrong = formula && !checkAnswer(target, formula).matched;
            if (wrong && previous !== n) {
                mistakes++;
                if (!adult && mistakes >= 2 && !holdDismissed) {
                    hintLevel = Math.max(1, hintLevel);
                    hintUsed = true;
                }
                // On a guided retry, direct attention to a remaining unmatched slot.
                // Manual slot selection itself is never overridden on a HUD refresh.
                const sample = target.sample?.args;
                if (
                    sample &&
                    (adult
                        ? hintRequested || mistakes >= 2 || target.solved === 0
                        : hintLevel >= 3) &&
                    digits[selected] === sample[selected].key
                ) {
                    const next = digits.findIndex((digit, i) => digit !== sample[i].key);
                    if (next >= 0) selected = next;
                }
            }
            refresh();
            if (adult && wrong && previous !== n && !reduced.matches) {
                $('.ki-equation').animate?.(
                    [
                        { transform: 'translateX(0)' },
                        { transform: 'translateX(-3px)' },
                        { transform: 'translateX(3px)' },
                        { transform: 'translateX(0)' },
                    ],
                    { duration: 160, easing: 'ease-out' },
                );
            }
            if (!adult && formula && previous !== n)
                Coach.speak($('.ki-feedback-message').textContent);
            options.onChange?.(formula);
        }
        function pickSlot(i) {
            selected = i;
            lastInteraction = performance.now();
            refresh();
        }
        async function deploy(route) {
            if (destroyed || awaiting || !ast() || !K.routes(current().stage).includes(route))
                return;
            const formula = ast();
            if (!options.preview(formula, {}, route).ok) return;
            const learningOutcome = hintUsed ? 'assisted' : mistakes ? 'retried' : 'independent';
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
                hintLevel = 0;
                hintUsed = false;
                holdDismissed = false;
                options.onSuccess?.(result, learningOutcome);
                notice = '✓ 잘했어! 다음 목표!';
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
            return K.routes(current().stage).includes(wanted) ? wanted : 'bridge';
        }
        function routeCue(route, visible) {
            cue.hidden = !visible || K.routes(current().stage).length === 1;
            if (!cue.hidden)
                for (const node of cue.children) {
                    node.hidden = !K.routes(current().stage).includes(node.dataset.route);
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
            if (K.routes(current().stage).length > 1) {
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
            else if (!adult && node.dataset.action === 'voice') {
                const target = current();
                Coach.speak(
                    checkAnswer(target, ast()).matched
                        ? '잘했어! 출격할 수 있어.'
                        : Coach.guidance[target.op] +
                              ' 목표는 ' +
                              target.goal +
                              '이야. ' +
                              $('.ki-feedback-message').textContent,
                );
            } else if (!adult && node.dataset.action === 'resume') {
                holdDismissed = true;
                hintLevel = 0;
                Coach.stopVoice();
                refresh();
            } else if (node.dataset.action === 'hint') {
                if (!adult) {
                    hintLevel = Math.min(3, hintLevel + 1);
                    hintUsed = true;
                    holdDismissed = false;
                    const target = current();
                    if (hintLevel === 3 && target.sample) {
                        const next = digits.findIndex(
                            (digit, i) => digit !== target.sample.args[i].key,
                        );
                        if (next >= 0) selected = next;
                    }
                    Coach.speak(
                        hintLevel === 3 && target.sample
                            ? target.sample.args[0].key +
                                  ' ' +
                                  { add: '더하기', sub: '빼기', mul: '곱하기', div: '나누기' }[
                                      target.op
                                  ] +
                                  ' ' +
                                  target.sample.args[1].key +
                                  '는 ' +
                                  target.goal
                            : Coach.guidance[target.op],
                    );
                    refresh();
                    return;
                }
                hintRequested = true;
                const target = current();
                const sample = target.sample?.args;
                if (sample && !checkAnswer(target, ast()).matched) {
                    const next = digits.findIndex((digit, i) => digit !== sample[i].key);
                    if (next >= 0) selected = next;
                }
                showIntro(target);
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
                if (!adult) {
                    Coach.stopVoice();
                    options.onLearningHold?.(false);
                }
                element.removeEventListener('click', onClick);
                cue.remove();
                intro.remove();
                element.replaceChildren();
                element.classList.remove(
                    'kids-editor',
                    'adult-editor',
                    'ki-correct',
                    'ki-wrong',
                    'ki-constraint',
                );
                delete element.dataset.answerState;
                delete element.dataset.resultKind;
                delete element.dataset.form;
                delete element.dataset.hintLevel;
                delete element.dataset.learningHold;
            },
        };
    }
    return Object.freeze({ mount });
})();
