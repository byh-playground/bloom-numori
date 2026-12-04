const test = require('node:test');
const assert = require('node:assert/strict');

require('../vendor/gamekit-core.js');
require('../math.js');
require('../formula-modes.js');
require('../battle.js');
require('../ai-solver.js');
require('../economy.js');
require('../match-session.js');

test('AI and hosted matches default to multiplication, while tutorial practice uses free mode', () => {
    const solo = NumoriMatch.create();
    const host = NumoriMatch.create({ role: 'host', send: () => true });
    const tutorial = NumoriMatch.create({ researchPractice: true });
    try {
        assert.equal(solo.formulaMode, 'multiplication');
        assert.equal(host.formulaMode, solo.formulaMode);
        assert.equal(tutorial.formulaMode, 'free');
    } finally {
        solo.close();
        host.close();
        tutorial.close();
    }
});

function pair(seed = 123, formulaMode = 'free') {
    const outgoing = [];
    const errors = [];
    const starts = [];
    const receipts = [];
    const make = (role) =>
        NumoriMatch.create({
            role,
            seed,
            formulaMode: role === 'host' ? formulaMode : 'free',
            send(packet) {
                outgoing.push([role, structuredClone(packet)]);
                return true;
            },
            onStart: () => starts.push(role),
            onFailure: (reason) => errors.push([role, reason]),
            onProduce: (side, ast, outcome) =>
                receipts.push([role, side, MathCore.format(ast), outcome.actual]),
        });
    const host = make('host'),
        guest = make('guest');
    function flush() {
        while (outgoing.length) {
            const [source, packet] = outgoing.shift();
            (source === 'host' ? guest : host).receive(packet);
        }
    }
    function run(n) {
        for (let i = 0; i < n; i++) {
            host.step();
            flush();
            guest.step();
            flush();
        }
    }
    return {
        host,
        guest,
        flush,
        run,
        outgoing,
        errors,
        starts,
        receipts,
        close() {
            host.close();
            guest.close();
        },
    };
}
const exact = (match, side) => match.economy.sides[side].summonWitness;
function snapshot(m) {
    const b = m.battle,
        e = m.economy;
    return {
        tick: b.tick,
        formulaMode: m.formulaMode,
        winner: b.winner,
        units: b.units.map((u) => [
            u.id,
            u.type,
            u.giantKind,
            u.side,
            u.route,
            u.waypoint,
            u.x,
            u.y,
            u.hp,
            u.target?.id,
        ]),
        counts: b.counts,
        bases: b.bases.map((o) => o.hp),
        towers: b.towers.map((side) => [side.bridge.hp, side.supply.hp]),
        mines: b.mines.map((o) => [o.owner, o.claimant, o.progress]),
        station: structuredClone(b.station),
        sides: e.sides.map((s) => ({
            inventory: s.inventory,
            goal: s.targets.summon,
            spent: s.stats.spent,
            gathered: s.stats.gathered,
            allocation: s.workers.map((w) => [w.assigned, w.x, w.y, w.cargo]),
        })),
    };
}

