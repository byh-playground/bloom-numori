/* Persistent player progression, independent of the selected match stage. */
globalThis.NumoriLearningProgress = (() => {
    'use strict';
    const XP_PER_LEVEL = 150;
    const rewards = Object.freeze({ unit: 1, tower: 50, base: 100 });
    const curriculum = (mode) =>
        mode === 'adult' ? globalThis.NumoriAdult : globalThis.NumoriKids;
    const key = (mode) => 'numori.' + mode + '.progress.v2';
    const legacyKey = (mode) => 'numori.' + mode + '.xp.v1';
    const maxStage = (mode) => curriculum(mode).stages.length;
    const validXp = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : 0);
    function progress(mode, xp) {
        const value = validXp(xp);
        const level = Math.min(maxStage(mode), Math.floor(value / XP_PER_LEVEL) + 1);
        const max = level === maxStage(mode);
        return {
            level,
            current: max ? XP_PER_LEVEL : value % XP_PER_LEVEL,
            next: max ? null : XP_PER_LEVEL,
            ratio: max ? 1 : (value % XP_PER_LEVEL) / XP_PER_LEVEL,
        };
    }
    function normalize(mode, profile = {}) {
        const xp = validXp(profile?.xp);
        const level = progress(mode, xp).level;
        const cleared = Array.isArray(profile?.cleared)
            ? [
                  ...new Set(
                      profile.cleared.filter((n) => Number.isInteger(n) && n >= 1 && n <= level),
                  ),
              ].sort((a, b) => a - b)
            : [];
        return { xp, cleared };
    }
    function migrate(mode, oldXp) {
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
        // Preserve old unlocks and partial progress, but never invent stage victories.
        return normalize(mode, { xp: index * XP_PER_LEVEL + partial, cleared: [] });
    }
    function load(mode, store) {
        try {
            const raw = store.getItem(key(mode));
            if (raw !== null) {
                try {
                    const parsed = JSON.parse(raw);
                    if (parsed && Number.isSafeInteger(parsed.xp) && parsed.xp >= 0)
                        return normalize(mode, parsed);
                } catch {
                    // Fall back to the old profile if the new record is corrupt.
                }
            }
            const profile = migrate(mode, Number(store.getItem(legacyKey(mode))));
            save(mode, store, profile);
            return profile;
        } catch {
            return normalize(mode);
        }
    }
    function save(mode, store, profile) {
        try {
            store.setItem(key(mode), JSON.stringify(normalize(mode, profile)));
        } catch {
            // A private or full storage must not prevent the current session from progressing.
        }
    }
    function canPlay(mode, profile, stage) {
        return Number.isInteger(stage) && stage >= 1 && stage <= progress(mode, profile.xp).level;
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
    function snapshot(mode, initial, stage, battle, side = 0) {
        const earned = reward(battle, side);
        const won = battle.winner === side;
        const profile = normalize(mode, {
            xp: Math.min(Number.MAX_SAFE_INTEGER, initial.xp + earned.total),
            cleared: won ? [...initial.cleared, stage] : initial.cleared,
        });
        return {
            mode,
            stage,
            earned,
            profile,
            progress: progress(mode, profile.xp),
            initialLevel: progress(mode, initial.xp).level,
            won,
        };
    }
    return Object.freeze({
        XP_PER_LEVEL,
        rewards,
        key,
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
