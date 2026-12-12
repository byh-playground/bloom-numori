(() => {
    'use strict';
    const $ = (selector) => document.querySelector(selector);
    $('#productVersion').textContent = 'v' + NumoriVersion;
    const audio = NumoriAudio,
        modal = $('#modal'),
        params = new URLSearchParams(location.search);
    const mines = { mineral: '미네랄', gas: '가스' };
    const aiFormulaMode = $('#aiFormulaMode');
    for (const picker of [aiFormulaMode, $('#roomFormulaMode')]) {
        for (const { id, label } of NumoriFormulaModes.all) picker.add(new Option(label, id));
        picker.value = NumoriFormulaModes.versusDefaultId;
    }
    // Answer entry changes the local desk only. The match still uses the original preset.
    const answerPresets = new Map();
    for (const { id, label, operator } of NumoriFormulaModes.all) {
        if (!operator) continue;
        const choice = 'answer-' + id;
        answerPresets.set(choice, id);
        aiFormulaMode.add(new Option(label + ' · 답 풀기', choice));
    }
    const Learning = globalThis.NumoriLearningProgress;
    let campaignProfile = null;
    const learningStore = (() => {
        try {
            return localStorage;
        } catch {
            return null;
        }
    })();
    const Coach = globalThis.NumoriLearningCoach;
    const coaching = Coach.createStore(learningStore);
    let practiceSession = null;
    let learningHold = false;
    const LEARNING_SAVE_INTERVAL = 2000;
    let learningSave = null;
    function learningProfile() {
        return (campaignProfile ??= Learning.load(learningStore));
    }
    function syncLearning(force = false) {
        const state = match?.learning;
        if (!state || !learningSave) return state;
        campaignProfile = state.profile;
        const cleared = state.profile.cleared.join(',');
        const dirty =
            state.profile.xp !== learningSave.xp ||
            state.profile.levelXp !== learningSave.levelXp ||
            cleared !== learningSave.cleared;
        const now = performance.now();
        if (dirty && (force || now - learningSave.savedAt >= LEARNING_SAVE_INTERVAL)) {
            Learning.save(learningStore, state.profile);
            learningSave = {
                xp: state.profile.xp,
                levelXp: state.profile.levelXp,
                cleared,
                savedAt: now,
            };
        }
        return state;
    }
    window.addEventListener('pagehide', () => syncLearning(true));
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) syncLearning(true);
    });
    const routeNames = { upper: '상단 전술 전선', bridge: '중앙 다리', supply: '하단 거인 전선' };
    const frontNames = { upper: '상단', bridge: '중앙', supply: '하단' };
    const goalHints = {
        upper: '출격 버튼을 왼쪽으로 밀어 상단으로 보내세요.',
        bridge: '출격 버튼을 눌러 중앙으로 보내세요.',
        supply: '출격 버튼을 오른쪽으로 밀어 하단으로 보내세요.',
    };
    let frontRoute = null;
    let rematchGoal = null;
    let match,
        series,
        localSide = 0;
    let battle,
        economy,
        editor,
        world,
        loop,
        level = 'normal',
        paused = false,
        ftue = null,
        kidsMode = false,
        adultMode = false;
    let lastHud = -Infinity,
        lastFrame = 0,
        modalPage = '',
        lastSound = {},
        endShown = false;
    let hintGoal,
        receiptUntil = 0,
        combinationReel = null;
    let researchBusy = false;
    let researchNotice = '',
        lastResearchResult = 0,
        lastTactic = 0,
        baseDanger = false,
        lastWizardRecruit = 0;
    let selectedRoute = 'bridge',
        routePreselected = false,
        aimRoute = null;
    let meterEnabled = params.get('perf') === '1';
    const frameIntervals = [];
    let meterAt = -Infinity;
    function showMeter(t, elapsed) {
        if (!meterEnabled) return;
        const panel = $('#frameMeter');
        if (panel.hidden) panel.hidden = false;
        if (elapsed > 0 && elapsed < 1000) {
            if (frameIntervals.length === 120) frameIntervals.shift();
            frameIntervals.push(elapsed);
        }
        if (t - meterAt < 300) return;
        meterAt = t;
        const stats = world.renderStats;
        const sorted = frameIntervals.slice().sort((a, b) => a - b);
        const p95 = sorted.length
            ? sorted[Math.ceil(sorted.length * 0.95) - 1].toFixed(1) + 'ms'
            : '측정 중';
        panel.textContent =
            (stats?.backend === 'webgl2'
                ? 'WebGL 2 · GPU 드로우 ' + stats.drawCalls + '회 · 쿼드 ' + stats.quads
                : 'Canvas 2D') +
            ' · 프레임 간격 p95 ' +
            p95 +
            ' · 시뮬 ' +
            NumoriMatch.tickRate +
            ' TPS · 표시 버퍼 ' +
            world.presentationStats.delayMs +
            'ms';
    }
    const formatTime = (t) => {
        const seconds = Math.floor(Math.round(t * 1000) / 1000);
        return [Math.floor(seconds / 60), seconds % 60]
            .map((n) => String(n).padStart(2, '0'))
            .join(':');
    };
    const active = () => !!battle && battle.winner < 0 && !paused && !modal.open;
    const currentScene = () => ({ battle, economy, routeCue: currentRouteCue() });
    function setPaused(value) {
        if (paused === value) return;
        paused = value;
        loop?.resetTiming();
        if (world && lastFrame) world.setPaused(value || learningHold, lastFrame);
    }
    function setLearningHold(value) {
        if (learningHold === value) return;
        learningHold = value;
        loop?.resetTiming();
        if (world && lastFrame) world.setPaused(paused || value, lastFrame);
    }
    function closePractice() {
        practiceSession?.destroy();
        practiceSession = null;
    }
    const button = (act, label, cls = '') =>
        '<button class="' + cls + '" data-act="' + act + '">' + label + '</button>';
    function setTitleModeSelection(expanded, focus = true) {
        const startButton = $('#titleScreen [data-act="gameStart"]');
        const tutorialButton = $('#titleScreen [data-act="tutorial"]');
        const choices = $('#titleModeChoices');
        startButton.setAttribute('aria-expanded', String(expanded));
        startButton.hidden = expanded;
        tutorialButton.hidden = expanded;
        choices.hidden = !expanded;
        if (focus)
            (expanded ? choices.querySelector('[data-act="chooseAi"]') : startButton).focus({
                preventScroll: true,
            });
    }
    function openPanel(title, body, page) {
        closePractice();
        modalPage = page;
        $('#modalTitle').textContent = title;
        $('#modalBody').innerHTML = body;
        modal.querySelector('header button').hidden = page === 'result';
        if (!modal.open) modal.showModal();
        modal.scrollTop = 0;
    }
    function closePanel() {
        if (['result', 'disconnected'].includes(modalPage)) return;
        if (modalPage === 'learning-intro') {
            returnToTitle();
            openLearningStages();
            return;
        }
        if (modalPage === 'pause') setPaused(false);
        closePractice();
        modal.close();
        modalPage = '';
    }
    function openLearningStages() {
        if (!$('#titleScreen').hidden) setTitleModeSelection(true, false);
        const profile = learningProfile();
        const progress = Learning.progress(profile);
        const xpText =
            progress.next === null
                ? '모든 스테이지 해금'
                : '진도 ' + progress.current + ' / ' + progress.next + ' XP';
        const renderStages = (mode) =>
            Learning.stages
                .filter((stage) => stage.mode === mode)
                .map((stage) => {
                    const n = stage.number;
                    const unlocked = Learning.canPlay(profile, n);
                    const cleared = profile.cleared.includes(n);
                    const state = !unlocked
                        ? 'Lv.' + n + ' 해금'
                        : cleared
                          ? '✓ 클리어'
                          : n === progress.level
                            ? '새 도전'
                            : '플레이 가능';
                    return (
                        '<button type="button" class="learning-stage' +
                        (unlocked && n === progress.level ? ' latest' : '') +
                        '" data-act="playStage" data-stage="' +
                        n +
                        '"' +
                        (unlocked ? '' : ' disabled') +
                        '><span class="stage-number">' +
                        n +
                        '</span><span class="stage-description"><strong>' +
                        stage.name +
                        '</strong><span class="stage-age">권장 만 ' +
                        stage.recommendedAge +
                        '세+</span><small>' +
                        Learning.curriculum(mode).routes(n).length +
                        '라인 · ' +
                        state +
                        '</small></span></button>'
                    );
                })
                .join('');
        openPanel(
            '캠페인',
            '<section class="learning-profile"><div><strong>Lv.' +
                progress.level +
                '</strong><span>' +
                xpText +
                '</span></div><div class="learning-bar" aria-hidden="true"><i style="width:' +
                progress.ratio * 100 +
                '%"></i></div><small>누적 ' +
                profile.xp.toLocaleString('ko-KR') +
                ' XP · 클리어 ' +
                profile.cleared.length +
                '/' +
                Learning.stages.length +
                '</small><small>덧셈부터 행렬까지. 권장 만 나이는 학습 수준 기준이며 나이 제한은 없어요.</small>' +
                (progress.next === null
                    ? ''
                    : '<small>최신 스테이지에서 150 XP를 모으면 다음 단계가 열려요.</small>') +
                '</section>' +
                button('learnBasics', '수 개념 연습', 'kc-open-practice') +
                '<h3 class="campaign-chapter">기초 연산 <small>1~7</small></h3>' +
                '<div class="learning-stages" aria-label="기초 연산 스테이지">' +
                renderStages('kids') +
                '</div><h3 class="campaign-chapter">확장·심화 연산 <small>8~' +
                Learning.stages.length +
                '</small></h3><div class="learning-stages" aria-label="확장·심화 연산 스테이지">' +
                renderStages('adult') +
                '</div>',
            'stages',
        );
        modal.querySelector('.learning-stage.latest')?.scrollIntoView({ block: 'nearest' });
    }
    function startCampaign(stage) {
        const lesson = Learning.stage(stage);
        if (!lesson || !Learning.canPlay(learningProfile(), stage)) return;
        const profile = learningProfile();
        if (
            Coach.introStages.includes(stage) &&
            !coaching.seen(stage) &&
            !profile.cleared.includes(stage) &&
            Learning.progress(profile).level === stage
        ) {
            openConceptPractice(stage);
            return;
        }
        start(false, lesson.mode === 'adult' ? 'adult' : true, stage);
    }
    function openConceptPractice(stage) {
        openPanel('숫자 친구 연습', '', 'learning-intro');
        practiceSession = Coach.mountLesson($('#modalBody'), stage, () => {
            coaching.finish(stage);
            start(false, true, stage);
        });
    }
    function menu() {
        const group = (name, label, actions) =>
            '<details class="menu-group" data-menu-section="' +
            name +
            '"><summary>' +
            label +
            '</summary><div class="modal-actions">' +
            actions +
            '</div></details>';
        openPanel(
            '경기 메뉴',
            '<div class="match-menu"><div class="modal-actions">' +
                button('resumeMatch', '▶ 계속하기', 'wide menu-continue') +
                (series ? '' : button('pause', 'Ⅱ 일시정지')) +
                button('help', '플레이 방법', series ? 'wide' : '') +
                '</div>' +
                group(
                    'settings',
                    '설정',
                    button('audio', '사운드 설정') +
                        button('meter', meterEnabled ? '렌더 성능 숨기기' : '렌더 성능 보기'),
                ) +
                group(
                    'match',
                    series ? '경기 종료' : '경기 변경',
                    series
                        ? button('askSurrender', '기권하기', 'wide')
                        : button('restart', '다시 시작') +
                              (kidsMode ? button('stages', '스테이지 선택') : '') +
                              button('leave', '메인 화면', kidsMode ? 'wide' : ''),
                ) +
                '</div>',
            'menu',
        );
        if (series && NumoriLobby.opponent) {
            const name = document.createElement('p');
            name.textContent = '상대 · ' + NumoriLobby.opponent;
            $('#modalBody .match-menu').prepend(name);
        }
    }
    function soundPanel() {
        const s = audio.settings;
        openPanel(
            '사운드 설정',
            '<label class="sound-row">전체 음량<input data-setting="volume" type="range" min="0" max="1" step=".05" value="' +
                s.volume +
                '"></label><label>배경 음악<input data-setting="music" type="checkbox" ' +
                (s.music ? 'checked' : '') +
                '></label><label>음소거<input data-setting="mute" type="checkbox" ' +
                (s.mute ? 'checked' : '') +
                '></label>',
            'audio',
        );
    }
    function help() {
        if (economy?.kidsMode) {
            openPanel(
                '학습 모드 플레이 방법',
                '<div class="help-simple">' +
                    '<p><b>① 숫자 두 개</b><span>중앙 수식의 빈칸을 눌러 목표와 같은 결과를 만드세요.</span></p>' +
                    (adultMode
                        ? '<p><b>② 첫 문제</b><span>빛나는 숫자를 순서대로 누르면 완성됩니다.</span></p>'
                        : '<p><b>② 힌트</b><span>수를 세어 보고 어려우면 힌트를 눌러요. 그림부터 정답까지 차례로 볼 수 있어요.</span></p>') +
                    '<p><b>③ 출격</b><span>적 유닛·타워·본진을 처치하면 XP를 얻어요. 최신 스테이지에서 150 XP를 모으면 다음 단계 하나가 열려요.</span></p>' +
                    '</div>',
                'help',
            );
            return;
        }
        const strategy = !economy || economy.strategyEnabled;
        const fixed = NumoriFormulaModes.get(match?.formulaMode)?.operator;
        const answering = editor?.answerMode;
        const example = fixed === 'mul' ? '목표 24 → 3 × 8 = 24' : '목표 10 → 5 + 5 = 10';
        openPanel(
            '플레이 방법',
            '<div class="help-simple">' +
                '<p class="help-win"><b>목표</b> 적 본진을 먼저 부수세요!</p>' +
                (answering
                    ? '<p><b>① 답 풀기</b><span>식의 답을 입력하고 출격하세요. 틀려도 같은 문제를 다시 풀 수 있어요.</span></p>'
                    : '<p><b>① 목표 숫자 맞히기</b><span>' +
                      (fixed ? '숫자 두 개를 골라요. ' : '') +
                      example +
                      '</span></p>') +
                (strategy
                    ? (answering
                          ? '<p><b>② 병종 선택</b><span>병종을 눌러 바꿔요. 정답이면 3배.</span></p>'
                          : '<p><b>② 병종 선택</b><span>식이 없거나 틀리면 병종을 골라요. 정답이면 3배.</span></p>') +
                      '<p><b>③ 출격</b><span>탭: 중앙 · 좌우: 상단/하단 · 위: 조합 준비.</span></p>' +
                      '<p><b>④ 연구</b><span>연구를 누르고 병종에서 놓기.</span></p>'
                    : '<p><b>② 출격하기</b><span>정답이면 병사가 더 많이 나와요. 전투는 자동!</span></p>' +
                      '<p><b>③ 전선 고르기</b><span>출격 버튼을 왼쪽으로 밀면 상단, 오른쪽은 하단. 누르면 중앙.</span></p>') +
                '<details class="help-more"><summary>다른 버튼</summary>' +
                (fixed ? '' : '<p><b>식 담기</b> · 만든 식 보관</p>') +
                (strategy
                    ? '<p><b>조합 준비</b> · 출격을 위로 밀면 등호 없이 준비. 대기 슬롯은 단독 출격.</p>'
                    : '<p><b>병력 준비</b> · 등호 없이 미리 준비, 출격 시 등호 사용</p>') +
                '<p><b>일꾼 배정</b> · 광산 일꾼 조절</p>' +
                '</details>' +
                (kidsMode
                    ? '<p><b>캠페인</b><span>전투 XP는 모두 누적돼요. 최신 스테이지에서 150 XP를 모으면 다음 단계 하나가 열려요.</span></p>'
                    : '') +
                '</div>',
            'help',
        );
    }
    function enemyLead() {
        const enemyCounts = battle?.counts[1 - localSide];
        if (!enemyCounts) return null;
        let lead = null;
        let largest = 0;
        for (const type of Object.keys(Battle.roles)) {
            const waves = enemyCounts[type] / Economy.config.baseBatch[type];
            if (waves <= largest) continue;
            lead = type;
            largest = waves;
        }
        return lead;
    }
    function showEnemyForces() {
        const view = $('#enemyForces');
        const enemy = 1 - localSide;
        const giant = Object.keys(Battle.giants).find(
            (kind) => battle.giantCounts[enemy][kind] > 0,
        );
        const special =
            battle.counts[enemy].wizard > 0
                ? 'wizard'
                : Battle.specialKeys.find((kind) => battle.counts[enemy][kind] > 0);
        const type = giant ?? special ?? enemyLead();
        view.hidden = type === null;
        if (type === null) return;
        if (view.dataset.unit !== type) {
            view.dataset.unit = type;
            const canvas = view.querySelector('canvas');
            const label = giant ? '적 거인' : special ? '적 특수 병종' : '적 주력 병종';
            view.querySelector('small').textContent = label;
            view.setAttribute('aria-label', label);
            if (giant) NumoriWorld.giantPortrait(canvas, type, 1);
            else NumoriWorld.portrait(canvas, type, 1);
        }
        const name = giant ? Battle.giants[type].name : Battle.allTypes[type].name;
        const count = giant ? battle.giantCounts[enemy][type] : battle.counts[enemy][type];
        view.querySelector('strong').textContent = name + ' ' + count + '마리';
    }
    function unitGuide() {
        if (!economy || economy.strategyEnabled) {
            openPanel(
                '병종표',
                '<p>수식 입력 전·오답이면 병종 선택 버튼을 사용하세요. 현재 병종 표시를 눌러도 변경할 수 있어요.</p><ul class="unit-key">' +
                    globalThis.NumoriUnitPicker.types
                        .map(
                            (id) =>
                                '<li><b>' +
                                Battle.types[id].name +
                                '</b><span>' +
                                Battle.roles[id].description +
                                '</span><small>기본 ' +
                                Economy.config.baseBatch[id] +
                                '마리 · 연구 Lv.' +
                                (battle?.researchLevels[localSide][id] ?? 0) +
                                '</small></li>',
                        )
                        .join('') +
                    '</ul><h3>특수 병종 · 조합</h3><ul class="unit-key">' +
                    Battle.specialKeys
                        .map(
                            (id) =>
                                '<li><b>' +
                                Battle.specialTypes[id].name +
                                '</b><span>' +
                                Battle.specialTypes[id].description +
                                '</span><small>' +
                                Battle.specialTypes[id].count +
                                '마리 · 친화 ' +
                                Battle.specialTypes[id].affinity
                                    .map((type) => Battle.types[type].name)
                                    .join(' / ') +
                                '</small></li>',
                        )
                        .join('') +
                    '</ul>',
                'units',
            );
            return;
        }
        const rules = [
            ['charger', '두 자리 이상 제곱수', '16, 25, 36'],
            ['thrower', '두 자리 이상 소수', '11, 13, 17'],
            ['spear', '10의 배수', '10, 20, 30'],
            ['shield', '3의 배수', '6, 12, 15'],
            ['archer', '나머지 자연수', '5, 8, 14'],
        ];
        openPanel(
            '병종표',
            '<p>계산 결과에 따라 병종이 정해져요. 위쪽 조건부터 확인해요.</p><ul class="unit-key">' +
                rules
                    .map(
                        ([id, rule, examples]) =>
                            '<li><b>' +
                            Battle.types[id].name +
                            '</b><span>' +
                            rule +
                            '</span><small>' +
                            examples +
                            ' · 기본 ' +
                            Economy.config.baseBatch[id] +
                            '명</small></li>',
                    )
                    .join('') +
                '</ul>',
            'units',
        );
    }
    function showFieldReceipt(detail, title, kind = 'summon') {
        const receipt = $('#launchReceipt');
        receipt.dataset.kind = kind;
        receipt.firstElementChild.textContent = detail;
        receipt.lastElementChild.textContent = title;
        receipt.hidden = false;
        receiptUntil = battle.time + (kind === 'capture' ? 1.8 : 2.4);
    }
    function updateCombinationReceipt() {
        if (!combinationReel) return;
        const r = combinationReel,
            el = $('#combinationReceipt');
        const tick = battle.tick;
        if (tick >= r.end + Math.ceil(Battle.settings.tickRate * 1.8)) {
            combinationReel = null;
            el.hidden = true;
            return;
        }
        const reveal = tick >= r.end;
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const frame =
            reveal || reduced
                ? -1
                : Math.floor(
                      Math.pow(Math.max(0, (tick - r.start) / (r.end - r.start)), 0.55) * 15,
                  );
        if (frame === r.shown && reveal === r.revealed) return;
        r.shown = frame;
        r.revealed = reveal;
        const keys = Battle.specialKeys;
        const middle = frame < 0 ? keys.indexOf(r.type) : frame % keys.length;
        el.querySelectorAll('canvas').forEach((c, i) =>
            world.portrait(c, keys[(middle + i - 1 + keys.length) % keys.length], 0),
        );
        el.classList.toggle('revealed', reveal || reduced);
        el.querySelector('strong').textContent = reveal
            ? Battle.allTypes[r.type].name + ' ' + r.count + '마리 출격!'
            : reduced
              ? Battle.allTypes[r.type].name + ' ' + r.count + '마리 확정'
              : '특수 병력 조합 중…';
        if (reveal) audio.play('bonus');
    }
    function showLaunchReceipt(outcome) {
        if (outcome.combination) {
            const el = $('#combinationReceipt');
            const start = battle.tick;
            combinationReel = {
                type: outcome.unitType,
                count: outcome.actual,
                start,
                end: outcome.revealTick ?? start + 8,
                shown: null,
                revealed: false,
            };
            el.querySelector('.combination-materials').textContent = outcome.materials
                .map((type) => Battle.types[type].name)
                .join(' + ');
            el.hidden = false;
            $('#launchReceipt').hidden = true;
            updateCombinationReceipt();
            return;
        }
        showFieldReceipt(
            routeNames[outcome.route] + ' · 이동 중',
            Battle.allTypes[outcome.unitType].name +
                ' ' +
                outcome.actual +
                '마리 출격' +
                (outcome.elite ? ' · 정예' : '') +
                (outcome.overclock ? ' · 오버클럭' : ''),
            outcome.route,
        );
    }
    function presentLaunch(outcome, followOpening) {
        if (!kidsMode && !economy.researchPractice) frontRoute = outcome.route;
        audio.play(outcome.matched || outcome.elite || outcome.overclock ? 'bonus' : 'spawn');
        closeHint();
        const firstGuided = ftue?.onLaunch(outcome);
        if (!ftue?.showingOpening) {
            if (outcome.combination) world.followDeployment(outcome.route, outcome.unitType);
            else if (followOpening) world.followFirstDeployment();
            else world.followDeployment(outcome.route);
        }
        if (firstGuided && !outcome.combination) return;
        if (outcome.waves)
            showFieldReceipt(
                routeNames[outcome.route] + ' · 이동 중',
                outcome.actual +
                    '마리 함께 출격' +
                    (outcome.overclock ? ' · 오버클럭' : '') +
                    (outcome.elite ? ' · 정예' : ''),
                outcome.route,
            );
        else showLaunchReceipt(outcome);
    }
    function closeHint() {
        editor?.closeHint?.();
    }
    function showHint(reveal = false, focus = false) {
        if (!active() || !editor?.showHint) return;
        const goal = economy.sides[localSide].targets.summon;
        const solution = economy.summonHint(localSide, editor.otherCosts());
        const showSolution = reveal && Boolean(solution);
        let message = '지금 가진 블록으로 짧은 식을 찾지 못했어요.';
        if (goal == null) message = '일꾼이 블록을 가져오면 새 목표가 나와요.';
        if (solution) {
            let first = solution;
            while (first.type === 'op') first = first.args[0];
            message = showSolution
                ? MathCore.format(solution) + ' = ' + goal
                : (Economy.summonClue(solution, goal) ??
                  '첫 숫자 ' + first.key + '부터 시작해 보세요.');
        }
        hintGoal = goal;
        editor.showHint(message, {
            canReveal: Boolean(solution && !reveal),
            solution: showSolution,
            focus: focus || reveal,
        });
    }
    function cleanView() {
        closePractice();
        Coach.stopVoice();
        learningHold = false;
        kidsMode = false;
        adultMode = false;
        learningSave = null;
        $('#campaignHud').hidden = true;
        researchNotice = '';
        researchBusy = false;
        lastResearchResult = lastTactic = lastWizardRecruit = 0;
        baseDanger = false;
        $('#campaignHud').removeAttribute('data-level');
        $('#gameScreen').classList.remove('kids-mode', 'adult-mode', 'free-campaign');
        delete $('#gameScreen').dataset.kidsRouteCount;
        ftue?.destroy();
        ftue = null;
        $('#guide').hidden = true;
        closeHint();
        receiptUntil = 0;
        combinationReel = null;
        $('#combinationReceipt').hidden = true;
        frameIntervals.length = 0;
        meterAt = -Infinity;
        $('#frameMeter').hidden = true;
        $('#launchReceipt').hidden = true;
        frontRoute = null;
        rematchGoal = null;
        delete $('#frontStatus').dataset.rematchGoal;
        $('#frontStatus').hidden = true;
        loop?.stop();
        editor?.destroy();
        world?.destroy();
        battle = economy = editor = world = loop = null;
        if (modal.open) modal.close();
        modalPage = '';
    }
    function cleanup() {
        syncLearning(true);
        const previousSeries = series;
        series = null;
        previousSeries?.close();
        match?.close();
        match = null;
        cleanView();
        localSide = 0;
    }
    function returnToTitle() {
        cleanup();
        setTitleModeSelection(false, false);
        $('#gameScreen').hidden = true;
        $('#titleScreen').hidden = false;
        titleShowcase.start();
    }
    const dockedTools = matchMedia(
        '(min-height: 365px) and (max-height: 500px) and (orientation: landscape)',
    );
    const compactDockedTools = matchMedia(
        '(min-height: 390px) and (max-height: 500px) and (orientation: landscape)',
    );
    function placeFieldTools() {
        const bar = $('.field-tools');
        const dock = economy?.strategyEnabled ? compactDockedTools : dockedTools;
        const inDesk = dock.matches && !$('#gameScreen').classList.contains('field-focused');
        const host = $(inDesk ? '#fieldToolsDock' : '.field');
        if (bar.parentNode !== host) host.appendChild(bar);
    }
    dockedTools.addEventListener('change', placeFieldTools);
    compactDockedTools.addEventListener('change', placeFieldTools);
    function fieldFocus(expanded) {
        $('#gameScreen').classList.toggle('field-focused', expanded);
        const control = $('[data-act="fieldFocus"]');
        control.setAttribute('aria-expanded', String(expanded));
        control.setAttribute('aria-label', expanded ? '작업대 열기' : '전장 크게');
        control.title = expanded ? '작업대 열기' : '전장 크게';
        control.querySelector('.field-tool-label').textContent = expanded ? '작업대' : '확대';
        placeFieldTools();
    }
    async function loadArt() {
        const rigImage = $('#rigImage');
        const environmentImage = $('#environmentImage');
        const specialRigImage = $('#specialRigImage');
        const wizardRigImage = $('#wizardRigImage');
        if (
            ![rigImage, environmentImage, specialRigImage, wizardRigImage].every(
                (image) => image.complete,
            )
        )
            await Promise.all([
                rigImage.decode(),
                environmentImage.decode(),
                specialRigImage.decode(),
                wizardRigImage.decode(),
            ]);
        if (
            !rigImage.naturalWidth ||
            !globalThis.NumoriRigData ||
            !specialRigImage.naturalWidth ||
            !globalThis.NumoriSpecialRigData ||
            !wizardRigImage.naturalWidth ||
            !globalThis.NumoriWizardRigData ||
            !globalThis.NumoriSpecialMotion ||
            environmentImage.naturalWidth !== 1024 ||
            environmentImage.naturalHeight !== 512
        )
            throw new Error('전장 그림을 불러오지 못했습니다.');
        globalThis.NumoriRigImage = rigImage;
        globalThis.NumoriSpecialRigImage = specialRigImage;
        globalThis.NumoriWizardRigImage = wizardRigImage;
        globalThis.NumoriEnvironmentImage = environmentImage;
    }
    function failedMatch(reason) {
        if (battle?.winner >= 0 && !endShown) result();
        const played = !!battle,
            finished = endShown;
        if (!played) {
            cleanup();
            NumoriLobby.showError(reason);
            return;
        }
        series?.close();
        match?.close();
        series = match = null;
        loop?.stop();
        paused = true;
        if (finished) {
            const again = $('[data-act="rematch"]');
            if (again) {
                again.disabled = true;
                again.textContent = '상대가 나갔습니다';
            }
        } else {
            openPanel(
                '연결 종료',
                '<p></p><div class="modal-actions">' +
                    button('leave', '메인 화면', 'wide') +
                    '</div>',
                'disconnected',
            );
            $('#modalBody p').textContent = reason;
        }
    }
    function makeMatch(
        role,
        send = () => false,
        tutorial = false,
        kids = false,
        stage = 1,
        formulaMode,
        goalRoute = null,
    ) {
        const seed = params.has('seed')
            ? Number(params.get('seed')) >>> 0
            : crypto.getRandomValues(new Uint32Array(1))[0];
        const answerMode =
            role === 'solo' &&
            !tutorial &&
            !kids &&
            answerPresets.has(aiFormulaMode.value) &&
            answerPresets.get(aiFormulaMode.value) === formulaMode;
        const instance = NumoriMatch.create({
            role,
            seed,
            difficulty: kids || tutorial ? 'easy' : level,
            formulaMode,
            gentleStart:
                role === 'solo' &&
                !tutorial &&
                !kids &&
                !answerMode &&
                globalThis.NumoriFTUE.firstTime(params),
            researchPractice: role === 'solo' && tutorial && !kids,
            kidsMode: role === 'solo' && kids,
            learningStage: stage,
            learningProfile: kids ? learningProfile() : {},
            send,
            reservations: (side) => (side === localSide ? (editor?.reservations() ?? {}) : {}),
            onStart: () => {
                if (match !== instance) return;
                loadArt()
                    .then(() => {
                        if (match === instance && role !== 'solo')
                            return NumoriLobby.beforeStart(instance.formulaMode);
                    })
                    .then(() => {
                        if (match !== instance) return;
                        cleanView();
                        if (role !== 'solo') NumoriLobby.enterGame();
                        enterMatch(instance, tutorial, kids, goalRoute, answerMode);
                    })
                    .catch(() => {
                        if (match === instance) failedMatch('전장을 준비하지 못했습니다.');
                    });
            },
            onFailure: (reason) => {
                if (match === instance) failedMatch(reason);
            },
        });
        match = instance;
        return instance;
    }
    function start(tutorial = false, kids = false, stage = 1, formulaMode, goalRoute = null) {
        if (kids && !Learning.canPlay(learningProfile(), stage)) return;
        cleanup();
        makeMatch('solo', undefined, tutorial, kids, stage, formulaMode, goalRoute).open();
    }
    function enterMatch(instance, tutorial, kids, goalRoute, answerMode) {
        titleShowcase.stop();
        setTitleModeSelection(false, false);
        kidsMode = !!kids;
        adultMode = kids === 'adult';
        const curriculum = adultMode ? globalThis.NumoriAdult : globalThis.NumoriKids;
        battle = instance.battle;
        economy = instance.economy;
        rematchGoal = goalRoute;
        if (rematchGoal) $('#frontStatus').dataset.rematchGoal = rematchGoal;
        localSide = instance.side;
        const formulaMode = NumoriFormulaModes.get(instance.formulaMode);
        if (kidsMode) {
            const profile = instance.learning.profile;
            learningSave = {
                xp: profile.xp,
                levelXp: profile.levelXp,
                cleared: profile.cleared.join(','),
                savedAt: performance.now(),
            };
        }
        paused = false;
        endShown = false;
        lastHud = -Infinity;
        lastFrame = 0;
        lastSound = {};
        selectedRoute = 'bridge';
        routePreselected = false;
        aimRoute = null;
        $('#titleScreen').hidden = true;
        $('#gameScreen').hidden = false;
        $('#gameScreen').classList.toggle('kids-mode', economy.kidsMode);
        $('#gameScreen').classList.toggle('adult-mode', economy.adultMode);
        $('#gameScreen').classList.toggle('free-campaign', economy.freeCampaign);
        $('#campaignHud').hidden = !economy.freeCampaign;
        fieldFocus(false);
        const combatAudio = audio.combatFeedback();
        world = NumoriWorld.mount($('#world'), {
            onDamage(view, visible) {
                combatAudio(view, visible);
                ftue?.onDamage(view);
            },
            localSide,
            role: instance.role,
            layout: battle.layout,
            widerCombatView: !kidsMode && !tutorial,
        });
        // Prepared orders share one HUD/navigation path, whether released singly or together.
        const finishPrepared = (p, followOpening) => {
            if (p?.ok && match === instance) {
                if (economy.sides[localSide].held.length === 0) {
                    selectedRoute = 'bridge';
                    routePreselected = false;
                }
                presentLaunch(p, followOpening);
            }
            return p;
        };
        editor = economy.kidsMode
            ? globalThis.NumoriKidsEditor.mount($('#editor'), {
                  curriculum,
                  adult: adultMode,
                  target: () => ({
                      question: economy.sides[localSide].adultQuestion,
                      goal: economy.sides[localSide].targets.summon,
                      op: economy.sides[localSide].kidOp,
                      stage: economy.sides[localSide].kidStage,
                      progress: instance.learning.progress,
                      solved: economy.sides[localSide].stats.hits,
                      sample: economy.sides[localSide].summonWitness,
                      inventory: economy.sides[localSide].inventory,
                  }),
                  active,
                  route: () => aimRoute ?? selectedRoute,
                  routeName: (route) => routeNames[route],
                  onAim(route) {
                      aimRoute = route;
                      editor?.refresh();
                  },
                  preview: (ast, reservations, route) =>
                      economy.preview(localSide, 'summon', ast, reservations, route),
                  produce(ast, reservations, route) {
                      if (!active()) return { ok: false, reason: '경기를 재개하세요.' };
                      if (!Object.hasOwn(battle.layout.routes, route))
                          return { ok: false, reason: '이 스테이지에 존재하지 않는 전선이에요.' };
                      const opening = economy.sides[localSide].stats.firstProduction === null;
                      const finish = (outcome) => {
                          if (outcome?.ok && match === instance) {
                              selectedRoute = 'bridge';
                              routePreselected = false;
                              audio.play(
                                  outcome.matched || outcome.elite || outcome.overclock
                                      ? 'bonus'
                                      : 'spawn',
                              );
                              if (opening) world.followFirstDeployment();
                              else world.followDeployment(outcome.route);
                              showLaunchReceipt(outcome);
                              closeHint();
                          }
                          return outcome;
                      };
                      const result = instance.produce(ast, reservations, route);
                      return result && typeof result.then === 'function'
                          ? result.then(finish)
                          : finish(result);
                  },
                  onLearningHold: setLearningHold,
                  onSuccess: (_, learningOutcome) => {
                      if (!adultMode)
                          coaching.record(economy.sides[localSide].kidStage, learningOutcome);
                  },
                  onExact: () => audio.play('ready'),
                  onTier: (tier) => audio.play(tier),
                  onLevelUp: () => audio.play('bonus'),
                  onChange: () => {
                      audio.play('pick');
                      lastHud = -Infinity;
                  },
              })
            : NumoriEditor.mount($('#editor'), {
                  freeUnits: economy.strategyEnabled,
                  formulaMode,
                  answerQuestion: answerMode ? () => economy.sides[localSide].summonWitness : null,
                  researchView,
                  unitLevel: (type) => battle.researchLevels[localSide][type],
                  onResearchAction: researchAction,
                  onResearchInput: () => {
                      audio.play('pick');
                      ftue?.refresh();
                  },
                  onPickerOpen: () => ftue?.refresh(),
                  onResearchCorrect: () => audio.play('ready'),
                  inventory: () => economy.sides[localSide].inventory,
                  equalsState: () => economy.equalsState(localSide),
                  selectedRoute: () => aimRoute ?? selectedRoute,
                  routeName: (route) => routeNames[route],
                  onAim(route) {
                      aimRoute = route;
                      editor?.refresh();
                  },
                  targetGoal: () => economy.sides[localSide].targets.summon,
                  summonReview: (result, reserved) =>
                      economy.summonReview(localSide, result, reserved),
                  held: () => economy.sides[localSide].held,
                  heldCount: (slot) => economy.heldCount(localSide, slot),
                  accuracy: () => economy.sides[localSide].accuracy,
                  eliteReady: () => economy.sides[localSide].eliteReady,
                  boostUntil: () => economy.sides[localSide].boostUntil,
                  matchTime: () => economy.time,
                  active,
                  unitMatchup: (type) => {
                      const enemy = enemyLead();
                      if (!enemy) return '';
                      if (type === 'spear' && enemy === 'charger') return '돌격 저지';
                      if (type === 'shield' && enemy === 'archer') return '화살 방어';
                      if (Battle.roles?.[type]?.strongAgainst?.includes(enemy))
                          return Battle.types[enemy].name + '에 유리';
                      if (Battle.roles?.[enemy]?.strongAgainst?.includes(type))
                          return Battle.types[enemy].name + ' 주의';
                      return '';
                  },
                  preview: (ast, res, route, type, forHold = false) =>
                      economy.preview(localSide, 'summon', ast, res, route, forHold, type),
                  produce: (ast, res, route, type) => {
                      if (!active()) return { ok: false, reason: '경기를 재개하세요.' };
                      const followOpening =
                          economy.sides[localSide].stats.firstProduction === null &&
                          !routePreselected;
                      const finish = (p) => {
                          if (p?.ok && match === instance) {
                              selectedRoute = 'bridge';
                              routePreselected = false;
                              presentLaunch(p, followOpening);
                          }
                          return p;
                      };
                      const p = instance.produce(ast, res, route, type);
                      return p && typeof p.then === 'function' ? p.then(finish) : finish(p);
                  },
                  hold: (ast, res, type) => {
                      if (!active()) return { ok: false, reason: '경기를 재개하세요.' };
                      const finish = (p) => {
                          if (p?.ok && match === instance) {
                              audio.play('merge');
                              closeHint();
                              lastHud = -Infinity;
                          }
                          return p;
                      };
                      const p = instance.hold(ast, res, type);
                      return p && typeof p.then === 'function' ? p.then(finish) : finish(p);
                  },
                  release: (slot, route) => {
                      if (!active()) return { ok: false, reason: '경기를 재개하세요.' };
                      const followOpening =
                          economy.sides[localSide].stats.firstProduction === null &&
                          !routePreselected;
                      const result = instance.release(slot, route);
                      const finish = (p) => finishPrepared(p, followOpening);
                      return result && typeof result.then === 'function'
                          ? result.then(finish)
                          : finish(result);
                  },
                  releaseAll: (route) => {
                      if (!active()) return { ok: false, reason: '경기를 재개하세요.' };
                      const followOpening =
                          economy.sides[localSide].stats.firstProduction === null &&
                          !routePreselected;
                      const result = instance.releaseAll(route);
                      const finish = (p) => finishPrepared(p, followOpening);
                      return result && typeof result.then === 'function'
                          ? result.then(finish)
                          : finish(result);
                  },
                  onExact: () => audio.play('ready'),
                  onTier: (tier) => audio.play(tier),
                  onChange: (ast) => {
                      if (ast) audio.play(ast.type === 'op' ? 'merge' : 'pick');
                      ftue?.onExpression(ast);
                      lastHud = -Infinity;
                  },
              });
        $('#mines').innerHTML = Object.entries(mines)
            .map(
                ([k, n]) =>
                    '<div class="mine" data-mine="' +
                    k +
                    '"><span>' +
                    n +
                    '</span><button data-delta="-1" aria-label="' +
                    n +
                    ' 일꾼 감소">−</button><b></b><button data-delta="1" aria-label="' +
                    n +
                    ' 일꾼 증가">+</button></div>',
            )
            .join('');
        $('#laborPanel').hidden = true;
        $('[data-act="labor"]').setAttribute('aria-expanded', 'false');
        const showFTUE =
            economy.freeCampaign ||
            (!kidsMode &&
                !answerMode &&
                (tutorial ||
                    (instance.role === 'solo' && globalThis.NumoriFTUE.firstTime(params))));
        ftue = showFTUE
            ? globalThis.NumoriFTUE.create({
                  screen: $('#gameScreen'),
                  guide: $('#guide'),
                  editor,
                  economy,
                  side: localSide,
                  route: () => aimRoute ?? selectedRoute,
                  routeName: (route) => routeNames[route],
                  onOpening: (formation) => world.followFirstDeployment(formation),
                  onOpeningEnd: () => world.finishFirstDeployment(),
                  guided: economy.freeCampaign,
                  practice: economy.researchPractice,
                  fixedOperator: formulaMode.operator,
              })
            : null;
        $('#guide').hidden = !ftue;
        hud();
        const input = new Uint8Array(0);
        let presentationReady = false;
        loop = NumoriGameKit.createLoop({
            session: {
                profile: { tickRate: NumoriMatch.tickRate, maxCatchupSteps: 4 },
                get pace() {
                    return instance.pace;
                },
                poll() {},
                releaseInput() {},
                advance() {
                    return step();
                },
            },
            frame: { minHz: 60 },
            backlogPolicy: 'defer',
            getInput: () => input,
            canAdvance: () => !paused && !learningHold && battle.winner < 0,
            onAdvance(result, submission, tickTimeMs) {
                if (result.status !== 'advanced') return;
                world.capture(currentScene(), tickTimeMs);
                presentationReady = true;
            },
            render: ({ frameTimeMs: t }) => {
                if (!presentationReady) {
                    world.resetPresentation(currentScene(), t);
                    presentationReady = true;
                }
                world.render(
                    currentScene(),
                    lastFrame ? Math.min(0.12, (t - lastFrame) / 1000) : 0,
                    t,
                );
                updateCombinationReceipt();
                showMeter(t, lastFrame ? t - lastFrame : 0);
                lastFrame = t;
                if (battle.winner >= 0 && !endShown) result();
                if (t - lastHud > 180) {
                    hud();
                    lastHud = t;
                }
                if (!paused && !learningHold && battle.winner < 0) audio.music(battle.time);
            },
        });
        loop.start();
    }
    function step() {
        if (paused || learningHold || battle.winner >= 0) return { status: 'held' };
        const progress = match.step();
        if (progress.status === 'advanced') ftue?.advanceOpening();
        if (kidsMode) syncLearning();
        if (receiptUntil && battle.time >= receiptUntil) {
            $('#launchReceipt').hidden = true;
            receiptUntil = 0;
        }
        if (battle.winner >= 0) result();
        return progress;
    }
    const enemyTower = (route) => battle.towers[1 - localSide][route];
    const towerGoalProgress = () => (enemyTower(rematchGoal).hp <= 0 ? '1/1' : '0/1');
    function nextTowerGoal() {
        if (
            match?.role !== 'solo' ||
            kidsMode ||
            economy.researchPractice ||
            battle.bases.every((base) => base.hp > 0)
        )
            return null;
        if (rematchGoal && enemyTower(rematchGoal).hp > 0) return { route: rematchGoal };

        const routes = battle.layout.activeRoutes;
        const dispatches = economy.sides[localSide].stats.byRoute;
        const used = routes.filter((route) => dispatches[route] > 0);
        if (used.length !== 1) return null;
        const route = routes.find(
            (candidate) => candidate !== used[0] && enemyTower(candidate).hp > 0,
        );
        return route ? { route, from: used[0] } : null;
    }
    function rematchGoalMarkup(offer) {
        const progress = rematchGoal ? towerGoalProgress() : null;
        const achieved = progress === '1/1';
        const result = progress
            ? '<p class="rematch-goal-result" data-achieved="' +
              achieved +
              '">' +
              (achieved ? '도전 달성' : '도전 결과') +
              ' · ' +
              frontNames[rematchGoal] +
              ' 타워 ' +
              progress +
              '</p>'
            : '';
        if (!offer) return result;
        const reason = offer.from
            ? '<p>이번 판에 출격한 전선은 ' + routeNames[offer.from] + ' 한 곳이었어요.</p>'
            : '';
        return (
            result +
            '<section class="rematch-goal" aria-label="다음 판 도전">' +
            '<small>다음 판 도전</small><strong>' +
            frontNames[offer.route] +
            ' 타워 1개 부수기</strong>' +
            reason +
            '<p class="rematch-goal-hint">' +
            goalHints[offer.route] +
            '</p>' +
            button('goalRematch', '이 목표로 재경기') +
            '</section>'
        );
    }
    // One sentence about the player's best moment, so the result is not only a table.
    function resultHighlight(st) {
        const towers = battle.stats.towerLosses[1 - localSide];
        if (st.comboPeak >= 3) return '✨ 연속 ' + st.comboPeak + '번 정확히 맞혔어요!';
        if (towers >= 1) return '✨ 적 타워 ' + towers + '개를 무너뜨렸어요!';
        if (st.hits >= 1) return '✨ 정확히 맞힌 목표 ' + st.hits + '번!';
        return '';
    }
    function result() {
        if (endShown) return;
        endShown = true;
        const won = battle.winner === localSide,
            s = economy.sides[localSide],
            st = s.stats;
        const learning = syncLearning(true);
        let learningResult = '';
        if (learning) {
            const { earned, progress, initialLevel, stage, levelGain } = learning;
            const unlocked = progress.level > initialLevel;
            learningResult =
                '<section class="learning-result"><strong>스테이지 ' +
                stage +
                (won ? ' 클리어!' : ' 도전 종료') +
                '</strong><dl><dt>적 유닛 ' +
                earned.kills +
                '마리 처치</dt><dd>+' +
                earned.unitXp +
                ' XP</dd><dt>적 타워 ' +
                earned.towers +
                '개 파괴</dt><dd>+' +
                earned.towerXp +
                ' XP</dd><dt>적 본진 파괴</dt><dd>+' +
                earned.baseXp +
                ' XP</dd></dl><div class="learning-total"><span>획득 XP</span><strong>+' +
                earned.total +
                '</strong></div><small>진도 반영 +' +
                levelGain +
                ' XP · 누적 ' +
                learning.profile.xp.toLocaleString('ko-KR') +
                ' XP</small><p>Lv.' +
                progress.level +
                (unlocked
                    ? ' · 스테이지 ' + progress.level + ' 해금!'
                    : stage < progress.level
                      ? ' · 재도전 XP 누적 완료'
                      : ' · 진도 저장 완료') +
                '</p></section>';
            if (stage <= 7) {
                const counts = coaching.stats(stage);
                learningResult +=
                    '<section class="learning-result"><strong>이 판의 누적 연습</strong><dl><dt>힌트 없이 한 번에</dt><dd>' +
                    counts.independent +
                    '회</dd><dt>다시 풀어 정답</dt><dd>' +
                    counts.retried +
                    '회</dd><dt>도움 받아 정답</dt><dd>' +
                    counts.assisted +
                    '회</dd></dl><small>연습 기록은 전투 XP와 별개예요.</small></section>';
            }
        }
        audio.play('destroy');
        audio.play(won ? 'win' : 'lose');
        const rows = [
            ['경기 시간', formatTime(battle.time)],
            ['총 출격 병력', st.produced],
            ...(battle.station
                ? [['확보한 거인', battle.station.recruits[localSide] + '마리']]
                : []),
            [
                '파괴한 적 타워',
                battle.stats.towerLosses[1 - localSide] +
                    ' / ' +
                    Object.keys(battle.towers[1 - localSide]).length,
            ],
            ['최대 동시 병력', st.maxArmy],
            [
                '병종별 출격',
                Object.keys(Battle.allTypes)
                    .filter((k) => st.byType[k] > 0)
                    .map((k) => Battle.allTypes[k].name + ' ' + st.byType[k])
                    .join(' · '),
            ],
            ['정확히 맞힌 목표', st.hits],
            ['최대 연속 정답', st.comboPeak + '회'],
            ['출격 예약', st.heldWaves + '회'],
            ['정예 출격', st.eliteWaves + '회'],
            ['오버클럭', st.overclockWaves + '회'],
            [
                economy.adultMode ? '최대 병종 판정 기준' : '가장 큰 계산 결과',
                Number(st.maxValue.toPrecision(7)),
            ],
            ['한 번에 출격한 최대 병력', st.maxBatch],
            ['상한 초과 제외', st.waste],
            [
                '사용한 연산자',
                Object.entries(st.operators)
                    .map(
                        ([k, n]) =>
                            (MathCore.ops[k]?.symbol ?? globalThis.NumoriAdult.symbol[k] ?? k) +
                            ' ×' +
                            n,
                    )
                    .join(' · ') || '없음',
            ],
        ];
        const offer = nextTowerGoal();
        const highlight = resultHighlight(st);
        const stats =
            (highlight ? '<p class="result-highlight">' + highlight + '</p>' : '') +
            '<dl class="result-stats">' +
            rows.map(([a, b]) => '<dt>' + a + '</dt><dd>' + b + '</dd>').join('') +
            '</dl>';
        const actions =
            '<div class="modal-actions">' +
            (series
                ? button('rematch', series.peerRequested ? '재경기 수락' : '재경기 요청')
                : learning
                  ? ((won || learning.progress.level > learning.initialLevel) &&
                    Learning.canPlay(learning.profile, learning.stage + 1)
                        ? button('nextStage', '다음 스테이지', 'wide stage-next')
                        : '') +
                    button('restart', won ? '다시 플레이' : '다시 도전') +
                    button('stages', '스테이지 선택')
                  : button('restart', '재경기')) +
            button('leave', '메인 화면') +
            '</div>';
        const title = battle.bases.every((base) => base.hp > 0)
            ? won
                ? '승리 · 상대 기권'
                : '패배 · 기권'
            : won
              ? '승리 · 적 본진 함락'
              : '패배 · 아군 본진 함락';
        openPanel(
            title,
            rematchGoalMarkup(offer) + learningResult + (offer ? actions + stats : stats + actions),
            'result',
        );
    }
    // Battlefield route highlighting only appears during the active slide gesture.
    function currentRouteCue() {
        if (!battle || !aimRoute) return null;
        return { route: aimRoute, state: 'selected' };
    }
    function researchView(reserved) {
        if (!economy?.strategyEnabled) return null;
        const side = economy.sides[localSide];
        const r = side.research;
        const { researchStreak } = economy.config;
        const common = {
            busy: researchBusy,
            notice: researchNotice,
            streak: researchStreak,
        };
        if (r) {
            return {
                ...common,
                mode: 'challenge',
                attempt: r.attempt,
                correct: r.correct,
                level: r.level,
                question: {
                    target: r.question.target,
                    witness: r.question.witness,
                    blockedDigits: r.question.blockedDigits,
                },
                questionMs: economy.researchDuration(r.level),
                unitName: Battle.types[r.type].name,
                remainingMs: Math.max(0, r.deadlineMs - Math.round(economy.time * 1000)),
            };
        }
        const { availableDigits, availableOperators } = economy.researchStock(localSide, reserved);
        const choices = Object.keys(Battle.research).map((type) => ({
            type,
            level: battle.researchLevels[localSide][type],
            plan: economy.researchCost(localSide, type, reserved),
        }));
        return {
            ...common,
            mode: 'idle',
            stock: { digits: availableDigits, operators: availableOperators },
            choices,
            ready: choices.some((choice) => choice.plan?.affordable),
        };
    }
    function researchCommand(operation) {
        if (researchBusy || !active()) return;
        researchBusy = true;
        researchNotice = '';
        const instance = match;
        editor?.refresh();
        Promise.resolve()
            .then(operation)
            .then((result) => {
                if (match !== instance) return;
                if (!result?.ok) {
                    researchNotice = result?.reason ?? '연구 명령 실패';
                    editor?.researchFeedback?.(researchNotice, false);
                }
            })
            .catch(() => {
                if (match === instance) researchNotice = '연구 명령 실패';
            })
            .finally(() => {
                if (match !== instance) return;
                researchBusy = false;
                editor?.refresh();
                ftue?.refresh();
                lastHud = -Infinity;
            });
    }
    function researchAction(action, value) {
        if (researchBusy || !active() || !economy?.strategyEnabled) return;
        const r = economy.sides[localSide].research;
        if (action === 'cancel' && r) {
            researchCommand(() => match.researchCancel(r.attempt));
        } else if (action === 'start' && !r && Object.hasOwn(Battle.research, value)) {
            const reserved = editor?.reservations() ?? {};
            closeHint();
            researchCommand(() => match.researchStart(value, reserved));
        } else if (
            action === 'submit' &&
            r &&
            value.attempt === r.attempt &&
            value.index === r.correct
        ) {
            researchCommand(() => match.researchSubmit(r.attempt, r.correct, value.ast));
        }
    }
    function strategyHud() {
        const s = economy.sides[localSide];
        const result = s.researchResult;
        if (result && result.attempt !== lastResearchResult) {
            lastResearchResult = result.attempt;
            researchNotice = result.success
                ? Battle.types[result.type].name + ' Lv.' + result.level + ' 연구 완료!'
                : '연구 실패 · ' + result.reason;
            const detail = Battle.research[result.type][result.level - 1]?.detail;
            const feedback = result.success ? researchNotice + ' · ' + detail : researchNotice;
            showFieldReceipt('병종 연구', feedback, 'level');
            audio.play(result.success ? 'bonus' : 'lose');
            editor?.researchFeedback?.(feedback, result.success);
        }
        const altar = battle.tacticalStation;
        const recruit = altar?.lastRecruit;
        if (recruit && recruit.id !== lastWizardRecruit) {
            lastWizardRecruit = recruit.id;
            audio.play('tactic');
        }
        const tactic = altar?.last;
        if (tactic && tactic.serial !== lastTactic) {
            lastTactic = tactic.serial;
            audio.play('tactic');
        }
    }
    function showFrontStatus() {
        const panel = $('#frontStatus');
        const route = rematchGoal ?? frontRoute;
        panel.hidden = route === null;
        if (panel.hidden) return;
        let allies = 0,
            enemies = 0,
            fighting = false,
            advancing = false;
        for (const unit of battle.units) {
            if (unit.route !== route || unit.hp <= 0) continue;
            if (unit.side === localSide) {
                allies++;
                advancing ||= unit.moving;
            } else enemies++;
            fighting ||= unit.attack > 0 || unit.hit > 0;
        }
        const phase = fighting
            ? '교전 중'
            : advancing
              ? '전진 중'
              : allies
                ? '아군 대기'
                : enemies
                  ? '적 병력'
                  : '병력 없음';
        const write = (selector, value) => {
            const node = panel.querySelector(selector);
            if (node.textContent !== value) node.textContent = value;
        };
        write(
            '.front-status-title',
            rematchGoal
                ? frontNames[route] + ' 타워 ' + towerGoalProgress()
                : frontNames[route] + ' · ' + phase,
        );
        write('.front-status-ally', '아군 ' + allies.toLocaleString('ko-KR'));
        write('.front-status-enemy', '적 ' + enemies.toLocaleString('ko-KR'));
    }

    // A snapshot of the field, not a win probability. A lone soldier barely moves the bar.
    const balance = { base: 0.5, towers: 0.25, army: 0.25, armyOffset: 10, even: 0.05 };

    function fieldAdvantage(side) {
        if (battle.winner >= 0) return battle.winner === side ? 1 : -1;
        const opponent = 1 - side;
        const health = (building) => building.hp / building.maxHp;
        const base = health(battle.bases[side]) - health(battle.bases[opponent]);
        const routes = battle.layout.activeRoutes;
        let towers = 0;
        for (const route of routes) {
            towers += health(battle.towers[side][route]) - health(battle.towers[opponent][route]);
        }
        const allies = battle.count(side);
        const enemies = battle.count(opponent);
        const army = (allies - enemies) / (allies + enemies + balance.armyOffset);
        return (
            base * balance.base + (towers / routes.length) * balance.towers + army * balance.army
        );
    }

    function showBattleBalance(danger) {
        $('#targetBase').hidden = !ftue;
        for (const side of [localSide, 1 - localSide]) {
            const base = battle.bases[side];
            const node = $(side === localSide ? '#baseHud .hp' : '#baseHud .enemy');
            node.classList.toggle('danger', side === localSide && danger);
            node.title = '본진 체력 ' + Math.ceil(base.hp) + '/' + base.maxHp;
            node.querySelector('b').textContent =
                (battle.threat[side] ? '⚠ ' : '') + Math.ceil((base.hp / base.maxHp) * 100) + '%';
        }
        const advantage = fieldAdvantage(localSide);
        const label =
            Math.abs(advantage) <= balance.even ? '팽팽' : advantage > 0 ? '우세' : '열세';
        const percent = 50 + Math.sign(advantage) * Math.round(Math.abs(advantage) * 50);
        $('#balanceLabel b').textContent = label;
        const meter = $('#balanceMeter');
        meter.style.setProperty('--ally', percent + '%');
        meter.setAttribute('aria-valuenow', percent);
        meter.setAttribute('aria-valuetext', label);
    }

    function hud() {
        const s = economy.sides[localSide];
        if (kidsMode) {
            $('#gameScreen').dataset.kidsRouteCount = String(battle.layout.activeRoutes.length);
            if (economy.freeCampaign) {
                const state = match.learning;
                const panel = $('#campaignHud');
                const progress = state.progress;
                const previous = Number(panel.dataset.level);
                if (previous && previous < progress.level) {
                    showFieldReceipt(
                        '스테이지 ' + progress.level + ' 해금',
                        'Lv.' + progress.level + ' · 레벨 UP!',
                        'level',
                    );
                    audio.play('bonus');
                }
                panel.dataset.level = String(progress.level);
                panel.querySelector('strong').textContent =
                    '스테이지 ' + state.stage + ' · Lv.' + progress.level;
                panel.querySelector('small').textContent = progress.stageLabel;
                panel.querySelector('i').style.width = progress.stageRatio * 100 + '%';
            }
        }
        $('#timer').textContent = formatTime(battle.time);
        showEnemyForces();
        showFrontStatus();
        if (editor?.hintOpen && hintGoal !== s.targets.summon) closeHint();
        const ownBase = battle.bases[localSide];
        const danger =
            battle.winner < 0 && (battle.threat[localSide] || ownBase.hp / ownBase.maxHp <= 0.35);
        if (danger && !baseDanger) audio.play('alarm');
        baseDanger = danger;
        showBattleBalance(danger);
        const fieldCount = battle.count(localSide);
        const heldCount = battle.reservedPopulation(localSide);
        const cap = Economy.config.armyLimit;
        $('#armyHud').innerHTML =
            '<span><span class="army-label">병력 </span>' +
            (fieldCount + heldCount).toLocaleString('ko-KR') +
            '/' +
            cap.toLocaleString('ko-KR') +
            '</span>' +
            (heldCount
                ? '<small class="army-held">대기 ' + heldCount.toLocaleString('ko-KR') + '</small>'
                : '');
        $('#armyHud').title =
            '현장 병력 ' +
            fieldCount +
            '마리 · 준비한 병력 ' +
            heldCount +
            '마리 · 동시 병력 상한 ' +
            cap +
            '마리';
        if (!$('#laborPanel').hidden) {
            const allocation = economy.allocation(localSide);
            $('#laborState').textContent =
                '일꾼 ' + s.workers.length + '마리 · 대기 ' + allocation.idle + '마리';
            for (const row of document.querySelectorAll('.mine')) {
                const k = row.dataset.mine;
                row.querySelector('b').textContent =
                    allocation[k] + '/' + economy.config.mineSlots[k];
                row.querySelector('[data-delta="-1"]').disabled = paused || !allocation[k];
                row.querySelector('[data-delta="1"]').disabled =
                    paused ||
                    !allocation.idle ||
                    !economy.accessible(localSide, k) ||
                    allocation[k] >= economy.config.mineSlots[k];
            }
        }
        const sounds = {
            return: s.stats.deliveries,
            capture: battle.stats.captures[0] + battle.stats.captures[1],
            destroy: battle.stats.towerLosses[0] + battle.stats.towerLosses[1],
        };
        for (const [k, v] of Object.entries(sounds)) {
            const increase = v - (lastSound[k] ?? 0);
            if (increase > 0) audio.play(k, increase);
        }
        lastSound = sounds;
        strategyHud();
        editor.refresh();
        ftue?.refresh();
    }
    document.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        audio.unlock();
        if (b.dataset.level && $('#aiDifficultyDialog').open) {
            level = b.dataset.level;
            const formulaMode = answerPresets.get(aiFormulaMode.value) ?? aiFormulaMode.value;
            $('#aiDifficultyDialog').close();
            start(false, false, 1, formulaMode);
            return;
        }
        if (b.dataset.delta && active()) {
            Promise.resolve(
                match.assign(b.closest('[data-mine]').dataset.mine, Number(b.dataset.delta)),
            )
                .then(() => {
                    if (battle) hud();
                })
                .catch(() => {});
            return;
        }
        switch (b.dataset.act) {
            case 'labor':
                $('#laborPanel').hidden = !$('#laborPanel').hidden;
                b.setAttribute('aria-expanded', String(!$('#laborPanel').hidden));
                hud();
                break;
            case 'gameStart':
                if (!opening.seen && (params.get('debug') !== '1' || params.get('intro') === '1')) {
                    viewOpening('modes');
                } else setTitleModeSelection(true);
                break;
            case 'opening':
                viewOpening('replay');
                break;
            case 'backModes':
                setTitleModeSelection(false);
                break;
            case 'chooseAi':
                $('#aiDifficultyDialog').showModal();
                break;
            case 'closeAi':
                $('#aiDifficultyDialog').close();
                break;
            case 'goalRematch': {
                const goal = modalPage === 'result' ? nextTowerGoal() : null;
                if (goal) start(false, false, 1, match.formulaMode, goal.route);
                break;
            }
            case 'start':
            case 'restart':
                start(
                    economy?.researchPractice ?? false,
                    adultMode ? 'adult' : kidsMode,
                    match?.learning?.stage ?? 1,
                    match?.formulaMode,
                );
                break;
            case 'hint':
                if (editor?.hintOpen) closeHint();
                else showHint(false, e.detail === 0);
                break;
            case 'hintReveal':
                showHint(true);
                break;
            case 'hintClose':
                closeHint();
                break;
            case 'rematch':
                series?.rematch();
                break;
            case 'askSurrender':
                openPanel(
                    '기권할까요?',
                    '<div class="modal-actions">' +
                        button('close', '계속 플레이') +
                        button('surrender', '기권하기') +
                        '</div>',
                    'forfeit',
                );
                break;
            case 'surrender':
                if (series && match) {
                    Promise.resolve(match.surrender())
                        .then(() => {
                            if (battle?.winner >= 0) result();
                        })
                        .catch(() => {});
                }
                break;
            case 'fieldFocus':
                closeHint();
                fieldFocus(!$('#gameScreen').classList.contains('field-focused'));
                break;
            case 'tutorial':
                start(true);
                break;
            case 'campaign':
                openLearningStages();
                break;
            case 'learnBasics':
                if (modal.open && modalPage === 'stages') openConceptPractice(1);
                break;
            case 'playStage':
                if (modal.open && modalPage === 'stages' && !b.disabled)
                    startCampaign(Number(b.dataset.stage));
                break;
            case 'nextStage': {
                const learning = syncLearning(true);
                if (learning && Learning.canPlay(learning.profile, learning.stage + 1))
                    startCampaign(learning.stage + 1);
                break;
            }
            case 'stages':
                returnToTitle();
                openLearningStages();
                break;
            case 'leave':
                returnToTitle();
                break;
            case 'menu':
                menu();
                break;
            case 'help':
                help();
                break;
            case 'units':
                unitGuide();
                break;
            case 'meter':
                meterEnabled = !meterEnabled;
                $('#frameMeter').hidden = !meterEnabled;
                meterAt = -Infinity;
                frameIntervals.length = 0;
                closePanel();
                break;
            case 'audio':
                soundPanel();
                break;
            case 'resumeMatch':
            case 'close':
                closePanel();
                break;
            case 'pause':
                setPaused(!paused);
                if (paused) {
                    openPanel(
                        '일시정지',
                        '<div class="modal-actions">' +
                            button('pause', '▶ 경기 재개', 'wide') +
                            '</div>',
                        'pause',
                    );
                } else closePanel();
                break;
            case 'guideEnd':
                ftue?.dismiss();
                break;
        }
    });
    modal.addEventListener('cancel', (e) => {
        if (modalPage === 'learning-intro') {
            e.preventDefault();
            closePanel();
        } else if (['result', 'disconnected'].includes(modalPage)) e.preventDefault();
    });
    modal.addEventListener('close', () => {
        if (modalPage === 'learning-intro') closePractice();
        if (modalPage === 'pause') setPaused(false);
    });
    document.addEventListener('input', (e) => {
        const key = e.target.dataset.setting;
        if (!key) return;
        audio.settings[key] = key === 'volume' ? Number(e.target.value) : e.target.checked;
        if (audio.settings.mute) Coach.stopVoice();
        audio.update();
    });
    document.addEventListener('keydown', (e) => {
        if (
            e.key === 'Escape' &&
            !$('#titleScreen').hidden &&
            !$('#titleModeChoices').hidden &&
            !document.querySelector('dialog[open]')
        ) {
            e.preventDefault();
            setTitleModeSelection(false);
            return;
        }
        if (!battle || e.repeat || e.altKey || e.metaKey) return;
        if (!modal.open && editor?.researchKey?.(e)) return;
        if (e.key === 'Escape' && !modal.open && battle.winner < 0) {
            e.preventDefault();
            if (editor?.hintOpen) closeHint();
            else menu();
            return;
        }
        if (!active() || e.target.matches('input,textarea,select')) return;
        let node;
        if (/^[0-9]$/.test(e.key)) {
            node = document.querySelector('[data-number="' + e.key + '"]');
        } else if ({ '+': 1, '-': 1, '*': 1, '/': 1 }[e.key]) {
            node = document.querySelector(
                '[data-op="' + { '+': 'add', '-': 'sub', '*': 'mul', '/': 'div' }[e.key] + '"]',
            );
        } else if (e.key === 'Enter' || e.key === '=') {
            // Let Enter activate the currently focused button (hint, undo, menu,
            // keyboard key) instead of hijacking focus to deploy.
            if (e.key === 'Enter' && e.target.closest('button,a,[role="button"]')) return;
            node = $('[data-action="produce"]');
        } else if (e.key === 'Backspace' || (e.ctrlKey && e.key.toLowerCase() === 'z'))
            node = document.querySelector('[data-action="undo"]');
        if (node) {
            e.preventDefault();
            node.click();
        }
    });
    NumoriLobby.configure({
        onPractice(mode) {
            audio.unlock();
            level = 'normal';
            aiFormulaMode.value = mode;
            start(false, false, 1, mode);
        },
        onRoom(link, formulaMode) {
            cleanup();
            series = NumoriPeerSeries.create(link, {
                createMatch: (role, send) => makeMatch(role, send, false, false, 1, formulaMode),
                onFailure: failedMatch,
                onVote(mine, theirs) {
                    const control = $('[data-act="rematch"]');
                    if (control) {
                        control.disabled = mine;
                        control.textContent = mine
                            ? '상대 응답 대기 중'
                            : theirs
                              ? '재경기 수락'
                              : '재경기 요청';
                    }
                },
            });
        },
        onCancel() {
            if (!battle) cleanup();
        },
    });
    const titleShowcase = globalThis.NumoriTitleShowcase.create($('#titleScreen'), {
        prepareAssets: loadArt,
    });
    const opening = globalThis.NumoriOpening?.create($('#pvpOpening'), {
        prepareAssets: loadArt,
        onClose(mode) {
            if ($('#titleScreen').hidden) return;
            titleShowcase.start();
            if (mode === 'modes') setTitleModeSelection(true);
        },
    }) ?? { seen: true, active: false, play: async () => false };
    async function viewOpening(mode) {
        if (opening.active) return;
        titleShowcase.stop();
        if (!(await opening.play(mode))) {
            titleShowcase.start();
            if (mode === 'modes') setTitleModeSelection(true);
        }
    }
    titleShowcase.start();
    if (params.get('debug') === '1')
        window.Numori = {
            get kidsMode() {
                return kidsMode && !adultMode;
            },
            get adultMode() {
                return adultMode;
            },
            get learning() {
                return match?.learning ?? null;
            },
            get ftue() {
                return ftue?.diagnostics ?? null;
            },
            get titleShowcase() {
                return titleShowcase.diagnostics;
            },
            get match() {
                return match;
            },
            get battle() {
                return battle;
            },
            get economy() {
                return economy;
            },
            get editor() {
                return editor;
            },
            get world() {
                return world;
            },
            get routeCue() {
                return currentRouteCue();
            },
            get loop() {
                return loop;
            },
            advance(n) {
                for (let i = 0; i < n && battle?.winner === -1; i++) step();
                if (battle) {
                    world.resetPresentation(currentScene(), lastFrame);
                    hud();
                }
            },
        };
})();
