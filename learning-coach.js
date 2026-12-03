/* Concept practice and read-only quantity models for the basic campaign.
 * Practice never submits match commands or awards battle XP. */
globalThis.NumoriLearningCoach = (() => {
    'use strict';
    const key = 'numori.learning.coach.v1';
    const introStages = Object.freeze([1, 2, 4, 5]);
    const group = (count, tone = 'first', removed = 0, empty = 0) => ({
        count,
        tone,
        removed,
        empty,
    });
    const item = (
        prompt,
        groups,
        expression,
        choices,
        answer,
        explain,
        separateGroups = false,
    ) => ({
        prompt,
        groups,
        expression,
        choices,
        answer,
        explain,
        separateGroups,
    });
    const lessons = {
        1: [
            item(
                '친구가 몇 명일까?',
                [group(3)],
                '',
                [2, 3, 4],
                3,
                '하나, 둘, 셋! 모두 세 명이야.',
            ),
            item(
                '어느 쪽에 친구가 더 많을까? 몇 명인지 골라봐.',
                [group(2), group(4, 'second')],
                '',
                [2, 4],
                4,
                '네 명은 두 명보다 많아.',
                true,
            ),
            item(
                '아무도 없으면 몇 명일까?',
                [group(0)],
                '',
                [0, 1, 2],
                0,
                '아무것도 없을 때는 영, 0이야.',
            ),
            item('친구를 하나씩 세어 봐!', [group(7)], '', [6, 7, 8], 7, '일곱 명이 모였어!'),
            item(
                '두 명과 세 명이 모이면 모두 몇 명일까?',
                [group(2), group(3, 'second')],
                '2 + 3 = □',
                [4, 5, 6],
                5,
                '두 명에 세 명을 더하면 다섯 명!',
            ),
            item(
                '다섯 명을 만들려면 몇 명이 더 필요할까?',
                [group(2, 'first', 0, 3)],
                '2 + □ = 5',
                [2, 3, 4],
                3,
                '빈 자리 세 개를 채우면 다섯 명이 돼.',
            ),
        ],
        2: [
            item(
                '다섯 명 중 두 명이 떠났어. 몇 명 남았을까?',
                [group(5, 'first', 2)],
                '5 − 2 = □',
                [2, 3, 4],
                3,
                '다섯 명에서 두 명을 빼면 세 명이 남아.',
            ),
            item(
                '세 명이 모두 떠나면 몇 명 남을까?',
                [group(3, 'first', 3)],
                '3 − 3 = □',
                [0, 1, 2],
                0,
                '아무도 남지 않으면 0이야.',
            ),
        ],
        4: [
            item(
                '두 명씩 세 모둠이 모였어. 모두 몇 명일까?',
                [group(2), group(2, 'second'), group(2)],
                '2 × 3 = □',
                [5, 6, 7],
                6,
                '두 명씩 세 묶음은 여섯 명이야.',
            ),
            item(
                '세 명씩 두 모둠이면 모두 몇 명일까?',
                [group(3), group(3, 'second')],
                '3 × 2 = □',
                [5, 6, 8],
                6,
                '세 명을 두 번 모아도 여섯 명이야.',
            ),
        ],
        5: [
            item(
                '여섯 명을 두 모둠에 똑같이 나눴어. 한 모둠에 몇 명일까?',
                [group(3), group(3, 'second')],
                '6 ÷ 2 = □',
                [2, 3, 4],
                3,
                '여섯 명을 두 모둠에 나누면 세 명씩이야.',
                true,
            ),
            item(
                '여덟 명을 네 모둠으로 똑같이 나누면 몇 명씩일까?',
                [group(2), group(2, 'second'), group(2), group(2, 'second')],
                '8 ÷ 4 = □',
                [2, 3, 4],
                2,
                '여덟 명을 네 모둠에 나누면 두 명씩이야.',
                true,
            ),
        ],
    };
    const guidance = {
        add: '두 모둠을 합쳐 봐!',
        sub: '전체에서 덜어 내 봐!',
        mul: '같은 수씩 묶어 봐!',
        div: '똑같이 나누어 봐!',
    };
    function diagram(groups, interactive = false, separateGroups = false) {
        const cols = Math.min(3, groups.length);
        const rows = Math.ceil(groups.length / cols);
        const width = Math.max(...groups.map((g) => Math.min(5, g.count + g.empty)), 1) * 16 + 10;
        const height =
            Math.max(...groups.map((g) => Math.ceil((g.count + g.empty) / 5)), 1) * 16 + 10;
        const boxes = groups
            .map((g, index) => {
                const x = (index % cols) * width;
                const y = Math.floor(index / cols) * height;
                const dots = Array.from({ length: g.count + g.empty }, (_, i) => {
                    const empty = i >= g.count;
                    const removed = !empty && i >= g.count - g.removed;
                    const cx = x + 13 + (i % 5) * 16;
                    const cy = y + 13 + Math.floor(i / 5) * 16;
                    const fill =
                        empty || removed ? 'none' : g.tone === 'second' ? '#d9a344' : '#568b69';
                    const stroke = empty ? '#789080' : removed ? '#a67e61' : fill;
                    const dot =
                        '<circle cx="' +
                        cx +
                        '" cy="' +
                        cy +
                        '" r="6" fill="' +
                        fill +
                        '" stroke="' +
                        stroke +
                        '"' +
                        (empty ? ' stroke-dasharray="2 2"' : '') +
                        '/>' +
                        (removed
                            ? '<path d="M' +
                              (cx - 4) +
                              ' ' +
                              (cy - 4) +
                              'l8 8m0 -8l-8 8" stroke="#a67e61" stroke-width="1.5"/>'
                            : '');
                    if (!interactive || removed) return dot;
                    const scope = empty ? 'empty' : separateGroups ? 'group-' + index : 'all';
                    const face = empty
                        ? ''
                        : '<g class="kc-face" fill="#fffdf0"><circle cx="' +
                          (cx - 2) +
                          '" cy="' +
                          (cy - 1) +
                          '" r="1"/><circle cx="' +
                          (cx + 2) +
                          '" cy="' +
                          (cy - 1) +
                          '" r="1"/></g>';
                    return (
                        '<g class="kc-count-token" role="button" tabindex="0" aria-pressed="false" aria-label="' +
                        (empty ? '빈 자리 세기' : '친구 세기') +
                        '" data-count-scope="' +
                        scope +
                        '"><circle cx="' +
                        cx +
                        '" cy="' +
                        cy +
                        '" r="8" fill="transparent"/>' +
                        dot +
                        face +
                        '<text class="kc-count-label" x="' +
                        cx +
                        '" y="' +
                        (cy + 3.5) +
                        '" text-anchor="middle" font-size="10" font-weight="900"></text></g>'
                    );
                }).join('');
                return (
                    '<rect x="' +
                    (x + 2) +
                    '" y="' +
                    (y + 2) +
                    '" width="' +
                    (width - 4) +
                    '" height="' +
                    (height - 4) +
                    '" rx="6" fill="#f4f6e9" stroke="#bacbb6"/>' +
                    dots
                );
            })
            .join('');
        return (
            '<svg class="kc-model" viewBox="0 0 ' +
            cols * width +
            ' ' +
            rows * height +
            (interactive
                ? '" role="group" aria-label="친구를 눌러 세기">'
                : '" aria-hidden="true" focusable="false">') +
            boxes +
            '</svg>'
        );
    }
    function quantity(n) {
        if (!Number.isInteger(n) || n < 0 || n > 20) return '';
        return diagram([group(n)]);
    }
    function compare(actual, goal) {
        if (![actual, goal].every((n) => Number.isInteger(n) && n >= 0 && n <= 20)) return '';
        return diagram([
            group(actual, 'first', Math.max(0, actual - goal), Math.max(0, goal - actual)),
        ]);
    }
    function model(op, a, b) {
        if (![a, b].every((n) => Number.isInteger(n) && n >= 1 && n <= 9)) return '';
        if (op === 'add') return diagram([group(a), group(b, 'second')]);
        if (op === 'sub' && a >= b) return diagram([group(a, 'first', b)]);
        if (op === 'mul' && a * b <= 24)
            return diagram(
                Array.from({ length: b }, (_, i) => group(a, i % 2 ? 'second' : 'first')),
            );
        if (op === 'div' && a % b === 0)
            return diagram(
                Array.from({ length: b }, (_, i) => group(a / b, i % 2 ? 'second' : 'first')),
            );
        return '';
    }
    function keyDots(n) {
        return (
            '<span class="kc-key-dots" aria-hidden="true">' +
            Array.from({ length: Number(n) }, () => '<i></i>').join('') +
            '</span>'
        );
    }
    const canSpeak = () => !!(globalThis.speechSynthesis && globalThis.SpeechSynthesisUtterance);
    function stopVoice() {
        globalThis.speechSynthesis?.cancel();
    }
    function speak(text) {
        if (!text || !canSpeak() || globalThis.NumoriAudio?.settings.mute) return;
        try {
            stopVoice();
            const voice = new SpeechSynthesisUtterance(text);
            voice.lang = 'ko-KR';
            voice.rate = 0.85;
            voice.volume = globalThis.NumoriAudio?.settings.volume ?? 0.8;
            const korean = globalThis.speechSynthesis.getVoices().find((v) => /^ko/i.test(v.lang));
            if (korean) voice.voice = korean;
            globalThis.speechSynthesis.speak(voice);
        } catch {
            // Text and illustrations remain usable without an installed Korean voice.
        }
    }
    function createStore(store) {
        let data = { seen: [], results: {} };
        try {
            const loaded = JSON.parse(store?.getItem(key) || '{}');
            if (Array.isArray(loaded.seen))
                data.seen = loaded.seen.filter((n) => introStages.includes(n));
            for (const stage of Array.from({ length: 7 }, (_, i) => i + 1)) {
                const row = loaded.results?.[stage];
                if (!row) continue;
                data.results[stage] = Object.fromEntries(
                    ['independent', 'retried', 'assisted'].map((name) => [
                        name,
                        Number.isSafeInteger(row[name]) && row[name] >= 0 ? row[name] : 0,
                    ]),
                );
            }
        } catch {
            // A disabled or corrupt local store does not block the campaign.
        }
        const save = () => {
            try {
                store?.setItem(key, JSON.stringify(data));
            } catch {
                // Session statistics still work when persistence is unavailable.
            }
        };
        const stats = (stage) => ({
            independent: 0,
            retried: 0,
            assisted: 0,
            ...data.results[stage],
        });
        return {
            seen: (stage) => data.seen.includes(stage),
            finish(stage) {
                if (!data.seen.includes(stage) && introStages.includes(stage)) {
                    data.seen.push(stage);
                    save();
                }
            },
            stats,
            record(stage, kind) {
                if (
                    !Number.isInteger(stage) ||
                    stage < 1 ||
                    stage > 7 ||
                    !['independent', 'retried', 'assisted'].includes(kind)
                )
                    return;
                const row = stats(stage);
                row[kind] = Math.min(Number.MAX_SAFE_INTEGER, row[kind] + 1);
                data.results[stage] = row;
                save();
            },
        };
    }
    function mountLesson(root, stage, onFinish) {
        const steps = lessons[stage];
        if (!steps) return null;
        const panel = document.createElement('section');
        panel.className = 'kc-lesson';
        root.replaceChildren(panel);
        let index = 0;
        let correct = false;
        let counts = {};
        function render() {
            const step = steps[index];
            correct = false;
            counts = {};
            panel.innerHTML =
                '<div class="kc-lesson-head"><strong>출격 연습</strong><span>' +
                (index + 1) +
                ' / ' +
                steps.length +
                '</span></div><div class="kc-progress" aria-hidden="true">' +
                steps
                    .map((_, i) => '<i' + (i <= index ? ' class="filled"' : '') + '></i>')
                    .join('') +
                '</div><div class="kc-prompt"><strong>' +
                step.prompt +
                '</strong><button type="button" data-coach="voice" aria-label="다시 듣기">🔊</button></div>' +
                '<div class="kc-lesson-model">' +
                diagram(step.groups, true, step.separateGroups) +
                '</div>' +
                '<div class="kc-lesson-equation">' +
                step.expression +
                '</div>' +
                '<div class="kc-choices">' +
                step.choices
                    .map(
                        (n) =>
                            '<button type="button" data-coach-number="' +
                            n +
                            '">' +
                            '<b>' +
                            n +
                            '</b>' +
                            keyDots(n) +
                            '</button>',
                    )
                    .join('') +
                '</div><p class="kc-lesson-feedback" role="status" aria-live="polite">친구를 눌러 세거나 숫자를 골라봐!</p>' +
                '<div class="kc-lesson-actions"><button type="button" data-coach="skip">바로 출격</button>' +
                '<button type="button" data-coach="next" disabled>' +
                (index === steps.length - 1 ? '출격!' : '다음') +
                '</button></div>';
            panel.dataset.step = String(index + 1);
            if (!canSpeak()) panel.querySelector('[data-coach="voice"]').disabled = true;
            speak(step.prompt);
        }
        function countToken(token) {
            if (correct || !panel.contains(token)) return;
            const scope = token.dataset.countScope;
            if (token.getAttribute('aria-pressed') === 'true') {
                speak(token.querySelector('text').textContent);
                return;
            }
            const count = (counts[scope] || 0) + 1;
            counts[scope] = count;
            token.setAttribute('aria-pressed', 'true');
            token.setAttribute(
                'aria-label',
                count + (scope === 'empty' ? '번째 빈 자리' : '번째 친구'),
            );
            token.querySelector('text').textContent = String(count);
            const names = [
                '',
                '하나',
                '둘',
                '셋',
                '넷',
                '다섯',
                '여섯',
                '일곱',
                '여덟',
                '아홉',
                '열',
            ];
            speak(names[count] || String(count));
        }
        function countKey(event) {
            const token = event.target.closest('[data-count-scope]');
            if (token && (event.key === 'Enter' || event.key === ' ')) {
                event.preventDefault();
                countToken(token);
            }
        }
        function click(event) {
            const token = event.target.closest('[data-count-scope]');
            if (token) return countToken(token);
            const button = event.target.closest('button');
            if (!button || !panel.contains(button) || button.disabled) return;
            const step = steps[index];
            if (button.dataset.coach === 'skip') return onFinish();
            if (button.dataset.coach === 'voice')
                return speak(correct ? step.explain : step.prompt);
            if (button.dataset.coach === 'next' && correct) {
                if (++index >= steps.length) return onFinish();
                render();
                return;
            }
            if (correct || !('coachNumber' in button.dataset)) return;
            const feedback = panel.querySelector('.kc-lesson-feedback');
            correct = Number(button.dataset.coachNumber) === step.answer;
            feedback.textContent = correct ? '✓ ' + step.explain : '천천히 하나씩 세어 봐!';
            button.classList.toggle('kc-choice-right', correct);
            button.classList.toggle('kc-choice-retry', !correct);
            if (correct) {
                panel.querySelector('[data-coach="next"]').disabled = false;
                for (const choice of panel.querySelectorAll('[data-coach-number]'))
                    choice.disabled = true;
            }
            speak(correct ? step.explain : '천천히 하나씩 세어 봐!');
        }
        panel.addEventListener('click', click);
        panel.addEventListener('keydown', countKey);
        render();
        return {
            destroy() {
                panel.removeEventListener('click', click);
                panel.removeEventListener('keydown', countKey);
                stopVoice();
                panel.remove();
            },
        };
    }
    return Object.freeze({
        introStages,
        createStore,
        mountLesson,
        quantity,
        compare,
        model,
        keyDots,
        guidance,
        speak,
        stopVoice,
        canSpeak,
    });
})();