test('AI and PvP share simulation and authorization; both startup orders work', () => {
    for (const slow of ['host', 'guest']) {
        const p = pair();
        try {
            const fast = slow === 'guest' ? 'host' : 'guest';
            p[fast].open();
            p.flush();
            assert(!p[fast].ready);
            p[slow].open();
            p.flush();
            assert(p.host.ready && p.guest.ready);
            assert.deepEqual(p.starts.sort(), ['guest', 'host']);
            assert.deepEqual(p.errors, []);
            p.run(1800);
            assert.deepEqual(snapshot(p.host), snapshot(p.guest));
            assert.equal(p.host.economy.sides[1].stats.produced, 0);
        } finally {
            p.close();
        }
    }
    for (const route of ['bridge', 'supply']) {
        const solo = NumoriMatch.create({ role: 'solo', seed: 123, formulaMode: 'free' });
        try {
            solo.open();
            for (let i = 0; i < 1800; i++) solo.step();
            assert.equal(solo.economy.sides[1].stats.produced, 0);
            assert.equal(solo.produce(MathCore.num(1), {}, route).ok, false);
            solo.step();
            assert.equal(solo.economy.sides[1].stats.produced, 0);
            const opening = solo.produce(exact(solo, 0), {}, route);
            assert.equal(opening.unitType, 'archer');
            assert.equal(opening.actual, 24);
            assert.equal(opening.route, route);
            const cpu = solo.economy.sides[1];
            const start = solo.battle.time;
            solo.step();
            assert.equal(cpu.stats.produced, 0);
            assert.deepEqual(cpu.stats.spent, {});
            assert.equal(solo.economy.aiWork.phase, 'solving');
            assert.equal(solo.economy.aiWork.route, 'bridge');
            assert.equal(solo.economy.aiWork.target, 25);
            assert.deepEqual(solo.economy.aiWork.tokens, ['5', '×', '5']);
            // A correct answer triples the five-unit shield formation against the archers.
            assert.equal(solo.economy.aiWork.count, 15);
            const openingTicks = NumoriMatch.tickRate * 5;
            for (let i = 0; i < openingTicks && !cpu.stats.produced; i++) solo.step();
            assert.equal(solo.economy.aiWork.phase, 'launched');
            assert.equal(solo.economy.aiWork.value, 25);
            assert.equal(cpu.stats.produced, 15);
            assert.equal(cpu.stats.byType.shield, 15);
            assert.deepEqual(cpu.stats.byRoute, { upper: 0, bridge: 15, supply: 0 });
            assert.deepEqual(cpu.stats.spent, { 5: 2, mul: 1, '=': 1 });
            const cpuUnits = solo.battle.units.filter((unit) => unit.side === 1);
            assert.equal(cpuUnits.length, 15);
            assert.ok(cpuUnits.every((unit) => unit.type === 'shield' && unit.route === 'bridge'));
            if (route === 'bridge') {
                for (let i = 0; i < openingTicks && solo.battle.stats.firstCombat === null; i++)
                    solo.step();
                assert.notEqual(solo.battle.stats.firstCombat, null);
                assert.ok(solo.battle.stats.firstCombat - start < 5);
            }
        } finally {
            solo.close();
        }
    }
});

test('same tick actions, stale targets and duplicate packets settle atomically', async () => {
    const p = pair();
    try {
        p.guest.open();
        p.host.open();
        p.flush();
        const ours = exact(p.host, 0),
            theirs = exact(p.guest, 1);
        const guestRequest = p.guest.produce(theirs, {});
        const request = structuredClone(p.outgoing[0][1]);
        const ignored = await p.guest.assign('gas', -1);
        assert.equal(ignored.ok, false);
        p.host.produce(ours, {});
        p.host.receive(request); // Original and duplicate request delivered at same tick.
        p.flush();
        assert.equal((await guestRequest).actual, 24);
        assert.equal(p.host.battle.count(0), 24);
        assert.equal(p.host.battle.count(1), 24);
        assert.deepEqual(snapshot(p.host), snapshot(p.guest));
        assert.equal(p.receipts.length, 4);
        const spend = structuredClone(p.host.economy.sides[1].stats.spent);
        const stale = p.guest.produce(exact(p.guest, 1));
        p.outgoing[0][1].command.goal += 1;
        p.flush();
        assert.equal((await stale).ok, false);
        assert.deepEqual(p.host.economy.sides[1].stats.spent, spend);
        const assign = p.guest.assign('gas', -1);
        p.flush();
        assert((await assign).ok);
        assert.deepEqual(p.host.economy.allocation(1), p.guest.economy.allocation(1));
        p.run(2310);
        assert.deepEqual(snapshot(p.host), snapshot(p.guest));
        assert.deepEqual(p.errors, []);
    } finally {
        p.close();
    }
});

