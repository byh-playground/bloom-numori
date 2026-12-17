import './vendor/gamekit-core.js';
import './math.js';
import './formula-modes.js';
import './kids.js';
import './adult.js';
import './learning-progress.js';
import './ai-solver.js';
import './battle.js';
import './economy.js';
import './match-session.js';
import './presentation.js';
import './simulation-frame.js';
import { createSimulationPacketTransport } from './vendor/simulation-host.js';

const input = new Uint8Array(0);
const submissionMethods = new Set([
    'produce',
    'hold',
    'release',
    'releaseAll',
    'assign',
    'researchStart',
    'researchSubmit',
    'researchCancel',
    'surrender',
]);

export function createSimulationRuntime(io, init) {
    const project = NumoriPresentation.createSimulationProjection();
    const write = NumoriSimulationFrame.write;
    let match;
    let loop;
    let suspended = true;
    let pendingFrame = false;
    let editorReservations = {};
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    const transport =
        init.role === 'solo'
            ? null
            : createSimulationPacketTransport({
                  id: init.transportId,
                  post: (message) => io.emit(message),
              });
    transport?.subscribe((bytes) => {
        const packet = JSON.parse(decoder.decode(bytes));
        match.receive(packet);
        if (init.role === 'host' && packet.kind === 'request') publish();
    });
    transport?.subscribeStatus((state) => {
        if (state === 'failed' || state === 'closed' || state === 'interrupted') {
            match.close();
            io.emit({ type: 'match-failure', reason: '상대와의 연결이 종료됐습니다.' });
        }
    });

    function publish() {
        if (!match.battle || !match.economy) return;
        pendingFrame = !io.publish((bytes) =>
            write(bytes, project(match.battle, match.economy, match.learning)),
        );
    }

    match = NumoriMatch.create({
        ...init,
        reservations: () => editorReservations,
        send: (packet) => transport?.send(encoder.encode(JSON.stringify(packet))) ?? false,
        onStart() {
            const e = match.economy;
            io.emitFrameBoundary({
                type: 'match-ready',
                formulaMode: match.formulaMode,
                side: match.side,
                layout: match.battle.layout,
                economy: {
                    config: e.config,
                    mines: e.mines,
                    strategyEnabled: e.strategyEnabled,
                    adultMode: e.adultMode,
                    kidsMode: e.kidsMode,
                    freeCampaign: e.freeCampaign,
                    researchPractice: e.researchPractice,
                    formulaMode: e.formulaMode,
                },
            });
            publish();
        },
        onFailure(reason) {
            io.emit({ type: 'match-failure', reason });
        },
    });
    loop = NumoriGameKit.createLoop({
        session: {
            profile: { tickRate: NumoriMatch.tickRate, maxCatchupSteps: 4 },
            get pace() {
                return match.pace;
            },
            poll() {},
            releaseInput() {},
            advance() {
                const winner = match.battle?.winner;
                const result = match.step();
                if (winner !== match.battle?.winner && result.status !== 'advanced') publish();
                return result;
            },
        },
        backlogPolicy: 'defer',
        getInput: () => input,
        canAdvance: () => !suspended && match.battle?.winner < 0,
        requestFrame: (callback) => setTimeout(() => callback(performance.now()), 25),
        cancelFrame: clearTimeout,
        beforeFrame() {
            if (pendingFrame) publish();
        },
        onAdvance(result) {
            if (result.status === 'advanced') publish();
        },
    });
    loop.start();

    function reply(id, outcome) {
        publish();
        io.emit({ type: 'match-reply', id, outcome });
    }

    return {
        command(message) {
            if (transport?.receive(message)) return;
            if (message.type === 'match-open') match.open();
            else if (message.type === 'match-paused') {
                suspended = message.paused === true;
                loop.resetTiming();
            } else if (message.type === 'match-reservations') {
                editorReservations = message.reservations;
            } else if (message.type === 'match-submit' && submissionMethods.has(message.method)) {
                Promise.resolve(match[message.method](...message.args)).then(
                    (outcome) => reply(message.id, outcome),
                    (error) => io.emit({ type: 'match-failure', reason: error.message }),
                );
            } else if (message.type === 'match-practice' && init.role === 'solo') {
                const { economy } = match;
                const prepare =
                    message.kind === 'combination'
                        ? economy.prepareCombinationPractice
                        : economy.prepareResearchPractice;
                if (prepare.call(economy, match.side, message.reservations)) publish();
            }
        },
        close() {
            loop.stop();
            match.close();
            transport?.close();
        },
    };
}
