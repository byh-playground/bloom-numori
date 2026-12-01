/* One campaign profile: levels and stage numbers share a single sequence. */
globalThis.NumoriLearningProgress = (() => {
    'use strict';
    const XP_PER_LEVEL = 150;
    const rewards = Object.freeze({ unit: 1, tower: 50, base: 100 });
    const K = globalThis.NumoriKids;
    const A = globalThis.NumoriAdult;
    const key = 'numori.campaign.progress.v3';
    const curriculum = (mode) => (mode === 'adult' ? A : K);
    const stages = Object.freeze([
        ...K.stages.map((stage, i) => Object.freeze({ ...stage, number: i + 1, mode: 'kids' })),
        ...A.stages.map((stage, i) =>
            Object.freeze({ ...stage, number: A.firstStage + i, mode: 'adult' }),
        ),
    ]);
    const stage = (number) => stages[number - 1];
    const validXp = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : 0);
    const maxLevelXp = (stages.length - 1) * XP_PER_LEVEL;
    // Legacy profiles lack levelXp. Preserve their existing unlocks on migration.
    // New profiles keep lifetime battle XP and sequential learning credit separate.
    function levelCredit(profile) {
        const xp = validXp(profile?.xp);
        const credit =
            Number.isSafeInteger(profile?.levelXp) && profile.levelXp >= 0 ? profile.levelXp : xp;
        return Math.min(xp, credit, maxLevelXp);
    }
    function progress(profile) {
        const value =
            typeof profile === 'number'
                ? Math.min(validXp(profile), maxLevelXp)
                : levelCredit(profile);
        const level = Math.min(stages.length, Math.floor(value / XP_PER_LEVEL) + 1);
        const max = level === stages.length;
        return {
            level,
            current: max ? XP_PER_LEVEL : value % XP_PER_LEVEL,
            next: max ? null : XP_PER_LEVEL,
            ratio: max ? 1 : (value % XP_PER_LEVEL) / XP_PER_LEVEL,
        };
    }
    function normalize(profile = {}) {
        const xp = validXp(profile?.xp);
        const levelXp = levelCredit(profile);
        const level = progress(levelXp).level;
        const cleared = Array.isArray(profile?.cleared)
            ? [
                  ...new Set(
                      profile.cleared.filter((n) => Number.isInteger(n) && n >= 1 && n <= level),
                  ),
              ].sort((a, b) => a - b)
            : [];
        return { xp, levelXp, cleared };
    }
    function fromLegacyXp(mode, oldXp) {
        const thresholds = curriculum(mode).legacyXpThresholds;
        const value = validXp(oldXp);
        let index = thresholds.length - 1;
        while (index > 0 && value < thresholds[index]) index--;
        const next = thresholds[index + 1];
        const partial =
            next === undefined
                ? 0
                : Math.floor(
                      ((value - thresholds[index]) / (next - thresholds[index])) * XP_PER_LEVEL,
                  );
        return { xp: index * XP_PER_LEVEL + partial, cleared: [] };
    }
    function readOld(mode, store) {
        try {
            const raw = store.getItem('numori.' + mode + '.progress.v2');
            if (raw !== null) {
                try {
                    const parsed = JSON.parse(raw);
                    if (parsed && Number.isSafeInteger(parsed.xp) && parsed.xp >= 0)
                        return {
                            xp: parsed.xp,
                            cleared: Array.isArray(parsed.cleared) ? parsed.cleared : [],
                        };
                } catch {
                    // Fall back to the original answer-based progress.
                }
            }
            return fromLegacyXp(mode, Number(store.getItem('numori.' + mode + '.xp.v1')));
        } catch {
            return { xp: 0, cleared: [] };
        }
    }
    function migrate(kids, adult) {
        const kidXp = validXp(kids?.xp);
        const adultXp = validXp(adult?.xp);
        const adultOldMax = A.legacyXpThresholds.length;
        const oldAdultLevel = Math.min(adultOldMax, Math.floor(adultXp / XP_PER_LEVEL) + 1);
        const oldKidLevel = Math.min(K.stages.length, Math.floor(kidXp / XP_PER_LEVEL) + 1);
        const oldAdultCleared = Array.isArray(adult?.cleared)
            ? adult.cleared.filter((n) => Number.isInteger(n) && n >= 1 && n <= oldAdultLevel)
            : [];
        const oldKidCleared = Array.isArray(kids?.cleared)
            ? kids.cleared.filter((n) => Number.isInteger(n) && n >= 1 && n <= oldKidLevel)
            : [];
        const mappedAdult = oldAdultLevel <= 4 ? A.firstStage : A.firstStage + oldAdultLevel - 4;
        // A player who previously earned adult XP keeps access to that advanced content.
        // An unopened/empty adult profile must not unlock stages for a new player.
        const floor =
            adultXp > 0 || oldAdultCleared.length
                ? (mappedAdult - 1) * XP_PER_LEVEL + (adultXp % XP_PER_LEVEL)
                : 0;
        const xp = Math.min(Number.MAX_SAFE_INTEGER, Math.max(kidXp + adultXp, floor));
        return normalize({
            xp,
            // Old individual arithmetic victories are not wins in the new free-form stage.
            cleared: [
                ...oldKidCleared,
                ...oldAdultCleared.filter((n) => n >= 5).map((n) => A.firstStage + n - 4),
            ],
        });
    }
    function load(store) {
        try {
            const raw = store.getItem(key);
            if (raw !== null) {
                try {
                    const parsed = JSON.parse(raw);
                    if (parsed && Number.isSafeInteger(parsed.xp) && parsed.xp >= 0) {
                        const profile = normalize(parsed);
                        // Persist the additive migration once, so surplus XP cannot
                        // turn into additional levels after reload.
                        if (parsed.levelXp !== profile.levelXp) save(store, profile);
                        return profile;
                    }
                } catch {
                    // A damaged profile can be recovered from old progression.
                }
            }
            const profile = migrate(readOld('kids', store), readOld('adult', store));
            save(store, profile);
            return profile;
        } catch {
            return normalize();
        }
    }
    function save(store, profile) {
        try {
            store.setItem(key, JSON.stringify(normalize(profile)));
        } catch {
            // Private mode or a full store must not prevent session progression.
        }
    }
    function canPlay(profile, number) {
        return Number.isInteger(number) && number >= 1 && number <= progress(profile).level;
    }
    function reward(battle, side = 0) {
        const enemy = 1 - side;
        const kills = battle.stats.deaths[enemy];
        const towers = battle.stats.towerLosses[enemy];
        const base = battle.bases[enemy].hp <= 0 ? 1 : 0;
        const unitXp = kills * rewards.unit;
        const towerXp = towers * rewards.tower;
        const baseXp = base * rewards.base;
        return { kills, towers, base, unitXp, towerXp, baseXp, total: unitXp + towerXp + baseXp };
    }
    function snapshot(initial, number, battle, side = 0) {
        const earned = reward(battle, side);
        const won = battle.winner === side;
        const start = normalize(initial);
        const initialLevel = progress(start).level;
        // Only practice of the highest unlocked lesson advances learning.
        // A match can unlock its successor, never lessons after that successor.
        const levelXp =
            number === initialLevel && initialLevel < stages.length
                ? Math.min(initialLevel * XP_PER_LEVEL, start.levelXp + earned.total)
                : start.levelXp;
        const profile = normalize({
            xp: Math.min(Number.MAX_SAFE_INTEGER, start.xp + earned.total),
            levelXp,
            cleared: won ? [...start.cleared, number] : start.cleared,
        });
        const current = progress(profile);
        const unlocked = current.level > initialLevel;
        const replay = number < initialLevel;
        const stageLabel = unlocked
            ? '다음 단계 해금'
            : current.next === null
              ? '최고 레벨'
              : replay
                ? '재도전 · 누적 XP'
                : current.current + ' / ' + current.next + ' XP';
        return {
            mode: stage(number).mode,
            stage: number,
            earned,
            profile,
            progress: {
                ...current,
                stageLabel,
                stageRatio: unlocked || current.next === null ? 1 : replay ? 0 : current.ratio,
            },
            initialLevel,
            levelGain: profile.levelXp - start.levelXp,
            won,
        };
    }
    return Object.freeze({
        XP_PER_LEVEL,
        rewards,
        key,
        stages,
        stage,
        curriculum,
        progress,
        normalize,
        migrate,
        load,
        save,
        canPlay,
        reward,
        snapshot,
    });
})();