test('the room uses the host formula mode and conflicting seeds cannot replace it', async () => {
    for (const formulaMode of ['multiplication', 'addition']) {
        const p = pair(123, formulaMode);
        try {
            p.guest.open();
            p.host.open();
            const seed = p.outgoing.find(([, packet]) => packet.kind === 'seed')[1];
            p.guest.receive({ ...seed, formulaMode: 'unknown-mode' });
            assert.equal(p.guest.battle, undefined);
            assert.equal(p.guest.formulaMode, null);

            p.guest.receive(seed);
            const battle = p.guest.battle;
            const pending = p.outgoing.length;
            p.guest.receive({ ...seed, formulaMode: 'free' });
            assert.equal(p.guest.battle, battle);
            assert.equal(p.guest.formulaMode, formulaMode);
            assert.equal(p.outgoing.length, pending);

            p.flush();
            assert.ok(p.host.ready && p.guest.ready);
            const answer = exact(p.guest, 1);
            assert.equal(answer.id, NumoriFormulaModes.get(formulaMode).operator);
            assert.ok(answer.args.every((node) => node.type === 'num'));
            const summon = p.guest.produce(answer);
            p.flush();
            assert.equal((await summon).ok, true);
            p.run(40);
            assert.deepEqual(snapshot(p.host), snapshot(p.guest));
            assert.deepEqual(p.errors, []);
        } finally {
            p.close();
        }
    }
});

test('restricted research stays in sync and the host rejects a guest answer using a locked digit', async () => {
    const p = pair(193, 'multiplication');
    try {
        p.guest.open();
        p.host.open();
        p.flush();
        for (const match of [p.host, p.guest]) {
            const { inventory } = match.economy.sides[1];
            for (const key of [...MathCore.numbers, ...Object.keys(MathCore.ops)])
                inventory[key] = 100;
            match.battle.researchLevels[1].shield = 1;
        }
        const pendingStart = p.guest.researchStart('shield');
        p.flush();
        assert.ok((await pendingStart).ok);
        const host = p.host.economy.sides[1];
        const guest = p.guest.economy.sides[1];
        const { attempt } = guest.research;
        assert.deepEqual(host.research, guest.research);
        const mode = NumoriFormulaModes.get('multiplication');
        const pairs = Array.from(NumoriFormulaModes.pairs(mode));
        let restricted = 0;
        for (let index = 0; index < 3; index++) {
            p.run(20);
            assert.deepEqual(host.research, guest.research);
            const { question, deadlineMs } = guest.research;
            if (question.blockedDigits.length) {
                restricted++;
                const bad = pairs.find(
                    ({ ast, r }) =>
                        r.value === question.target &&
                        ast.args.some(({ key }) => question.blockedDigits.includes(key)),
                );
                const rejected = p.guest.researchSubmit(attempt, index, bad.ast);
                p.flush();
                assert.equal((await rejected).ok, false);
                assert.deepEqual(host.research, guest.research);
                assert.equal(guest.research.correct, index);
                assert.equal(guest.research.deadlineMs, deadlineMs);
            }
            const pending = p.guest.researchSubmit(attempt, index, question.witness);
            p.flush();
            assert.ok((await pending).ok);
        }
        assert.equal(restricted, 1);
        assert.deepEqual(host.researchResult, guest.researchResult);
        assert.ok(guest.researchResult.success);
        assert.equal(p.guest.battle.researchLevels[1].shield, 2);
        assert.equal(p.host.battle.researchLevels[1].shield, 2);
        assert.deepEqual(p.errors, []);
    } finally {
        p.close();
    }
});

test('guest recruits a giant on the lower lane and both peers agree on its kind and next spawn', async () => {
    const p = pair();
    try {
        p.host.open();
        p.guest.open();
        p.flush();
        const invalid = await p.guest.produce(exact(p.guest, 1), {}, 'elsewhere');
        assert.equal(invalid.ok, false);
        assert.equal(p.guest.economy.sides[1].stats.produced, 0);
        const opening = p.guest.produce(exact(p.guest, 1), {}, 'supply');
        p.flush();
        assert.equal((await opening).route, 'supply');
        assert.ok(
            p.guest.battle.units.every((unit) => unit.route === 'supply' && unit.waypoint === 3),
        );
        assert.deepEqual(snapshot(p.host), snapshot(p.guest));
        p.host.produce(exact(p.host, 0));
        p.flush();
        p.run(240);
        const reinforcements = p.guest.produce(exact(p.guest, 1), {}, 'supply');
        p.flush();
        assert.equal((await reinforcements).route, 'supply');
        for (let i = 0; i < 60 && !p.host.battle.station.recruits[1]; i++) p.run(30);
        assert.equal(p.host.battle.station.recruits[1], 1);
        assert.equal(p.host.battle.station.lastRecruit.side, 1);
        const giant = p.host.battle.units.find((unit) => unit.giantKind);
        assert.equal(giant.side, 1);
        assert.equal(giant.giantKind, p.host.battle.station.lastRecruit.giantKind);
        assert.deepEqual(snapshot(p.host), snapshot(p.guest));
        assert.deepEqual(p.errors, []);
    } finally {
        p.close();
    }
});

