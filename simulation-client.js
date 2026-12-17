(() => {
    'use strict';
    const submissions = [
        'produce',
        'hold',
        'release',
        'releaseAll',
        'assign',
        'researchStart',
        'researchSubmit',
        'researchCancel',
        'surrender',
    ];

    function failed(reason) {
        return { ok: false, reason };
    }

    globalThis.NumoriSimulation = function createNumoriSimulation({
        init,
        send,
        onStart,
        onFailure,
    }) {
        let host;
        let closed = false;
        let opened = false;
        let ready = false;
        let start = null;
        let battle = null;
        let economy = null;
        let learning = null;
        let nextId = 0;
        const pending = new Map();
        const encoder = new TextEncoder();
        const decoder = new TextDecoder();
        const online = init.role !== 'solo';
        const transportId = online ? crypto.getRandomValues(new Uint32Array(2)).join('-') : null;
        const earlyPackets = [];
        let browserCarrier;
        let bridge;

        function readFrame() {
            return host?.readFrame((bytes) => {
                const frame = NumoriSimulationFrame.read(bytes);
                if (!battle) return;
                Object.assign(battle, frame.battle);
                battle.bases = [];
                battle.towers = [{}, {}];
                for (const structure of battle.defenders) {
                    if (structure.isBase) battle.bases[structure.side] = structure;
                    else battle.towers[structure.side][structure.route] = structure;
                }
                battle.damageFx = new Map(battle.damageFx.map((entry) => [entry.viewId, entry]));
                Object.assign(economy, frame.economy);
                learning = frame.learning;
            });
        }
        const end = (reason) => {
            if (closed) return;
            onFailure(reason || '시뮬레이션을 실행할 수 없습니다.');
        };

        function beginWhenReadable() {
            if (closed || !start || ready) return;
            readFrame();
            if (!battle.bases?.length) {
                requestAnimationFrame(beginWhenReadable);
                return;
            }
            ready = true;
            onStart();
        }

        const config = globalThis.NumoriPackedSimulation;
        const connecting = (config?.assets ?? import('./simulation-assets.js'))
            .then((assets) =>
                assets
                    .createSimulationHost({
                        workerUrl: assets.workerUrl,
                        runtimeModuleUrl: assets.runtimeModuleUrl,
                        mode: assets.mode ?? 'auto',
                        frameBytes: NumoriSimulationFrame.frameBytes,
                        init: { ...init, transportId },
                        onEvent(event) {
                            if (closed || bridge?.receive(event)) return;
                            if (event.type === 'match-ready') {
                                start = event;
                                battle = {
                                    layout: event.layout,
                                    count(side) {
                                        return this.totals[side];
                                    },
                                    reservedPopulation(side) {
                                        return this.capacityUsed[side];
                                    },
                                };
                                economy = Economy.view(battle, event.economy);
                                requestAnimationFrame(beginWhenReadable);
                            } else if (event.type === 'match-reply') {
                                readFrame();
                                pending.get(event.id)?.(event.outcome);
                                pending.delete(event.id);
                            } else if (event.type === 'match-failure') {
                                end(event.reason);
                            }
                        },
                        onError(error) {
                            end(error.message);
                        },
                    })
                    .then((connected) => ({
                        connected,
                        bindSimulationPacketTransport: assets.bindSimulationPacketTransport,
                    })),
            )
            .then(
                ({ connected, bindSimulationPacketTransport }) => {
                    host = connected;
                    if (closed) return host.close();
                    if (online) {
                        bridge = bindSimulationPacketTransport({
                            id: transportId,
                            post: (message) => host.send(message),
                            transport: {
                                state: 'open',
                                send: (bytes) => send(JSON.parse(decoder.decode(bytes))),
                                subscribe(callback) {
                                    browserCarrier = callback;
                                    return () => {
                                        browserCarrier = null;
                                    };
                                },
                            },
                            onError: (error) => end(error.message),
                        });
                    }
                    if (opened) openRuntime();
                },
                (error) => end(error.message),
            );

        function openRuntime() {
            host.send({ type: 'match-open' });
            for (const bytes of earlyPackets) browserCarrier?.(bytes);
            earlyPackets.length = 0;
        }

        return {
            role: init.role,
            get mode() {
                return host?.mode;
            },
            get side() {
                return start?.side;
            },
            get formulaMode() {
                return start?.formulaMode;
            },
            get ready() {
                return ready && !closed;
            },
            get battle() {
                return battle;
            },
            get economy() {
                return economy;
            },
            get learning() {
                return learning;
            },
            open() {
                if (closed || opened) return;
                opened = true;
                if (host) openRuntime();
            },
            receive(packet) {
                if (closed || !online) return;
                const bytes = encoder.encode(JSON.stringify(packet));
                if (opened && browserCarrier) browserCarrier(bytes);
                else if (earlyPackets.length < 256) earlyPackets.push(bytes);
                else end('경기 시작 응답이 너무 지연됐습니다.');
            },
            close() {
                if (closed) return connecting;
                closed = true;
                for (const settle of pending.values()) settle(failed('경기가 종료됐습니다.'));
                pending.clear();
                bridge?.close();
                earlyPackets.length = 0;
                return host ? host.close() : connecting;
            },
            readFrame,
            pause(paused) {
                host?.send({ type: 'match-paused', paused });
            },
            reservations(reservations) {
                host?.send({ type: 'match-reservations', reservations });
            },
            preparePractice(kind, reservations) {
                host?.send({ type: 'match-practice', kind, reservations });
            },
            ...Object.fromEntries(
                submissions.map((method) => [
                    method,
                    (...args) =>
                        new Promise((resolve) => {
                            const id = ++nextId;
                            if (!host?.send({ type: 'match-submit', method, args, id })) {
                                resolve(failed('경기에 입력할 수 없습니다.'));
                            } else pending.set(id, resolve);
                        }),
                ]),
            ),
        };
    };
})();
