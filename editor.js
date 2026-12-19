(() => {
    'use strict';
    const escapeHtml = (value) =>
        String(value ?? '').replace(
            /[&<>"']/g,
            (char) =>
                ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
        );
    function decimalText(value) {
        if (!Number.isFinite(value)) return '—';
        const rounded = Number(value.toPrecision(9));
        if (!Number.isInteger(value) && Number.isInteger(rounded)) return String(value);
        return rounded.toLocaleString('ko-KR', { maximumSignificantDigits: 9 });
    }
    function resultText(result) {
        const text = decimalText(result.value);
        return result.exact &&
            Number.isSafeInteger(result.value) &&
            !MathCore.matches(result, result.value)
            ? '≈ ' + text
            : text;
    }
    const branch = (path, index) => (path === '' ? String(index) : path + '.' + index);
    function subtree(root, path) {
        if (!path) return root;
        return path.split('.').reduce((node, index) => node?.args?.[Number(index)], root);
    }
    function replace(root, path, next) {
        if (!path) return next;
        const indices = path.split('.').map(Number);
        const index = indices.shift();
        const args = root.args.slice();
        args[index] = replace(args[index], indices.join('.'), next);
        return { ...root, args };
    }
    function nextHole(node, path = '') {
        if (!node) return path;
        if (node.type === 'op') {
            for (let i = 0; i < node.args.length; i++) {
                const hole = nextHole(node.args[i], branch(path, i));
                if (hole !== null) return hole;
            }
        }
        return null;
    }
    // Completed expressions stay on the workbench. A bare number key edits
    // the rightmost number rather than silently shelving the entire expression.
    function lastNumberPath(node, path = '') {
        if (node?.type === 'num') return path;
        if (node?.type !== 'op') return null;
        for (let i = node.args.length - 1; i >= 0; i--) {
            const found = lastNumberPath(node.args[i], branch(path, i));
            if (found !== null) return found;
        }
        return null;
    }
    // Drop unfinished trailing operators when explicitly shelving an expression.
    // The shelf never contains a dangling hole or a lone number.
    function completedForBank(node) {
        if (node?.type === 'num') return node;
        if (node?.type !== 'op' || !Array.isArray(node.args)) return null;
        const left = completedForBank(node.args[0]);
        const right = completedForBank(node.args[1]);
        if (!left) return right;
        if (!right) return left;
        return { ...node, args: [left, right] };
    }
    function sumCosts(nodes) {
        const used = {};
        for (const node of nodes) {
            if (!node) continue;
            for (const [key, amount] of Object.entries(MathCore.cost(node)))
                used[key] = (used[key] || 0) + amount;
        }
        return used;
    }
    function fresh() {
        return { root: null, stored: [], selected: null, answer: '' };
    }

    const iconPaths = Object.freeze({
        new: '<path d="M4 4h16v11H4zM8 18h8M12 15v3M12 7v5m-3-2h6"/>',
        undo: '<path d="M8 6 3 11l5 5M3 11h10a5 5 0 0 1 0 10"/>',
        clear: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5"/>',
        research: '<path d="M9 3h6m-5 0v7L5 18a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-8V3M8 14h8"/>',
        hint: '<path d="M9 18h6M10 21h4M8 14a6 6 0 1 1 8 0c-1 1-1 2-1 3H9c0-1 0-2-1-3z"/>',
        hold: '<path d="M4 15h5l2 3h2l2-3h5v6H4zM12 3v10m-4-4 4 4 4-4"/>',
        release: '<path d="M4 12h15m-6-6 6 6-6 6M4 5v14"/>',
        remove: '<path d="m6 6 12 12M18 6 6 18"/>',
        split: '<path d="M5 4v5c0 3 3 3 7 3h3m-3-4 4 4-4 4M5 20v-5c0-3 3-3 7-3"/>',
        cancelEdit: '<path d="m5 12 4 4L19 6"/>',
    });
    function toolIcon(name, label) {
        return (
            '<svg class="ne-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
            iconPaths[name] +
            '</svg><span class="ne-tool-label">' +
            escapeHtml(label) +
            '</span>'
        );
    }

    // Pure presentation pieces used by the match and the passive title workbench.
    function keyFace(key, isOp) {
        return '<b>' + escapeHtml(isOp ? MathCore.ops[key].symbol : key) + '</b><small></small>';
    }
    function heldFace(order, count) {
        return (
            toolIcon('release', Battle.types[order.unitType].name + ' ' + count) +
            '<small class="ne-slot-hint">단독 출격</small>'
        );
    }
    function createSnapCue(className = 'ne-flick-cue') {
        const cue = document.createElement('div');
        cue.className = 'ne-snap-view ' + className;
        cue.hidden = true;
        cue.setAttribute('aria-hidden', 'true');
        cue.innerHTML =
            '<span data-flick="hold" hidden>↑ 조합 준비<small>등호 0개</small></span>' +
            '<span data-flick="upper">← 상단</span>' +
            '<span data-flick="bridge">중앙</span>' +
            '<span data-flick="supply">하단 →</span>';
        return cue;
    }
    function paintSnapCue(cue, { prepare, canHold, canLaunch, held, selected }) {
        cue.dataset.prepare = String(prepare);
        for (const child of cue.children) {
            const isHold = child.dataset.flick === 'hold';
            const ready = isHold ? canHold : !prepare || canLaunch;
            if (isHold) {
                child.hidden = !prepare;
                const label = ready ? '등호 0개' : held ? '대기 중' : '준비 불가';
                if (child.lastElementChild.textContent !== label)
                    child.lastElementChild.textContent = label;
            }
            child.dataset.ready = String(ready);
            child.classList.toggle('selected', child.dataset.flick === selected);
        }
    }

    function mount(element, options) {
        let state = fresh();
        let history = [];
        let awaitingHost = false,
            destroyed = false;
        let notice = '';
        let lastPortrait = '';
        let lastPayable = null;
        let lastExact = false;
        let lastTier = null;
        let research = null;
        let dispatchDraft = null;
        let researchPrompt = '';
        let selectedType = options.freeUnits ? 'archer' : null;
        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
        const haptic = (ms) => {
            if (!reducedMotion.matches && typeof navigator.vibrate === 'function')
                navigator.vibrate(ms);
        };
        const cache = new Map();
        const M = globalThis.MathCore;
        const answering = () => !!options.answerQuestion && !research;
        const fixedOperator = options.formulaMode?.operator ?? null;
        const digits = options.formulaMode?.digits ?? M.numbers;
        const emptyPair = fixedOperator ? M.op(fixedOperator, null, null) : null;
        const clearTitle = fixedOperator
            ? '두 숫자 칸을 모두 비워요.'
            : '지금 식과 보관한 식을 모두 지우고 블록을 돌려받아요.';
        const clearLabel = fixedOperator
            ? '두 숫자 칸 모두 지우기'
            : '모두 지우기, 지금 식과 보관한 식을 지우고 블록 반환';
        const dispatchHelp = options.freeUnits
            ? '탭: 중앙 · 좌우: 상단/하단 · 위로: 조합 준비 (Shift+Enter)'
            : '탭: 중앙 출격 · 좌우 밀기: 상단/하단 (Enter: 중앙)';
        const selectionHelp = '누른 채 위아래로 밀어 선택 · 제자리로 돌아오면 취소 · 비용 없음';
        element.classList.add('numori-editor');
        element.classList.toggle('ne-compact', Boolean(options.freeUnits));
        element.classList.toggle('ne-fixed-formula', Boolean(fixedOperator));
        element.innerHTML = `
      <div class="ne-score">
        <div class="ne-sheet" role="group" aria-label="수식과 목표">
          <div class="ne-expression"></div>
          <section id="targetHint" class="ne-inline-hint" hidden aria-label="식 힌트">
            <div class="ne-hint-copy">
              <span class="ne-hint-label">풀이 예시</span>
              <p id="hintClue" aria-live="polite" aria-atomic="true"></p>
            </div>
            <button type="button" data-act="hintReveal" aria-describedby="hintClue">풀이 보기</button>
            <button type="button" data-act="hintClose" aria-label="힌트 닫기" aria-describedby="hintClue">닫기</button>
          </section>
          <div class="ne-rhs"><span class="ne-equals" aria-hidden="true">=</span><span class="ne-actual" hidden><strong class="ne-result"></strong><span class="ne-not-equal" aria-hidden="true">≠</span></span><span class="ne-goal-cell"><small>목표</small><strong class="ne-goal"></strong></span><span class="ne-correct-mark" aria-label="정답" hidden>✓</span></div>
        </div>
        <div class="ne-feedback"><div class="ne-status"><div class="ne-rule"></div><div class="ne-delta" role="status" aria-live="polite" aria-atomic="true"></div><div class="ne-notice" role="status"></div><div class="ne-reference" hidden></div></div>
          <button type="button" class="ne-unit" data-action="choose-unit" aria-expanded="false" hidden><canvas width="72" height="72" aria-hidden="true"></canvas><div><b class="ne-unit-name"></b><span class="ne-unit-reason"></span></div></button>
          <span class="ne-research-title" hidden></span><span class="ne-combo" role="status"></span>
        </div>
      </div>
      <div class="ne-work">
        <div class="ne-kicker"><span>식</span><div class="ne-toolbar"><button type="button" data-action="new" title="현재 수식을 보관하고 새 식을 시작합니다. 숫자 한 개는 보관할 수 없어요." aria-label="식 담기, 현재 수식을 보관하고 새 식 시작"${fixedOperator ? ' hidden' : ''}>${toolIcon('new', '담기')}</button><button type="button" data-action="undo" aria-label="실행 취소" aria-keyshortcuts="Backspace Control+Z" title="마지막 식 편집을 실행 취소해요. (Backspace / Ctrl+Z)">${toolIcon('undo', '되돌리기')}</button><button type="button" data-action="clear" title="${clearTitle}" aria-label="${clearLabel}">${toolIcon('clear', '지우기')}</button><button type="button" id="researchOpen" data-action="research" aria-expanded="false" aria-label="연구" title="연구 · 누른 채 위아래로 밀어 병종 선택" hidden>${toolIcon('research', '연구')}</button><button type="button" class="ne-hint" data-act="hint" aria-label="식 힌트" aria-controls="targetHint" aria-expanded="false" title="식 힌트">${toolIcon('hint', '힌트')}</button></div></div>
      </div>
      <div class="ne-keyboard"><div class="ne-palette">
        <div class="ne-section"><div class="ne-heading"><span class="ne-group">숫자 블록</span></div><div class="ne-numbers" role="group" aria-label="숫자 블록"></div></div>
        <div class="ne-section"${fixedOperator ? ' hidden' : ''}><div class="ne-heading"><span class="ne-group">연산 블록</span></div><div class="ne-operators ne-basic-operators" role="group" aria-label="연산 블록"></div></div>
      </div>
      <div class="ne-deploy"><button type="button" data-action="produce" class="ne-produce" title="${dispatchHelp}" aria-describedby="numori-dispatch-help" aria-keyshortcuts="Enter"><b class="ne-produce-arrow" aria-hidden="true">↑</b><span class="ne-produce-label">출격</span><small class="ne-produce-detail"></small><span class="ne-equals-charge" hidden><span class="ne-equals-label"></span><span class="ne-equals-track" aria-hidden="true"><i></i></span></span></button><span id="numori-dispatch-help" hidden>${dispatchHelp}</span></div></div>
      <div class="ne-foot" hidden><div class="ne-context"></div><div class="ne-shelf" role="group" aria-label="보관한 식"></div><div class="ne-hold-actions" role="group" aria-label="출격 대기 슬롯">${options.freeUnits ? '' : `<button type="button" data-action="hold" class="ne-hold">${toolIcon('hold', '병력 준비')}</button>`}<div class="ne-queue"></div></div><div class="ne-actions"></div></div>`;
        const find = (selector) => element.querySelector(selector);
        const hintPanel = find('#targetHint'),
            hintTrigger = find('.ne-hint'),
            hintClue = find('#hintClue'),
            hintReveal = find('[data-act="hintReveal"]'),
            hintClose = find('[data-act="hintClose"]'),
            expression = find('.ne-expression');
        function closeHint() {
            if (hintPanel.hidden) return;
            hintTrigger.setAttribute('aria-expanded', 'false');
            if (hintPanel.contains(document.activeElement))
                hintTrigger.focus({ preventScroll: true });
            hintPanel.hidden = true;
            expression.hidden = false;
        }
        function showHint(message, { canReveal, solution, focus }) {
            expression.hidden = true;
            hintPanel.dataset.state = solution ? 'solution' : 'clue';
            hintPanel.hidden = false;
            hintClue.textContent = message;
            hintReveal.hidden = !canReveal;
            hintClose.hidden = canReveal;
            hintTrigger.setAttribute('aria-expanded', 'true');
            if (focus) (canReveal ? hintReveal : hintClose).focus({ preventScroll: true });
        }
        // The strategy queue is a contextual solo-release control, not a prepare button.
        if (options.freeUnits) find('.ne-toolbar').append(find('.ne-hold-actions'));
        const write = (selector, html) => {
            if (cache.get(selector) === html) return;
            cache.set(selector, html);
            find(selector).innerHTML = html;
        };
        const rootPath = () => state.selected ?? nextHole(state.root);
        const dispatchState = () => dispatchDraft?.state ?? state;
        const reservations = () => {
            const draft = dispatchState();
            return sumCosts([draft.root, ...draft.stored]);
        };
        const otherCosts = () => sumCosts(dispatchState().stored);
        const dispatchRoute = () => options.selectedRoute?.() ?? 'bridge';
        const routeName = (route) =>
            options.routeName?.(route) ??
            { upper: '상단 우회로', bridge: '중앙 다리', supply: '하단 거인 전선' }[route] ??
            '중앙 다리';
        const snapshot = () => {
            history.push({ ...state, stored: state.stored.slice() });
            if (history.length > 80) history.shift();
            notice = '';
        };
        const hint = (text) => {
            notice = text;
            render();
        };
        function setNode(path, node) {
            state.root = replace(state.root, path, node);
            state.selected = nextHole(state.root);
        }
        function canPay(nodeList, deferredKey = null) {
            const counts = options.inventory() || {};
            if (nodeList.some((node) => node && !Object.keys(M.cost(node)).length)) return false;
            if (research?.mode === 'challenge') return true;
            return Object.entries(sumCosts(nodeList)).every(
                ([key, amount]) => key === deferredKey || amount <= (counts[key] || 0),
            );
        }
        function putNumber(key) {
            if (answering()) {
                if (!options.answerQuestion()) return;
                snapshot();
                // Free goals can have three digits; fixed pairs have at most two.
                const places = fixedOperator ? 2 : String(Economy.maxReadableGoal).length;
                state.answer =
                    (state.answer.length === places || state.answer === '0' ? '' : state.answer) +
                    key;
                render();
                return;
            }
            if (!digits.includes(key) || research?.question.blockedDigits?.includes(key)) return;
            const draft = state.root ?? emptyPair;
            const path = state.selected ?? nextHole(draft) ?? lastNumberPath(draft) ?? '';
            const updated = replace(draft, path, M.num(key));
            // The fixed operator is paid at dispatch. Missing it should not prevent
            // players from filling in the two number slots while they wait for stock.
            if (!canPay([updated, ...state.stored], fixedOperator)) {
                hint('사용할 수 있는 숫자 블록이 부족해요.');
                return;
            }
            snapshot();
            state.root = updated;
            state.selected = nextHole(updated);
            render();
        }
        function putOperator(id) {
            if (fixedOperator || answering()) return;
            const path = rootPath() ?? '';
            const old = subtree(state.root, path);
            const swapping = state.selected !== null && old?.type === 'op';
            const args = swapping ? old.args : [old, null];
            const updated = replace(state.root, path, M.op(id, ...args));
            if (!canPay([updated, ...state.stored])) {
                hint('사용할 수 있는 연산 블록이 부족해요.');
                return;
            }
            snapshot();
            state.root = updated;
            state.selected = nextHole(updated);
            render();
        }
        function takeStored(i) {
            if (fixedOperator) return;
            const path = rootPath() ?? lastNumberPath(state.root) ?? '';
            const selected = state.stored[i];
            if (!selected) return;
            const bank = state.stored.slice();
            bank.splice(i, 1);
            const updated = replace(state.root, path, selected);
            if (!canPay([updated, ...bank])) {
                hint('사용할 수 있는 블록이 부족해요.');
                return;
            }
            snapshot();
            state.root = updated;
            state.stored = bank;
            state.selected = nextHole(updated);
            render();
        }
        function unitName(preview) {
            return globalThis.Battle?.allTypes?.[preview?.unitType]?.name || '병력';
        }
        function summonReceipt(outcome) {
            if (outcome.combination) return '특수 병력 조합 중 · ' + routeName(outcome.route);
            if (answering())
                return `✓ 정답 ${outcome.target} · ${unitName(outcome)} ${outcome.actual}마리 출격`;
            const multiplier =
                options.troopMultiplier?.() ?? globalThis.Economy?.config?.troopMultiplier ?? 3;
            const bonus = outcome.matched
                ? ` · 목표 ${decimalText(outcome.target)} 달성 (${multiplier}배)`
                : '';
            return `${routeName(outcome.route)} · ${unitName(outcome)} ${decimalText(outcome.actual)}마리 출격${bonus}`;
        }
        async function action(name, directRoute = null, chosenType = selectedType) {
            if (name === 'research') {
                researchAction(name);
                return;
            }
            if (name === 'produce' && !research && find('.ne-produce').dataset.mode === 'select')
                return;
            if (research?.mode === 'challenge') {
                if (research.busy || research.remainingMs <= 0 || options.active?.() === false)
                    return;
                if (name === 'produce') {
                    researchAction(name);
                    return;
                }
                if (name === 'hold' || name === 'release-all' || name.startsWith('release-'))
                    return;
            }
            if (
                name === 'produce' ||
                name === 'hold' ||
                name === 'release-all' ||
                name.startsWith('release-')
            ) {
                const route = directRoute ?? dispatchRoute();
                const allReleasing = name === 'release-all';
                const releasing = name.startsWith('release-');
                const draft = answering() ? options.answerQuestion() : state.root;
                if (!releasing && !allReleasing) {
                    if (!draft) return;
                    // Only submission grades the answer. Gestures and previews reveal no digits.
                    if (answering() && state.answer !== String(options.targetGoal())) {
                        const wrong = state.answer;
                        state = fresh();
                        history = [];
                        hint(wrong + ' ✗ 다시 풀어봐요');
                        inputEffect(false);
                        return;
                    }
                }
                const fn = allReleasing
                    ? () => options.releaseAll(route)
                    : releasing
                      ? () => options.release(Number(name.slice(8)), route)
                      : name === 'hold'
                        ? () => options.hold(draft, otherCosts(), chosenType)
                        : () => options.produce(draft, otherCosts(), route, chosenType);
                let outcome = fn();
                if (outcome && typeof outcome.then === 'function') {
                    awaitingHost = true;
                    element.setAttribute('aria-busy', 'true');
                    render();
                    try {
                        outcome = await outcome;
                    } catch {
                        outcome = { ok: false, reason: '상대와 연결을 확인하세요.' };
                    } finally {
                        awaitingHost = false;
                        if (!destroyed) element.removeAttribute('aria-busy');
                    }
                    if (destroyed) return;
                }
                if (!outcome?.ok) {
                    hint(outcome?.reason || outcome?.error || '지금은 출격할 수 없어요.');
                    return;
                }
                if (!releasing && !allReleasing && options.freeUnits) selectedType = chosenType;
                if (name !== 'hold') {
                    haptic(outcome.matched ? 25 : 16);
                    if (!reducedMotion.matches) {
                        const surface = find('.ne-produce');
                        surface?.animate(
                            [
                                { transform: 'scale(1)' },
                                { transform: 'scale(0.96)' },
                                { transform: 'scale(1.025)' },
                                { transform: 'scale(1)' },
                            ],
                            { duration: 300, easing: 'ease-out' },
                        );
                    }
                }
                if (!releasing && !allReleasing) {
                    const bank = state.stored.slice();
                    state = { ...fresh(), stored: bank };
                    history = [];
                }
                notice =
                    name === 'hold'
                        ? (options.freeUnits ? '조합 준비 완료 · ' : '병력 준비 완료 · ') +
                          (outcome.slot + 1) +
                          '번 슬롯 · ' +
                          outcome.prepared +
                          '마리'
                        : (allReleasing
                              ? routeName(outcome.route) +
                                ' · ' +
                                outcome.waves
                                    .map(
                                        (wave) =>
                                            unitName(wave) +
                                            ' ' +
                                            decimalText(wave.actual) +
                                            '마리',
                                    )
                                    .join(' + ') +
                                ' 함께 출격'
                              : summonReceipt(outcome)) +
                          (outcome.elite ? ' · 정예!' : '') +
                          (outcome.overclock ? ' · 오버클럭!' : '');
            } else if (name === 'answer-backspace') {
                if (!answering() || !state.answer) return;
                snapshot();
                state.answer = state.answer.slice(0, -1);
            } else if (name === 'undo') {
                if (!history.length) return;
                state = history.pop();
                notice = '';
            } else if (name === 'new') {
                if (fixedOperator) return;
                const saved = completedForBank(state.root);
                if (!saved || saved.type !== 'op' || !M.evaluate(saved).ok) return;
                snapshot();
                state = { ...fresh(), stored: [...state.stored, saved] };
            } else if (name === 'clear') {
                snapshot();
                state = fresh();
            } else if (name === 'cancelEdit') {
                state.selected = nextHole(state.root);
            } else if (name === 'remove' || name === 'split') {
                if (fixedOperator) return;
                const path = state.selected ?? '';
                const node = subtree(state.root, path);
                if (!node) return;
                snapshot();
                if (name === 'split' && node.type === 'op') {
                    // Completed compound ingredients remain available as independent blocks.
                    state.stored = [...state.stored, ...node.args.filter((n) => n?.type === 'op')];
                }
                setNode(path, null);
            }
            render();
        }
        function tile(node, path = '', hint = '입력') {
            const selected = path === state.selected;
            const token = (text, kind = '') =>
                `<button type="button" data-path="${path}" class="ne-token ${kind}${selected ? ' is-selected' : ''}" aria-pressed="${selected}" title="${escapeHtml(hint)}">${escapeHtml(text)}</button>`;
            if (!node) return token('□', 'ne-hole');
            if (node.type === 'num') return token(node.key, 'ne-number');
            const op = M.ops[node.id];
            const child = (i, label) => tile(node.args[i], branch(path, i), label || op.name);
            const sign = (text) => token(text, 'ne-op');
            const arg = (i) => {
                const n = node.args[i],
                    html = child(i);
                if (n?.type !== 'op') return html;
                const inner = M.ops[n.id].precedence;
                return inner < op.precedence || (inner === op.precedence && i === 1)
                    ? '(' + html + ')'
                    : html;
            };
            if (node.id === 'div')
                return `<span class="ne-frac"><span>${child(0, '분자')}</span><button type="button" data-path="${path}" class="ne-bar${selected ? ' is-selected' : ''}" aria-label="나눗셈 교체"></button><span>${child(1, '분모')}</span></span>`;
            return `${arg(0)}${sign(op.symbol)}${arg(1)}`;
        }
        function fixedExpression() {
            const draft = state.root ?? emptyPair;
            const selected = state.selected ?? nextHole(draft);
            const operator = M.ops[fixedOperator];
            const stock = options.inventory()?.[fixedOperator] ?? 0;
            const missing = !research && stock === 0;
            const title = operator.name + (missing ? ' · 보유 0개' : '');
            const symbol = `<span class="ne-fixed-symbol" title="${escapeHtml(title)}" aria-label="${escapeHtml(title)}"><b>${escapeHtml(operator.symbol)}</b>${missing ? '<small>0개</small>' : ''}</span>`;
            return draft.args
                .map((node, index) => {
                    const path = String(index);
                    const active = selected === path;
                    const label =
                        (index === 0 ? '첫 번째 숫자' : '두 번째 숫자') +
                        ': ' +
                        (node?.key ?? '빈칸');
                    return `<button type="button" data-path="${path}" class="ne-token ne-fixed-slot ${node ? 'ne-number' : 'ne-hole'}${active ? ' is-selected' : ''}" aria-pressed="${active}" aria-label="${escapeHtml(label)}">${node ? escapeHtml(node.key) : '□'}</button>`;
                })
                .join(symbol);
        }
        function syncResearchDraft(view) {
            const key = view?.mode === 'challenge' ? view.attempt + ':' + view.correct : '';
            const advanced =
                !!key && researchPrompt.startsWith(view.attempt + ':') && key !== researchPrompt;
            if (key && key !== researchPrompt) {
                if (!dispatchDraft) dispatchDraft = { state, history, notice };
                state = fresh();
                history = [];
                notice = '';
            } else if (!key && dispatchDraft) {
                ({ state, history, notice } = dispatchDraft);
                dispatchDraft = null;
            }
            researchPrompt = key;
            return advanced;
        }
        function researchAction(name) {
            if (awaitingHost || options.active?.() === false || research?.busy) return;
            if (name === 'research') {
                if (research) options.onResearchAction?.('cancel');
                return;
            }
            if (
                research?.mode === 'challenge' &&
                research.remainingMs > 0 &&
                name === 'produce' &&
                state.root &&
                M.evaluate(state.root).ok
            ) {
                options.onResearchAction?.('submit', {
                    attempt: research.attempt,
                    index: research.correct,
                    ast: state.root,
                });
            }
        }
        function researchFeedback(message, success) {
            render();
            notice = message;
            render();
            inputEffect(success);
        }
        function inputEffect(success) {
            haptic(success ? 16 : 30);
            if (reducedMotion.matches) return;
            find('.ne-expression').animate(
                success
                    ? [
                          { transform: 'scale(1)' },
                          { transform: 'scale(1.035)' },
                          { transform: 'scale(1)' },
                      ]
                    : [
                          { transform: 'translateX(0)' },
                          { transform: 'translateX(-4px)' },
                          { transform: 'translateX(4px)' },
                          { transform: 'translateX(0)' },
                      ],
                { duration: 180, easing: 'ease-out' },
            );
        }
        function renderEquation(result, target) {
            const hasTarget = Number.isSafeInteger(target);
            const complete = !!result?.ok;
            const matched = hasTarget && M.matches(result, target);
            find('.ne-sheet').dataset.equation = matched
                ? 'exact'
                : complete && hasTarget
                  ? 'mismatch'
                  : 'editing';
            find('.ne-rhs').hidden = false;
            find('.ne-actual').hidden = !complete || matched;
            find('.ne-not-equal').hidden = !hasTarget;
            find('.ne-correct-mark').hidden = !matched;
            const goal = answering() ? state.answer || '?' : hasTarget ? decimalText(target) : '—';
            const label = answering() ? '답' : '목표';
            write('.ne-goal-cell small', label);
            write('.ne-goal', escapeHtml(goal));
            write('.ne-result', complete ? escapeHtml(resultText(result)) : '—');
            const actual = complete ? resultText(result) : '—';
            find('.ne-result').title = actual;
            find('.ne-result').setAttribute('aria-label', '계산 결과 ' + actual);
            find('.ne-goal').setAttribute('aria-label', label + ' ' + goal);
        }
        function renderReference(result, solution) {
            const reference = find('.ne-reference');
            if (!solution) {
                reference.hidden = true;
                write('.ne-reference', '');
                reference.removeAttribute('title');
                return;
            }
            const count = (cost) => Object.values(cost).reduce((sum, n) => sum + n, 0);
            const saving = count(result.cost) - count(M.cost(solution));
            const formula = M.format(solution);
            const copy = '추천 ' + formula + (saving > 0 ? ' · ' + saving + '개 절약' : '');
            write('.ne-reference', escapeHtml(copy));
            reference.title =
                '추천 풀이: ' + formula + (saving > 0 ? ' · 블록 ' + saving + '개 절약' : '');
            reference.hidden = false;
        }
        function renderDraft(result, heldCount, valid, blocked = false) {
            const bankCandidate = completedForBank(state.root);
            find('[data-action="new"]').disabled =
                blocked ||
                !bankCandidate ||
                bankCandidate.type !== 'op' ||
                !M.evaluate(bankCandidate).ok;
            find('[data-action="undo"]').disabled = blocked || !history.length;
            find('[data-action="clear"]').disabled =
                blocked || (!state.answer && !state.root && !state.stored.length);
            write(
                '.ne-expression',
                answering()
                    ? escapeHtml(
                          options.answerQuestion() ? M.format(options.answerQuestion()) : '—',
                      )
                    : fixedOperator
                      ? fixedExpression()
                      : state.root
                        ? tile(state.root)
                        : '<span class="ne-placeholder" aria-label="숫자 선택">□</span>',
            );
            const selected = state.selected !== null && subtree(state.root, state.selected);
            const incompleteAt = nextHole(state.root);
            let prompt = '';
            if (!fixedOperator) {
                if (selected) prompt = '교체할 블록을 선택하세요';
                else if (state.root && incompleteAt !== null) prompt = '숫자 블록을 선택하세요';
            }
            write('.ne-context', prompt);
            const toolButton = (key, label) =>
                `<button type="button" data-action="${key}" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}">${toolIcon(key, label)}</button>`;
            write(
                '.ne-actions',
                !fixedOperator && selected
                    ? toolButton('remove', '제거') +
                          (selected.type === 'op' ? toolButton('split', '분해') : '') +
                          toolButton('cancelEdit', '완료')
                    : '',
            );
            const shelf = state.stored
                .map((n, i) => {
                    const formula = M.format(n);
                    const outcome = M.evaluate(n);
                    const value = outcome.ok ? resultText(outcome) : '□';
                    return `<button type="button" class="ne-bank" data-stored="${i}" title="${escapeHtml(formula + ' = ' + value + ' · 눌러서 삽입')}" aria-label="${escapeHtml('보관식 ' + formula + ', 결과 ' + value + ', 현재 식에 삽입')}"><span class="ne-bank-formula">${escapeHtml(formula)}</span><small class="ne-bank-value">= ${escapeHtml(value)}</small></button>`;
                })
                .join('');
            write('.ne-shelf', shelf ? '<span class="ne-bank-label">보관식</span>' + shelf : '');
            const editing = find('.ne-actions').childElementCount > 0;
            find('.ne-foot').hidden = options.freeUnits
                ? !(shelf || editing)
                : !(prompt || shelf || heldCount || valid || editing);
            for (const button of element.querySelectorAll(
                '.ne-expression button, .ne-shelf button, .ne-actions button',
            )) {
                button.disabled = blocked;
            }
        }
        function updateKeys(
            selector,
            keys,
            isOp,
            inventory,
            used,
            free = false,
            blocked = false,
            editTools = [],
        ) {
            const attr = isOp ? 'op' : 'number';
            const markup = keys
                .map(
                    (key) =>
                        `<button type="button" class="ne-key" data-${attr}="${key}">${keyFace(key, isOp)}</button>`,
                )
                .join('');
            const controls = editTools
                .map(
                    ([key, title]) =>
                        `<button type="button" class="ne-key ne-expression-edit" data-edit-tool="${key}" aria-label="${title}" title="${title}">${toolIcon(key, title)}</button>`,
                )
                .join('');
            write(selector, markup + controls);
            for (const keyButton of find(selector).children) {
                const key = keyButton.dataset[attr];
                if (!key) {
                    keyButton.disabled = blocked || editTool(keyButton.dataset.editTool).disabled;
                    continue;
                }
                const locked = !isOp && (research?.question.blockedDigits?.includes(key) ?? false);
                const available = Math.max(0, (inventory[key] || 0) - (used[key] || 0));
                const title = locked
                    ? `숫자 ${key} · 이번 연구 문제에서 잠김`
                    : free
                      ? `${isOp ? M.ops[key].name : '숫자 ' + key} · 연구용 블록`
                      : `${isOp ? M.ops[key].name : key} · 보유 ${inventory[key] || 0} · 예약 ${used[key] || 0}${isOp ? '\n' + M.ops[key].help + ' ' + M.ops[key].example : ''}`;
                const shortcut = isOp ? { add: '+', sub: '-', mul: '*', div: '/' }[key] : key;
                if (locked) keyButton.removeAttribute('aria-keyshortcuts');
                else if (keyButton.getAttribute('aria-keyshortcuts') !== shortcut)
                    keyButton.setAttribute('aria-keyshortcuts', shortcut);
                const unavailable = !isOp && !digits.includes(key);
                keyButton.toggleAttribute('data-research-locked', locked);
                keyButton.disabled = blocked || unavailable || locked || (!free && available === 0);
                if (title !== keyButton.title) {
                    keyButton.title = title;
                    keyButton.lastElementChild.textContent = locked
                        ? '잠금'
                        : free || unavailable
                          ? ''
                          : String(available);
                    keyButton.setAttribute(
                        'aria-label',
                        unavailable
                            ? '숫자 ' + key + ' · 이 모드에서 사용 불가'
                            : free
                              ? title
                              : `${isOp ? M.ops[key].name : '숫자 ' + key}, 사용 가능 ${available}개`,
                    );
                }
            }
        }
        function editTool(key) {
            return find(
                key === 'hint' ? '.ne-toolbar .ne-hint' : '.ne-toolbar [data-action="' + key + '"]',
            );
        }
        function renderKeypad(inventory, used, free = false, blocked = false) {
            if (answering()) {
                const digits = M.numbers
                    .map(
                        (key) =>
                            `<button type="button" class="ne-key" data-number="${key}" aria-keyshortcuts="${key}"><b>${key}</b></button>`,
                    )
                    .join('');
                write(
                    '.ne-numbers',
                    digits +
                        '<button type="button" class="ne-key ne-answer-edit" data-action="clear" aria-label="답 전체 지우기" title="답 전체 지우기"><b aria-hidden="true">×</b></button>' +
                        '<button type="button" class="ne-key" data-number="0" aria-keyshortcuts="0"><b>0</b></button>' +
                        '<button type="button" class="ne-key ne-answer-edit" data-action="answer-backspace" aria-label="마지막 숫자 지우기" title="마지막 숫자 지우기"><b aria-hidden="true">⌫</b></button>',
                );
                for (const button of find('.ne-numbers').children)
                    button.disabled =
                        blocked || (!state.answer && button.matches('.ne-answer-edit'));
                return;
            }
            const editTools =
                !research && options.freeUnits
                    ? [
                          ['clear', '지우기'],
                          fixedOperator ? ['hint', '힌트'] : ['new', '담기'],
                          ['undo', '되돌리기'],
                      ]
                    : [];
            updateKeys('.ne-numbers', M.numbers, false, inventory, used, free, blocked, editTools);
            if (!fixedOperator)
                updateKeys(
                    '.ne-basic-operators',
                    Object.keys(M.ops),
                    true,
                    inventory,
                    used,
                    free,
                    blocked,
                );
        }
        function renderResearch(view, advanced) {
            const blocked =
                awaitingHost || view.busy || options.active?.() === false || view.remainingMs <= 0;
            const score = find('.ne-score');
            score.dataset.state = 'research';
            score.classList.remove('is-qualified');
            closeHint();
            hintTrigger.hidden = true;
            find('.ne-unit').hidden = true;
            find('.ne-combo').hidden = false;
            find('.ne-research-title').hidden = false;
            find('.ne-status').hidden = false;
            find('.ne-hold-actions').hidden = true;
            write('.ne-notice', escapeHtml(view.notice || notice));
            const launch = find('.ne-produce');
            launch.dataset.mode = 'research';
            launch.setAttribute('aria-keyshortcuts', 'Enter');
            launch.dataset.destination = '';
            launch.dataset.charging = 'false';
            launch.title = '연구 수식 제출 (Enter 또는 =)';
            launch.removeAttribute('aria-describedby');
            launch.removeAttribute('aria-label');
            const meter = find('.ne-equals-charge');
            meter.hidden = false;
            const result = state.root && M.evaluate(state.root);
            const complete = !!result?.ok;
            const matched = Economy.researchMatches(result, view.question);
            score.classList.toggle('is-qualified', matched);
            renderEquation(result, view.question.target);
            renderReference(result, matched && !blocked ? view.question.witness : null);
            write('.ne-research-title', escapeHtml(view.unitName + ' Lv.' + view.level));
            write(
                '.ne-combo',
                '<span class="ne-combo-short">' +
                    view.correct +
                    '/' +
                    view.streak +
                    '</span><span class="ne-combo-bars" aria-hidden="true">' +
                    Array.from(
                        { length: view.streak },
                        (_, n) => '<i class="' + (n < view.correct ? 'is-lit' : '') + '"></i>',
                    ).join('') +
                    '</span>',
            );
            find('.ne-combo').title = '연구 진행 ' + view.correct + '/' + view.streak;
            find('.ne-combo').setAttribute('aria-label', find('.ne-combo').title);
            const gap = complete ? view.question.target - result.value : 0;
            const lockedDigits = view.question.blockedDigits;
            const difference = matched
                ? '✓ 정답'
                : complete
                  ? gap === 0
                      ? '정확한 목표와 다름'
                      : decimalText(Math.abs(gap)) + (gap > 0 ? ' 부족' : ' 초과')
                  : state.root && nextHole(state.root) === null
                    ? result.error
                    : lockedDigits?.length
                      ? '숫자 ' + lockedDigits.join(', ') + ' 잠금'
                      : '수식 완성하기';
            write('.ne-rule', '');
            write('.ne-delta', escapeHtml(difference));
            renderDraft(result, 0, false, blocked);
            write('.ne-produce-arrow', '=');
            write('.ne-produce-label', '연구 제출');
            write(
                '.ne-produce-detail',
                view.busy
                    ? '확인 중'
                    : matched
                      ? '✓ 목표 달성'
                      : complete
                        ? '오답 주의'
                        : '수식 완성하기',
            );
            write('.ne-equals-label', (view.remainingMs / 1000).toFixed(1) + '초');
            meter.querySelector('i').style.width =
                Math.min(100, (100 * view.remainingMs) / view.questionMs) + '%';
            element.classList.toggle('research-urgent', view.remainingMs <= 1500);
            launch.disabled = blocked || !complete;
            if (advanced) {
                options.onResearchCorrect?.();
                inputEffect(true);
            }
            renderKeypad({}, {}, true, blocked);
        }
        function researchKey(event) {
            if (gesture) {
                if (event.key === 'Escape') {
                    event.preventDefault();
                    cancelGesture();
                }
                return true;
            }
            if (!research && options.freeUnits && event.key === 'Enter' && event.shiftKey) {
                event.preventDefault();
                if (
                    !awaitingHost &&
                    options.active?.() !== false &&
                    !find('.ne-produce').disabled &&
                    find('.ne-produce').dataset.canHold === 'true'
                )
                    void action('hold');
                return true;
            }
            if (!research) return false;
            if (event.key === 'Escape') {
                event.preventDefault();
                researchAction('research');
                return true;
            }
            return false;
        }
        function render() {
            const view = options.researchView?.(reservations());
            const toggle = find('#researchOpen');
            toggle.hidden = !view;
            toggle.disabled = awaitingHost || !!view?.busy || options.active?.() === false;
            research = view?.mode === 'challenge' ? view : null;
            const advanced = syncResearchDraft(research);
            if (options.answerQuestion) {
                element.classList.toggle('ne-answer', answering());
                find('.ne-sheet').setAttribute(
                    'aria-label',
                    answering() ? '문제와 내 답' : '수식과 목표',
                );
                find('.ne-numbers').setAttribute(
                    'aria-label',
                    answering() ? '답 입력' : '숫자 블록',
                );
                const clear = find('[data-action="clear"]');
                clear.title = answering() ? '답 지우기' : clearTitle;
                clear.setAttribute('aria-label', answering() ? '답 지우기' : clearLabel);
            }
            toggle.setAttribute(
                'aria-expanded',
                String(Boolean(research) || (picker.visible && picker.mode === 'research')),
            );
            const researchLabel = research ? '연구 취소' : '연구';
            write('#researchOpen', toolIcon(research ? 'remove' : 'research', researchLabel));
            toggle.title = research ? '연구 취소' : '연구 · 누른 채 위아래로 밀어 병종 선택';
            toggle.setAttribute('aria-label', researchLabel);
            toggle.classList.toggle('research-ready', !!view?.ready);
            element.classList.toggle('has-research', Boolean(view));
            element.classList.toggle('is-research', Boolean(research));
            if (research) {
                cancelGesture();
                renderResearch(research, advanced);
                return;
            }
            element.classList.remove('research-urgent');
            hintTrigger.hidden = answering();
            find('.ne-combo').hidden = false;
            find('.ne-research-title').hidden = true;
            find('.ne-status').hidden = false;
            const normalLaunch = find('.ne-produce');
            if (gesture && (awaitingHost || view?.busy || options.active?.() === false))
                cancelGesture();
            normalLaunch.setAttribute('aria-describedby', 'numori-dispatch-help');
            normalLaunch.dataset.charging = 'false';
            const inventory = options.inventory() || {};
            const used = reservations();
            const result = state.root && M.evaluate(state.root);
            const complete = !!result?.ok;
            const route = dispatchRoute();
            const draft = answering()
                ? state.answer && options.answerQuestion()
                : complete && state.root;
            const preview = draft
                ? options.preview(draft, otherCosts(), route, selectedType)
                : null;
            const target = preview ? preview.target : options.targetGoal?.();
            const delta = complete && Number.isFinite(target) ? target - result.value : 0;
            const valid = !!preview?.ok;
            // A mathematically accepted formula stays in route mode even while waiting for = or capacity.
            const selection = !answering() && !!options.freeUnits && !(preview?.raw > 0);
            const held = options.held?.() ?? [];
            const comboWaiting = options.freeUnits && held.length > 0;
            const batchReady = !options.freeUnits && held.length === Economy.holdSlots;
            const holdValid =
                !!draft &&
                !comboWaiting &&
                !batchReady &&
                !!options.preview(draft, otherCosts(), 'bridge', selectedType, true)?.ok;
            const equals = inventory['='] || 0;
            const accuracy = options.accuracy?.() ?? 0;
            const eliteReady = options.eliteReady?.() ?? false;
            const boostSeconds = Math.max(
                0,
                (options.boostUntil?.() ?? 0) - (options.matchTime?.() ?? 0),
            );
            const comboText = eliteReady ? '정예 준비' : '정답 ' + accuracy + '/3';
            const comboTitle = eliteReady
                ? '다음 출격 1회 정예 병력 보너스'
                : boostSeconds > 0
                  ? '정확한 목표 2연속 · 채집 가속 ' + Math.ceil(boostSeconds) + '초 남음'
                  : '정확한 목표를 3번 연속 맞히면 다음 출격이 정예로 강화돼요.';
            const comboBars = Array.from(
                { length: 3 },
                (_, i) => '<i class="' + (eliteReady || i < accuracy ? 'is-lit' : '') + '"></i>',
            ).join('');
            const shortComboText = eliteReady ? '★' : accuracy + '/3';
            write(
                '.ne-combo',
                '<span class="ne-combo-label">' +
                    escapeHtml(comboText) +
                    '</span>' +
                    '<span class="ne-combo-short" aria-hidden="true">' +
                    escapeHtml(shortComboText) +
                    '</span>' +
                    '<span class="ne-combo-bars" aria-hidden="true">' +
                    comboBars +
                    '</span>',
            );
            find('.ne-combo').title = comboTitle;
            find('.ne-combo').setAttribute('aria-label', comboText + ' · ' + comboTitle);
            const multiplier =
                options.troopMultiplier?.() ?? globalThis.Economy?.config?.troopMultiplier ?? 3;
            const range = Economy.summonRange(target);
            const hasTarget = range !== null;
            const qualified = (valid || holdValid) && complete && hasTarget && preview?.matched;
            const stateKind = !hasTarget
                ? 'waiting'
                : !state.root
                  ? 'empty'
                  : !complete
                    ? 'editing'
                    : valid || holdValid
                      ? qualified
                          ? 'exact'
                          : 'near'
                      : 'off';
            const score = find('.ne-score');
            if (score.dataset.state !== stateKind) score.dataset.state = stateKind;
            renderEquation(result, hasTarget ? target : null);
            renderReference(
                result,
                M.matches(result, target) ? options.summonReview?.(result, otherCosts()) : null,
            );
            const band = hasTarget
                ? `출격 범위: ${decimalText(range.min)}~${decimalText(range.max)}`
                : '';
            const near = globalThis.Economy?.config?.nearMultiplier ?? 2;
            const actual = valid ? preview.actual : 0;
            const combinationCount =
                valid && preview.combination
                    ? Math.min(...preview.pool.map((entry) => entry.count)) + '~' + actual
                    : '';
            if (lastPayable !== valid) {
                lastPayable = valid;
                options.payable?.(valid);
            }
            const destination = routeName(route);
            const rule =
                answering() && hasTarget
                    ? state.answer && holdValid
                        ? '탭 출격 · ↑ 조합 준비'
                        : '답을 입력하고 출격하세요'
                    : hasTarget
                      ? '<span class="ne-range" title="' +
                        escapeHtml(band) +
                        '">정답 <b>' +
                        decimalText(multiplier) +
                        '배</b> · ±1 ' +
                        decimalText(near) +
                        '배 · ±2 기본</span>'
                      : '다음 목표를 기다리는 중';
            let difference = '';
            if (state.root && !complete)
                difference = nextHole(state.root) === null ? result.error : '□ 빈칸에 숫자 입력';
            else if (complete && hasTarget) {
                if (valid) {
                    difference = preview.combination
                        ? '✓ 두 병력을 조합할 수 있어요'
                        : preview.waste
                          ? `✓ 상한으로 ${decimalText(actual)}마리만 출격`
                          : qualified
                            ? `✓ 정답! ${multiplier}배 출격 가능`
                            : `✓ ${Math.abs(delta)} 차이 · 출격 가능`;
                } else if (holdValid) difference = '✓ 병력 준비 가능 · 등호는 출격 시 사용';
                else if (!preview?.unitType) difference = '1 이상의 자연수로 만드세요';
                else if (result.value < range.min || result.value > range.max) {
                    const lower = result.value < range.min;
                    const gap = lower ? range.min - result.value : result.value - range.max;
                    difference = `${lower ? '↑' : '↓'} ${decimalText(gap)} ${lower ? '더하면' : '줄이면'} 출격 가능`;
                } else difference = preview?.reason || '지금은 출격할 수 없어요';
            }
            if (answering() && preview && !valid && !holdValid) difference = preview.reason;
            write('.ne-delta', escapeHtml(difference));
            const enteringExact = qualified && !lastExact;
            lastExact = !!qualified;
            if (enteringExact) {
                options.onExact?.();
                haptic(25);
            }
            const tier =
                complete && hasTarget && (valid || holdValid)
                    ? qualified
                        ? 'exact'
                        : Math.abs(delta) === 1
                          ? 'near'
                          : 'base'
                    : null;
            if (tier !== lastTier) {
                lastTier = tier;
                if (tier === 'near' || tier === 'base') options.onTier?.(tier);
            }
            const showUnit =
                options.freeUnits || (!!preview?.unitType && complete && result.value > 0);
            find('.ne-unit').hidden = !showUnit;
            if (showUnit) {
                const type = selectedType ?? preview.unitType;
                const unit = find('.ne-unit');
                unit.disabled = !options.freeUnits || awaitingHost || options.active?.() === false;
                unit.dataset.selectable = String(Boolean(options.freeUnits));
                unit.setAttribute(
                    'aria-label',
                    Battle.types[type].name + (options.freeUnits ? ' · 병종 선택' : ''),
                );
                if (lastPortrait !== type && globalThis.NumoriWorld?.portrait) {
                    NumoriWorld.portrait(find('.ne-unit canvas'), type, 0);
                    lastPortrait = type;
                }
                write('.ne-unit-name', escapeHtml(Battle.types[type].name));
                const matchup = options.unitMatchup?.(type) || '';
                const context = find('.ne-unit-reason');
                const reason = matchup || (options.freeUnits ? '병종 변경' : preview.unitReason);
                context.title = reason;
                write('.ne-unit-reason', escapeHtml(reason));
            }
            write('.ne-rule', rule);
            find('.ne-score').classList.toggle('is-qualified', qualified);
            renderDraft(result, held.length, valid || holdValid);
            renderKeypad(inventory, used);
            const launch = find('[data-action="produce"]');
            launch.dataset.mode = selection ? 'select' : 'route';
            launch.dataset.canHold = String(!!options.freeUnits && holdValid);
            launch.dataset.canLaunch = String(valid);
            launch.setAttribute(
                'aria-keyshortcuts',
                options.freeUnits ? 'Enter Shift+Enter' : 'Enter',
            );
            launch.disabled =
                (!selection && !valid && !(options.freeUnits && holdValid)) ||
                awaitingHost ||
                !!view?.busy ||
                options.active?.() === false;
            launch.dataset.destination = valid ? route : '';
            launch.title = selection ? selectionHelp : dispatchHelp;
            write('#numori-dispatch-help', selection ? selectionHelp : dispatchHelp);
            const charge = options.equalsState?.();
            const meter = find('.ne-equals-charge');
            meter.hidden = !charge;
            if (charge) {
                const full = charge.count >= charge.cap;
                write(
                    '.ne-equals-label',
                    '= ' +
                        charge.count +
                        '/' +
                        charge.cap +
                        (full ? ' · 최대' : ' · +1 ' + Math.ceil(charge.remainingMs / 1000) + '초'),
                );
                meter.querySelector('i').style.width = (full ? 100 : charge.progress * 100) + '%';
                launch.dataset.charging = charge.count === 0 ? 'true' : 'false';
            }
            write(
                '.ne-produce-arrow',
                selection
                    ? '↕'
                    : route === 'supply'
                      ? '→'
                      : route === 'upper'
                        ? '←'
                        : options.freeUnits
                          ? '●'
                          : '↑',
            );
            write(
                '.ne-produce-label',
                selection
                    ? '병종 선택'
                    : charge?.count === 0
                      ? '충전 중'
                      : valid
                        ? answering() && preview.combination
                            ? '조합 출격'
                            : `${preview.combination ? '조합 출격' : '출격'} · ${escapeHtml(destination)}`
                        : complete && hasTarget
                          ? '조건 미달'
                          : '출격',
            );
            write(
                '.ne-produce-detail',
                awaitingHost
                    ? '출격 확인 중'
                    : selection
                      ? escapeHtml(Battle.types[selectedType].name) + ' · 선택'
                      : charge?.count === 0
                        ? options.freeUnits && holdValid
                            ? '↑ 조합 준비 가능'
                            : '등호 충전 대기'
                        : valid
                          ? answering()
                              ? '정답 시 ' +
                                (preview.combination ? combinationCount : decimalText(actual)) +
                                '마리'
                              : preview.combination
                                ? '특수 병력 ' +
                                  combinationCount +
                                  '마리<span class="ne-route-hint" aria-hidden="true"> · ←상·하→</span>'
                                : `${options.freeUnits ? escapeHtml(Battle.types[selectedType].name) + ' ' : ''}<span class="ne-dispatch-count">${decimalText(actual)}마리</span>${options.freeUnits && holdValid ? '<span class="ne-prep-hint" aria-hidden="true"> · ↑조합</span>' : '<span class="ne-route-hint" aria-hidden="true"> · ←상·하→</span>'}`
                          : answering()
                            ? '답 입력'
                            : !state.root
                              ? '숫자로 시작'
                              : !complete
                                ? '식 완성하기'
                                : !valid && hasTarget
                                  ? '목표 숫자 맞히기'
                                  : `등호: ${decimalText(inventory['='] || 0)}`,
            );
            if (selection) {
                launch.setAttribute(
                    'aria-label',
                    '병종 선택 · 현재 ' + Battle.types[selectedType].name,
                );
            } else if (valid) {
                launch.setAttribute(
                    'aria-label',
                    preview.combination
                        ? `${destination} · 특수 병력 ${combinationCount}마리 조합 출격`
                        : `${destination} · ${unitName(preview)} ${decimalText(actual)}마리 출격${options.freeUnits && holdValid ? ' · 위로 밀어 조합 준비' : ''}`,
                );
            } else if (options.freeUnits && holdValid) {
                launch.setAttribute('aria-label', '위로 밀어 조합 준비 · 등호 소모 없음');
            } else {
                launch.removeAttribute('aria-label');
            }
            const heldButtons = held.map((order, i) => {
                const count = options.heldCount?.(i) ?? order.raw;
                const label =
                    (options.freeUnits ? '단독 출격 · ' : i + 1 + '번 ') +
                    unitName(order) +
                    ' ' +
                    count +
                    '마리';
                return (
                    '<button type="button" data-action="release-' +
                    i +
                    '" class="ne-queue-button" title="' +
                    escapeHtml(order.equation) +
                    ' · 등호 1개로 선택한 전선에 출격" aria-label="' +
                    escapeHtml(label) +
                    ' 출격">' +
                    (options.freeUnits ? heldFace(order, count) : escapeHtml(label)) +
                    '</button>'
                );
            });
            write('.ne-queue', heldButtons.join(''));
            if (!options.freeUnits) {
                const holdButton = find('.ne-hold');
                holdButton.dataset.action = batchReady ? 'release-all' : 'hold';
                holdButton.disabled =
                    awaitingHost ||
                    options.active?.() === false ||
                    (batchReady ? equals < held.length : !holdValid);
                const holdLabel = batchReady ? '함께 출격' : '병력 준비';
                write('.ne-hold', toolIcon(batchReady ? 'release' : 'hold', holdLabel));
                holdButton.title = batchReady
                    ? '등호 2개로 준비한 두 부대를 함께 출격시켜요.'
                    : '숫자·연산자 블록만 사용해 준비해요. 등호는 출격 시 사용해요.';
                holdButton.setAttribute('aria-label', holdLabel + ' · ' + holdButton.title);
            }
            for (const button of find('.ne-queue').children)
                button.disabled = awaitingHost || options.active?.() === false || equals < 1;
            find('.ne-hold-actions').hidden = options.freeUnits
                ? !held.length
                : !held.length && !holdValid;
            write('.ne-notice', escapeHtml(notice));
            if (gesture && !gesture.cancelled && !gestureValid(gesture)) cancelGesture();
            if (gesture && !gesture.cancelled && !flickCue.hidden) updateCueReady(gesture);
            if (picker.visible)
                picker.update(
                    pickerItems(picker.mode, view),
                    picker.mode === 'research' ? null : selectedType,
                    picker.mode === 'research' ? view?.stock : null,
                );
        }
        // One pointer gesture owns one action. A synthesized click after release
        // is ignored so a swipe can never deploy twice.
        const flickThresholdPx = 30;
        let gesture = null;
        let suppressedPointerClick = null;
        const flickCue = createSnapCue();
        document.body.append(flickCue);
        function routeFromFlick(dx) {
            return dx <= -flickThresholdPx ? 'upper' : dx >= flickThresholdPx ? 'supply' : 'bridge';
        }
        function updateCueReady(current, selected = current.route) {
            paintSnapCue(flickCue, {
                prepare: current.prepareSnap,
                canHold: current.button.dataset.canHold === 'true',
                canLaunch: current.button.dataset.canLaunch === 'true',
                held: (options.held?.() ?? []).length > 0,
                selected,
            });
        }
        function routeCue(route, visible) {
            flickCue.hidden = !visible;
            if (visible) updateCueReady(gesture, route);
            options.onAim?.(visible && route !== 'hold' ? route : null);
        }
        function pickerItems(mode, view = null) {
            const researchChoices =
                mode === 'research'
                    ? ((view ?? options.researchView?.(reservations()))?.choices ?? [])
                    : [];
            return globalThis.NumoriUnitPicker.types.map((type) => {
                const name = Battle.types[type].name;
                if (mode === 'research') {
                    const choice = researchChoices.find((entry) => entry.type === type);
                    const plan = choice?.plan;
                    if (!plan)
                        return {
                            type,
                            ready: false,
                            level: choice?.level ?? Battle.research[type].length,
                            max: true,
                            detail: '최대 단계',
                            reason: name + ' · 연구 완료',
                        };
                    const digits = Math.max(0, plan.digits - plan.availableDigits);
                    const ops = Math.max(0, plan.operators - plan.availableOperators);
                    const shortages = [
                        digits ? '숫자 ' + digits + '개' : '',
                        ops ? '연산자 ' + ops + '개' : '',
                    ].filter(Boolean);
                    return {
                        type,
                        ready: plan.affordable,
                        level: plan.level,
                        next: plan.next,
                        requirements: {
                            digits: { count: plan.digits, met: !digits },
                            operators: { count: plan.operators, met: !ops },
                        },
                        detail: plan.upgrade.detail,
                        reason: shortages.length ? '연구 비용 부족 · ' + shortages.join(' · ') : '',
                    };
                }
                const p =
                    state.root && options.preview(state.root, otherCosts(), dispatchRoute(), type);
                const level = options.unitLevel?.(type) ?? 0;
                return {
                    type,
                    ready: true,
                    info: p?.ok
                        ? p.actual + '마리'
                        : '기본 ' + Economy.config.baseBatch[type] + '마리',
                    extra: 'Lv.' + level,
                    detail:
                        name +
                        ' · ' +
                        (p?.ok ? p.actual + '마리 · ' : '') +
                        (options.unitMatchup?.(type) || Battle.types[type].role || '병종 선택'),
                };
            });
        }
        function chooseUnit(type, mode) {
            if (destroyed || awaitingHost || research || options.active?.() === false) return;
            const item = pickerItems(mode).find((entry) => entry.type === type);
            if (!item?.ready) {
                hint(item?.reason || item?.detail || '지금 선택할 수 없어요.');
                return;
            }
            if (mode === 'research') options.onResearchAction?.('start', type);
            else if (mode === 'select') {
                selectedType = type;
                notice = '';
                render();
            }
        }
        const picker = globalThis.NumoriUnitPicker.create();
        function pickerModeFor(button) {
            const command = button.dataset.action;
            if (command === 'research' && options.researchView && !research) return 'research';
            if (
                options.freeUnits &&
                !research &&
                (command === 'choose-unit' ||
                    (command === 'produce' && button.dataset.mode === 'select'))
            )
                return 'select';
            return null;
        }
        function openPicker(button, mode, pointer) {
            const view = mode === 'research' ? options.researchView?.(reservations()) : null;
            picker.show(
                button,
                mode,
                pickerItems(mode, view),
                mode === 'research' ? null : selectedType,
                view?.stock ?? null,
                pointer,
            );
            options.onPickerOpen?.(mode);
        }
        function gestureValid(current) {
            return (
                !research &&
                !destroyed &&
                !awaitingHost &&
                !current.button.disabled &&
                current.button.isConnected &&
                current.root === state.root &&
                current.mode === current.button.dataset.mode &&
                options.active?.() !== false
            );
        }
        function closeGestureVisuals(current) {
            picker.hide();
            current?.button.setAttribute('aria-expanded', 'false');
            if (!flickCue.hidden) routeCue('bridge', false);
        }
        function cancelGesture() {
            if (!gesture || gesture.cancelled) return;
            gesture.cancelled = true;
            suppressedPointerClick = gesture.button;
            closeGestureVisuals(gesture);
        }
        function inRect(rect, x, y, pad = 0) {
            return (
                x >= rect.left - pad &&
                x <= rect.right + pad &&
                y >= rect.top - pad &&
                y <= rect.bottom + pad
            );
        }
        // The trigger, menu, and the short corridor between them form one gesture area.
        // A bounded horizontal strip preserves the existing quick lane flick.
        function withinArea(current, x, y) {
            if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) return false;
            const anchor = current.anchor;
            if (current.pickerMode) return picker.accepts(x, y);
            const menu = flickCue.getBoundingClientRect();
            const pad = 12;
            if (inRect(anchor, x, y, pad) || inRect(menu, x, y, pad)) return true;
            const top = anchor.top < menu.top ? anchor : menu;
            const bottom = top === anchor ? menu : anchor;
            if (top.bottom < bottom.top && y >= top.bottom && y <= bottom.top) {
                const t = (y - top.bottom) / (bottom.top - top.bottom);
                const left = top.left + (bottom.left - top.left) * t;
                const right = top.right + (bottom.right - top.right) * t;
                if (x >= left - pad && x <= right + pad) return true;
            }
            return (
                Math.abs(y - current.y) <= Math.max(22, anchor.height / 2 + pad) &&
                Math.abs(x - current.x) <= Math.max(96, anchor.width / 2 + pad)
            );
        }
        function gestureState(button, pickerMode) {
            return {
                button,
                command: button.dataset.action,
                pickerMode,
                root: state.root,
                mode: button.dataset.mode,
                unit: null,
                cancelled: false,
            };
        }
        function pointerStarted(event) {
            if (!gesture) suppressedPointerClick = null;
            if (research || gesture || awaitingHost || options.active?.() === false) return;
            if (event.pointerType === 'mouse' && event.button !== 0) return;
            const button = event.target.closest('button[data-action]');
            if (!button || button.disabled || !element.contains(button)) return;
            const command = button.dataset.action;
            const pickerMode = pickerModeFor(button);
            if (
                !pickerMode &&
                command !== 'produce' &&
                command !== 'release-all' &&
                !command.startsWith('release-')
            )
                return;
            gesture = {
                ...gestureState(button, pickerMode),
                kind: 'pointer',
                id: event.pointerId,
                x: event.clientX,
                y: event.clientY,
                anchor: button.getBoundingClientRect(),
                route: 'bridge',
                moved: false,
                snap: Boolean(options.freeUnits && !pickerMode),
                prepareSnap: Boolean(options.freeUnits && !pickerMode && command === 'produce'),
            };
            if (pickerMode)
                openPicker(button, pickerMode, {
                    x: gesture.x,
                    y: gesture.y,
                    touch: event.pointerType === 'touch',
                });
            const rect = button.getBoundingClientRect();
            const width = Math.min(254, Math.max(180, window.innerWidth - 16));
            flickCue.style.width = width + 'px';
            const desk = element.getBoundingClientRect();
            flickCue.style.left =
                Math.max(
                    8,
                    Math.min(
                        window.innerWidth - width - 8,
                        Math.max(
                            desk.left + 4,
                            Math.min(
                                desk.right - width - 4,
                                rect.left + rect.width / 2 - width / 2,
                            ),
                        ),
                    ),
                ) + 'px';
            button.setPointerCapture(event.pointerId);
            if (!pickerMode) {
                picker.hide();
                button.setAttribute('aria-expanded', 'true');
                routeCue('bridge', true);
                const height = flickCue.offsetHeight;
                flickCue.style.top =
                    (rect.top >= height + 6
                        ? rect.top - height - 5
                        : Math.max(5, Math.min(window.innerHeight - height - 5, rect.bottom + 5))) +
                    'px';
            }
            event.preventDefault();
        }
        function cueHit(x, y) {
            if (flickCue.hidden) return null;
            for (const node of flickCue.children) {
                if (node.hidden) continue;
                const r = node.getBoundingClientRect();
                if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)
                    return node.dataset.flick;
            }
            return null;
        }
        // Snap gestures always resolve to a direction on release, including a return
        // to the center. Native interruption and invalid actions still cannot spend.
        function snapChoice(current, x, y) {
            const dx = x - current.x;
            const dy = y - current.y;
            const hit = cueHit(x, y);
            if (
                current.prepareSnap &&
                (hit === 'hold' || (dy <= -flickThresholdPx && Math.abs(dx) <= 12))
            )
                return 'hold';
            if (hit) return hit;
            if (current.prepareSnap && dy <= -flickThresholdPx && -dy > Math.abs(dx)) return 'hold';
            return routeFromFlick(dx);
        }
        function pointerMoved(event) {
            if (gesture?.kind !== 'pointer' || gesture.id !== event.pointerId || gesture.cancelled)
                return;
            const dx = event.clientX - gesture.x;
            const dy = event.clientY - gesture.y;
            if (Math.abs(dx) > 8 || Math.abs(dy) > 8) gesture.moved = true;
            if (
                !gestureValid(gesture) ||
                (!gesture.snap && !withinArea(gesture, event.clientX, event.clientY))
            ) {
                cancelGesture();
                return;
            }
            if (gesture.pickerMode) {
                const unit = gesture.moved ? picker.hit(event.clientX, event.clientY) : null;
                if (unit !== gesture.unit) {
                    if (unit) haptic(6);
                    gesture.unit = unit;
                    picker.highlight(unit);
                }
                return;
            }
            const route = gesture.snap
                ? snapChoice(gesture, event.clientX, event.clientY)
                : (cueHit(event.clientX, event.clientY) ?? routeFromFlick(dx));
            if (route !== gesture.route) {
                if (route !== 'bridge') haptic(6);
                gesture.route = route;
                routeCue(route, true);
            }
        }
        function pointerFinished(event, cancelled = false) {
            if (gesture?.kind !== 'pointer' || gesture.id !== event.pointerId) return;
            const current = gesture;
            gesture = null;
            const x = event.clientX,
                y = event.clientY;
            const dx = x - current.x,
                dy = y - current.y;
            const moved = current.moved || Math.hypot(dx, dy) > 13;
            const returned = moved && Math.hypot(dx, dy) <= 13;
            const canCommit =
                !cancelled &&
                !current.cancelled &&
                gestureValid(current) &&
                (current.snap || withinArea(current, x, y));
            const picked = canCommit && current.pickerMode && moved ? picker.hit(x, y) : null;
            const routeHit = canCommit && !current.pickerMode ? cueHit(x, y) : null;
            const snap = canCommit && current.snap ? snapChoice(current, x, y) : null;
            suppressedPointerClick = current.button;
            closeGestureVisuals(current);
            if (canCommit && picked && !returned) {
                chooseUnit(picked, current.pickerMode);
            } else if (snap) {
                if (snap === 'hold') {
                    if (current.button.dataset.canHold === 'true') void action('hold');
                    else hint('이미 조합 준비 중이거나 준비 조건이 부족해요.');
                } else if (!current.prepareSnap || current.button.dataset.canLaunch === 'true') {
                    void action(current.command, snap);
                } else hint('출격 조건을 확인하세요. 등호가 없어도 조합 준비할 수 있어요.');
            } else if (canCommit && !current.pickerMode && !returned) {
                const vertical = Math.abs(dy) > 22 && Math.abs(dy) > Math.abs(dx) * 0.75;
                if (routeHit || (!vertical && (!moved || Math.abs(dx) >= flickThresholdPx)))
                    void action(current.command, routeHit ?? routeFromFlick(dx));
            }
            event.preventDefault();
        }
        function pointerCancelled(event) {
            pointerFinished(event, true);
        }
        // Keyboard accessibility uses the same momentary semantics: hold Enter/Space,
        // choose with arrows, release the activation key. No click-to-open fallback.
        function keyboardStarted(event) {
            if (gesture?.kind === 'keyboard') {
                if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
                    event.preventDefault();
                    event.stopPropagation();
                    if (gesture.cancelled) return;
                    const types = globalThis.NumoriUnitPicker.types;
                    const index = types.indexOf(
                        gesture.unit ?? (gesture.pickerMode === 'select' ? selectedType : null),
                    );
                    const delta = ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 1;
                    gesture.unit =
                        types[
                            index < 0
                                ? delta > 0
                                    ? 0
                                    : types.length - 1
                                : (index + delta + types.length) % types.length
                        ];
                    picker.highlight(gesture.unit);
                } else if (event.key === gesture.key) {
                    event.preventDefault();
                    event.stopPropagation();
                }
                return;
            }
            if (gesture || event.repeat || !['Enter', ' '].includes(event.key)) return;
            const button = event.target.closest('button[data-action]');
            if (
                !button ||
                button.disabled ||
                !element.contains(button) ||
                options.active?.() === false
            )
                return;
            const mode = pickerModeFor(button);
            if (!mode) return;
            event.preventDefault();
            event.stopPropagation();
            gesture = { ...gestureState(button, mode), kind: 'keyboard', key: event.key };
            openPicker(button, mode);
        }
        function keyboardFinished(event) {
            if (gesture?.kind !== 'keyboard' || event.key !== gesture.key) return;
            const current = gesture;
            gesture = null;
            event.preventDefault();
            closeGestureVisuals(current);
            if (!current.cancelled && current.unit && gestureValid(current))
                chooseUnit(current.unit, current.pickerMode);
        }
        function interruptGesture() {
            cancelGesture();
            gesture = null;
        }
        function foreignPointer(event) {
            if (gesture && (gesture.kind === 'keyboard' || event.pointerId !== gesture.id))
                cancelGesture();
        }
        function hiddenDocument() {
            if (document.hidden) interruptGesture();
        }
        element.addEventListener('pointerdown', pointerStarted);
        element.addEventListener('pointermove', pointerMoved);
        element.addEventListener('pointerup', pointerFinished);
        element.addEventListener('pointercancel', pointerCancelled);
        element.addEventListener('lostpointercapture', pointerCancelled);
        element.addEventListener('keydown', keyboardStarted);
        document.addEventListener('keyup', keyboardFinished);
        document.addEventListener('pointerdown', foreignPointer, true);
        document.addEventListener('visibilitychange', hiddenDocument);
        window.addEventListener('blur', interruptGesture);
        window.addEventListener('resize', cancelGesture);
        function clicked(event) {
            const b = event.target.closest('button');
            if (b && b === suppressedPointerClick && (event.detail !== 0 || event.pointerType)) {
                suppressedPointerClick = null;
                return;
            }
            suppressedPointerClick = null;
            if (
                awaitingHost ||
                gesture ||
                !b ||
                b.disabled ||
                !element.contains(b) ||
                options.active?.() === false
            )
                return;
            const data = b.dataset;
            if (data.editTool) {
                editTool(data.editTool).click();
                return;
            }
            if (data.action === 'research') {
                researchAction(data.action);
                return;
            }
            if (data.action === 'choose-unit') return;
            if (research?.mode === 'challenge' && (research.busy || research.remainingMs <= 0))
                return;
            notice = '';
            const oldRoot = state.root,
                oldAnswer = state.answer,
                oldStored = state.stored;
            if ('number' in data) putNumber(data.number);
            else if ('op' in data) putOperator(data.op);
            else if ('stored' in data) takeStored(Number(data.stored));
            else if ('path' in data) {
                state.selected = data.path;
                render();
            } else if ('action' in data) action(data.action);
            if (
                oldRoot !== state.root ||
                oldStored !== state.stored ||
                oldAnswer !== state.answer
            ) {
                closeHint();
                if (
                    oldRoot !== state.root &&
                    element.animate &&
                    !matchMedia('(prefers-reduced-motion: reduce)').matches
                ) {
                    const surface = find('.ne-sheet');
                    surface.animate(
                        [
                            { transform: 'scale(0.985)', backgroundColor: '#fff3d6' },
                            { transform: 'scale(1.015)', backgroundColor: '#fff9e9' },
                            { transform: 'scale(1)', backgroundColor: '#fffef8' },
                        ],
                        { duration: 210, easing: 'ease-out' },
                    );
                }
                if (research) options.onResearchInput?.();
                else options.onChange?.(state.root);
            }
        }
        element.addEventListener('click', clicked);
        render();
        return {
            refresh: render,
            answerMode: !!options.answerQuestion,
            researchKey,
            researchFeedback,
            showHint,
            closeHint,
            get hintOpen() {
                return !hintPanel.hidden;
            },
            reset() {
                closeHint();
                state = fresh();
                history = [];
                notice = '';
                if (dispatchDraft) dispatchDraft = { state: fresh(), history: [], notice: '' };
                render();
            },
            ast: () => dispatchState().root,
            researchAst: () => (research ? state.root : null),
            otherCosts,
            reservations,
            selectedType: () => selectedType,
            destroy() {
                destroyed = true;
                element.removeAttribute('aria-busy');
                element.removeEventListener('click', clicked);
                element.removeEventListener('pointerdown', pointerStarted);
                element.removeEventListener('pointermove', pointerMoved);
                element.removeEventListener('pointerup', pointerFinished);
                element.removeEventListener('pointercancel', pointerCancelled);
                element.removeEventListener('lostpointercapture', pointerCancelled);
                element.removeEventListener('keydown', keyboardStarted);
                document.removeEventListener('keyup', keyboardFinished);
                document.removeEventListener('pointerdown', foreignPointer, true);
                document.removeEventListener('visibilitychange', hiddenDocument);
                window.removeEventListener('blur', interruptGesture);
                window.removeEventListener('resize', cancelGesture);
                interruptGesture();
                flickCue.remove();
                picker.destroy();
                element.replaceChildren();
                element.classList.remove(
                    'numori-editor',
                    'has-research',
                    'is-research',
                    'research-urgent',
                    'ne-compact',
                    'ne-fixed-formula',
                    'ne-answer',
                );
            },
        };
    }
    globalThis.NumoriEditor = Object.freeze({
        mount,
        view: Object.freeze({ toolIcon, keyFace, heldFace, createSnapCue, paintSnapCue }),
    });
})();