test('both peers resolve the upper altar wizard casting across fronts on the same ticks', () => {
    const p = pair();
    try {
        p.host.open();
        p.guest.open();
        p.flush();
        const stationary = {
            ...Battle.types.shield,
            hp: 5000,
            damage: 0,
            speed: 0,
            radius: 10,
            impactMass: 10000,
        };
        for (const match of [p.host, p.guest]) {
            const battle = match.battle;
            const { x, y } = battle.tacticalStation;
            battle.fireDefenses = () => {};
            battle.deployUnit(1, 'shield', stationary, x, y, { route: 'upper', waypoint: 3 });
            battle.deployUnit(0, 'shield', stationary, x - 640, y + 255, {
                route: 'bridge',
                waypoint: 2,
            });
        }
        p.run(120);
        const host = p.host.battle.tacticalStation;
        const guest = p.guest.battle.tacticalStation;
        assert.deepEqual(host.lastRecruit, guest.lastRecruit);
        assert.equal(host.wizard.side, 1);
        assert.ok(
            p.host.battle.tickTime.charged(host.wizard.timing.attackCharge, Battle.wizard.periodMs),
        );
        p.run(1);
        assert.equal(host.serial, 1);
        assert.equal(host.last.route, 'bridge');
        assert.equal(Math.round((host.last.time - host.lastRecruit.time) * 1000), 100);
        assert.deepEqual(host.last, guest.last);
        p.run(149);
        assert.equal(host.serial, 3);
        assert.deepEqual(host.last, guest.last);
        assert.equal(host.wizard, null);
        assert.equal(guest.wizard, null);
        assert.deepEqual(snapshot(p.host), snapshot(p.guest));
        assert.deepEqual(p.errors, []);
    } finally {
        p.close();
    }
});

test('host bounds guest backlog and guest catches up using ordered checkpoints', () => {
    const p = pair();
    try {
        p.host.open();
        p.guest.open();
        p.flush();
        for (let i = 0; i < 400; i++) {
            p.host.step();
            p.flush();
        }
        const leadTicks = NumoriGameKit.tickTime({ tickRate: NumoriMatch.tickRate }).ceilTicks(
            4000,
        );
        assert.equal(p.host.battle.tick, leadTicks);
        assert.equal(p.guest.battle.tick, 0);
        for (let i = 0; i < leadTicks; i++) {
            p.guest.step();
            p.flush();
        }
        assert.equal(p.guest.battle.tick, leadTicks);
        assert.deepEqual(snapshot(p.host), snapshot(p.guest));
        p.run(NumoriMatch.tickRate);
        assert.equal(p.host.battle.tick, leadTicks + NumoriMatch.tickRate);
        assert.deepEqual(p.errors, []);
    } finally {
        p.close();
    }
});

test('divergence or lost transport terminates both matches and settles pending inputs', async () => {
    const p = pair();
    try {
        p.host.open();
        p.guest.open();
        p.flush();
        p.guest.economy.sides[1].inventory.mul += 1;
        p.run(60);
        assert.equal(p.host.ready, false);
        assert.equal(p.guest.ready, false);
        assert.equal(p.errors.length, 2);
    } finally {
        p.close();
    }
    const q = pair();
    q.host.open();
    q.guest.open();
    q.flush();
    const pending = q.guest.produce(exact(q.guest, 1));
    q.guest.disconnect();
    assert.equal((await pending).ok, false);
    assert.equal(q.guest.pending, false);
    q.close();
});

test('surrender commits at authoritative tick with opposite winner', async () => {
    for (const role of ['guest', 'host']) {
        const p = pair();
        try {
            p.host.open();
            p.guest.open();
            p.flush();
            const result = p[role].surrender();
            p.flush();
            assert((await result).ok);
            assert.equal(p.host.battle.winner, role === 'guest' ? 0 : 1);
            assert.equal(p.guest.battle.winner, p.host.battle.winner);
            assert.equal(p.host.battle.tick, 0);
            assert.deepEqual(p.errors, []);
        } finally {
            p.close();
        }
    }
});
