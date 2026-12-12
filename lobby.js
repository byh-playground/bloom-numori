/* Lobby owns discovery and cancellation until the match takes ownership of its link. */
globalThis.NumoriLobby = (() => {
    'use strict';
    const dialog = document.querySelector('#lobby');
    const entry = dialog.querySelector('#lobbyEntry');
    const waiting = dialog.querySelector('#lobbyWaiting');
    const joinCode = dialog.querySelector('#joinCode');
    const hostCode = dialog.querySelector('#hostCode');
    const lobbyCode = dialog.querySelector('#lobbyCode');
    const message = dialog.querySelector('#lobbyMessage');
    const createButton = dialog.querySelector('#createRoom');
    const modePicker = dialog.querySelector('#roomFormulaMode');
    const hostMode = dialog.querySelector('#hostFormulaMode');
    const cancelButton = dialog.querySelector('#cancelRoom');
    const practiceButton = dialog.querySelector('#lobbyPractice');
    const copyButton = dialog.querySelector('#copyCode');
    const opener = document.querySelector('[data-act="multiplayer"]');
    const findButton = dialog.querySelector('#findMatch');
    const queueStatus = dialog.querySelector('#queueStatus');
    const players = dialog.querySelector('#matchPlayers');
    const keepButton = dialog.querySelector('#keepWaiting');
    const retryButton = dialog.querySelector('#retryMatch');
    const guestName = dialog.querySelector('#guestName');
    const guestTag = dialog.querySelector('#guestTag');
    const sdk = NumoriGameKitTransport;
    const profile = sdk.createGuestProfile({ gameCode: NumoriNetwork.gameCode, locale: 'ko' });
    const timing = { pollMs: 10000, offerMs: 15000, connectionMs: 30000, secondMs: 1000 };
    const scope = 'numori-search/1';
    let presence;
    let mine;
    let participants;
    let hooks = {};
    let current = null;

    function status(text, error = false) {
        message.classList.toggle('is-error', error);
        practiceButton.hidden = keepButton.hidden = retryButton.hidden = true;
        message.textContent = text;
    }

    function errorText(error) {
        const reason = error?.code ?? error?.reason ?? error;
        switch (reason) {
            case 'invalid-code':
                return '채널 코드는 숫자 4자리입니다.';
            case 'room-full':
                return '이미 두 사람이 대전 중입니다. 다른 채널 코드를 입력해 주세요.';
            case 'room-in-use':
                return '이미 사용 중인 코드입니다. 새 방 만들기를 다시 눌러 주세요.';
            case 'insecure-context':
                return '보안 연결(HTTPS)에서 대전을 열어 주세요.';
            case 'version-mismatch':
                return '상대와 게임 버전이 다릅니다. 두 기기에서 같은 최신 링크를 열어 주세요.';
            case 'relay-unavailable':
                return '채널 서버에 닿지 않습니다. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.';
            case 'timeout':
            case 'peer-timeout':
                return '상대와 연결하지 못했습니다. 채널 코드와 상대의 대기 상태를 확인해 주세요.';
            default:
                return '연결이 끝났습니다. 방을 다시 만들거나 채널 코드로 참가해 주세요.';
        }
    }

    function updateProfile(value) {
        // Keep the displayed profile for this lobby, even if another tab edits storage.
        mine = value;
        guestName.value = value.nickname;
        guestTag.textContent = sdk.formatGuestDisplayTag(value.displayId);
    }
    function displayName(value) {
        return value.nickname + sdk.formatGuestDisplayTag(value.displayId);
    }
    guestName.addEventListener('change', () => {
        try {
            updateProfile(profile.setNickname(guestName.value));
            status('');
        } catch {
            updateProfile(profile.get());
            status('이름은 한글·영문·숫자·공백·밑줄·붙임표로 16자까지 쓸 수 있어요.', true);
        }
    });

    function stopPresence() {
        presence?.abort();
        presence = null;
    }
    function checkPresence() {
        stopPresence();
        if (!dialog.open || entry.hidden) return;
        presence = new AbortController();
        const { signal } = presence;
        let timer;
        signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
        queueStatus.textContent = '대기 상태 확인 중…';
        async function refresh() {
            const result = await NumoriNetwork.checkQueue(modePicker.value, signal).catch(
                () => 'unknown',
            );
            if (signal.aborted) return;
            queueStatus.textContent = {
                waiting: '상대 대기 중',
                empty: '아직 대기 중인 상대가 없어요',
                unknown: '대기 상태 조회 불가',
            }[result];
            timer = setTimeout(refresh, timing.pollMs);
        }
        void refresh();
    }
    function showEntry() {
        entry.hidden = false;
        waiting.hidden = hostCode.hidden = players.hidden = true;
        lobbyCode.value = '';
        copyButton.textContent = '복사';
        joinCode.removeAttribute('aria-invalid');
        status('');
        checkPresence();
    }

    function abandon(notify = false) {
        const attempt = current;
        current = null;
        if (!attempt) return;
        clearTimeout(attempt.timer);
        attempt.unsubscribe?.();
        if (notify && attempt.auto) attempt.link?.send({ scope, kind: 'cancel' });
        hooks.onCancel?.();
        attempt.controller.abort();
        attempt.link?.close();
    }
    function reset() {
        stopPresence();
        abandon(true);
        if (dialog.open) dialog.close();
    }
    function open() {
        if (dialog.open) return;
        updateProfile(profile.get());
        dialog.showModal();
        showEntry();
    }
    function showError(error) {
        const auto = current?.auto;
        abandon();
        if (!dialog.open) dialog.showModal();
        if (auto) {
            players.hidden = true;
            status(error, true);
            retryButton.hidden = practiceButton.hidden = false;
            cancelButton.textContent = '대기실로 돌아가기';
            retryButton.focus();
            return;
        }
        showEntry();
        status(
            typeof error === 'string' && /[가-힣]/u.test(error) ? error : errorText(error),
            true,
        );
        practiceButton.hidden = false;
        createButton.focus();
    }

    function fail(attempt, reason) {
        if (current !== attempt) return;
        if (!attempt.auto) return showError(reason);
        if (reason === 'peer-left' && !attempt.retried) {
            abandon();
            void connect('auto', true);
            return;
        }
        const failure = {
            'peer-left': '상대가 다시 나갔어요. 새 상대를 찾아보세요.',
            'queue-timeout': '지금은 상대가 없어요. 다시 찾거나 AI와 대전하세요.',
            'client-timeout': '검색 시간이 지났어요. 다시 찾아보세요.',
            'version-mismatch': errorText('version-mismatch'),
        }[reason];
        showError(
            failure ??
                (attempt.assignment
                    ? '상대와 연결하지 못했어요. 다시 찾아보세요.'
                    : '매칭 서버에 연결할 수 없어요. 잠시 후 다시 시도하세요.'),
        );
    }

    function offerPractice(attempt) {
        attempt.timer = setTimeout(() => {
            if (current !== attempt || attempt.assignment) return;
            status('아직 상대를 찾고 있어요.');
            keepButton.hidden = practiceButton.hidden = false;
        }, timing.offerMs);
    }

    function listenForStart(attempt) {
        const { link } = attempt;
        attempt.peerReady = new Promise((resolve) => {
            attempt.unsubscribe = link.subscribe((packet) => {
                if (packet.scope !== scope || current !== attempt) return;
                if (packet.kind === 'cancel') fail(attempt, 'peer-left');
                if (packet.kind === 'ready') resolve();
            });
        });
    }

    // The simulation has exchanged seed/loaded/go and decoded its assets. Wait
    // for the other desk as well, without accumulating simulation time.
    async function beforeStart(mode) {
        const attempt = current;
        if (!attempt) return; // Rematches reuse the established room.
        if (attempt.auto && mode !== attempt.mode) return fail(attempt, 'version-mismatch');
        await attempt.exchange;
        if (current !== attempt) return;
        // A friend may be playing a compatible build without the search handshake.
        if (attempt.auto) {
            if (!attempt.link.send({ scope, kind: 'ready' })) return fail(attempt, 'closed');
            await attempt.peerReady;
            if (current !== attempt) return;
            clearTimeout(attempt.timer);
        }
        hostCode.hidden = true;
        players.textContent =
            '나  ' +
            displayName(attempt.players.mine) +
            '\n상대  ' +
            (attempt.players.opponent || '플레이어');
        players.hidden = false;
        for (let count = 3; count > 0; count--) {
            status('전투 시작까지 ' + count + '초');
            await new Promise((resolve) => {
                attempt.timer = setTimeout(resolve, timing.secondMs);
            });
            if (current !== attempt) return;
        }
    }
    function enterGame() {
        current?.unsubscribe?.();
        clearTimeout(current?.timer);
        current = null;
        if (dialog.open) dialog.close();
    }

    async function connect(role, retried = false) {
        if (current || !dialog.open) return;
        const code = joinCode.value;
        if (role === 'guest' && !/^\d{4}$/.test(code)) {
            status(errorText('invalid-code'), true);
            joinCode.setAttribute('aria-invalid', 'true');
            joinCode.focus();
            return;
        }
        const auto = role === 'auto';
        const mode = role === 'guest' ? undefined : modePicker.value;
        const attempt = {
            controller: new AbortController(),
            auto,
            retried,
            mode,
            players: { mine, opponent: '' },
        };
        const { signal } = attempt.controller;
        current = attempt;
        participants = attempt.players;
        stopPresence();
        entry.hidden = players.hidden = hostCode.hidden = true;
        waiting.hidden = false;
        cancelButton.textContent = auto ? '매칭 취소' : '연결 취소';
        cancelButton.focus();
        const failed = (reason) => fail(attempt, reason);
        try {
            if (auto) {
                status('매칭 서버에 연결 중…');
                attempt.assignment = await NumoriNetwork.findRoom(mode, signal, () => {
                    if (current !== attempt) return;
                    status(
                        retried
                            ? '상대가 나갔어요. 새 상대를 찾는 중…'
                            : NumoriFormulaModes.get(mode).label + ' 상대 찾는 중…',
                    );
                    offerPractice(attempt);
                });
                if (current !== attempt) return;
                clearTimeout(attempt.timer);
                attempt.timer = setTimeout(() => failed('timeout'), timing.connectionMs);
                status('상대를 찾았어요. 연결 중…');
                role = attempt.assignment.role === 'join' ? 'guest' : 'host';
            } else status(role === 'host' ? '채널 코드를 발급받는 중…' : code + ' 채널을 찾는 중…');
            const link = await NumoriNetwork.open({
                role,
                code: !auto && role === 'guest' ? code : undefined,
                assignment: attempt.assignment,
                signal,
                onStatus(state) {
                    if (current !== attempt) return;
                    if (state === 'open') status('상대와 연결했어요. 전장을 준비하는 중…');
                    if (state === 'interrupted') failed('interrupted');
                },
                onClose: failed,
            });
            if (current !== attempt) {
                link.close();
                return;
            }
            attempt.link = link;
            if (auto) listenForStart(attempt);
            else if (role === 'host') {
                lobbyCode.value = link.code;
                hostMode.textContent = NumoriFormulaModes.get(mode).label;
                hostCode.hidden = false;
                status('상대가 이 코드를 입력하면 경기가 시작됩니다.');
            } else status(code + ' 채널에 연결하는 중…');
            attempt.exchange = link.opened
                .then(async () => {
                    if (signal.aborted) return;
                    const peer = await sdk.exchangeGuestProfiles({
                        profile: attempt.players.mine,
                        send: (packet) => link.send(packet),
                        subscribe: (handler) => link.subscribe(handler),
                        signal,
                    });
                    if (peer && !signal.aborted) attempt.players.opponent = displayName(peer);
                }, failed)
                .catch(() => {});
            hooks.onRoom(link, mode);
        } catch (error) {
            failed(error?.code ?? error);
        }
    }

    opener.addEventListener('click', open);
    modePicker.addEventListener('change', () => {
        status('');
        checkPresence();
    });
    findButton.addEventListener('click', () => connect('auto'));
    retryButton.addEventListener('click', () => connect('auto'));
    keepButton.addEventListener('click', () => {
        if (!current?.auto || current.assignment) return;
        status('계속 상대를 찾는 중…');
        offerPractice(current);
        cancelButton.focus();
    });
    createButton.addEventListener('click', () => connect('host'));
    dialog.querySelector('#joinForm').addEventListener('submit', (event) => {
        event.preventDefault();
        connect('guest');
    });
    joinCode.addEventListener('input', () => {
        joinCode.value = joinCode.value.replace(/[^0-9]/g, '');
        joinCode.removeAttribute('aria-invalid');
        status('');
    });
    cancelButton.addEventListener('click', () => {
        const auto = current?.auto ?? !retryButton.hidden;
        abandon(true);
        showEntry();
        (auto ? findButton : createButton).focus();
    });
    practiceButton.addEventListener('click', () => {
        reset();
        hooks.onPractice(modePicker.value);
    });
    dialog.querySelector('.lobby-close').addEventListener('click', reset);
    dialog.addEventListener('cancel', (event) => {
        event.preventDefault();
        reset();
    });
    copyButton.addEventListener('click', async () => {
        const code = lobbyCode.value;
        if (!code) return;
        try {
            if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
            await navigator.clipboard.writeText(code);
            if (code === lobbyCode.value) copyButton.textContent = '복사됨';
        } catch {
            if (code !== lobbyCode.value) return;
            lobbyCode.focus();
            lobbyCode.select();
            status('선택된 채널 코드를 복사해 상대에게 알려주세요.');
        }
    });

    return {
        configure(callbacks) {
            hooks = callbacks;
        },
        open,
        beforeStart,
        get opponent() {
            return participants?.opponent;
        },
        enterGame,
        reset,
        showError,
    };
})();
