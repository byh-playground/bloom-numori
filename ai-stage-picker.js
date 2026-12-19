// AI setup chooses an operation, then a local desk, then a difficulty.
// Formula presets and combat rules are owned by the existing session.
globalThis.NumoriAiStagePicker = class NumoriAiStagePicker {
    #stage = null;
    #answerMode = null;
    #last = null;
    static #preference = 'numori-ai-stage';

    constructor(dialog, modes, onStart) {
        this.dialog = dialog;
        this.onStart = onStart;
        this.setup = dialog.querySelector('#aiSetup');
        this.repeat = dialog.querySelector('#aiRepeat');
        this.summary = dialog.querySelector('#aiRepeatSummary');
        this.playAgain = dialog.querySelector('#aiPlayAgain');
        this.difficulty = dialog.querySelector('#difficulty');
        this.levels = new Map(
            [...this.difficulty.querySelectorAll('[data-level]')].map((button) => [
                button.dataset.level,
                button.textContent,
            ]),
        );
        this.steps = [...dialog.querySelectorAll('#aiSetupSteps [data-ai-step]')];
        this.status = dialog.querySelector('#aiSetupStatus');
        this.cards = modes.map((mode) => this.#createCard(mode));
        dialog.querySelector('#aiStages').append(...this.cards.map(({ item }) => item));
        try {
            const saved = JSON.parse(localStorage.getItem(NumoriAiStagePicker.#preference));
            const stage = modes.find(({ id }) => id === saved?.id);
            if (
                stage &&
                this.levels.has(saved.level) &&
                typeof saved.answerMode === 'boolean' &&
                (!saved.answerMode || stage.operator)
            )
                this.#last = { stage, answerMode: saved.answerMode, level: saved.level };
        } catch {
            // The setup works normally without storage.
        }
        this.difficulty.addEventListener('click', (event) => {
            const level = event.target.closest('button[data-level]')?.dataset.level;
            if (!this.levels.has(level) || !this.#stage || this.#answerMode === null) return;
            this.#launch({ stage: this.#stage, answerMode: this.#answerMode, level });
        });
        this.playAgain.addEventListener('click', () => {
            if (this.#last) this.#launch(this.#last);
        });
        dialog.querySelector('#aiChangeSetup').addEventListener('click', () => {
            this.#showRepeat(false);
            this.cards.find(({ mode }) => mode === this.#stage)?.button.focus();
        });
        this.#render();
    }

    open() {
        this.#stage = this.#last?.stage ?? null;
        this.#answerMode = this.#last?.answerMode ?? null;
        this.#render();
        this.#showRepeat(Boolean(this.#last));
        this.dialog.showModal();
        if (this.#last) this.playAgain.focus();
    }

    #showRepeat(show) {
        this.setup.hidden = show;
        this.repeat.hidden = !show;
        if (!show) return;
        const { stage, answerMode, level } = this.#last;
        this.summary.textContent = [
            stage.label,
            stage.operator ? (answerMode ? '답 맞히기' : '식 만들기') : null,
            this.levels.get(level),
        ]
            .filter(Boolean)
            .join(' · ');
    }

    #launch({ stage, answerMode, level }) {
        if (!this.dialog.open) return;
        this.#last = { stage, answerMode, level };
        try {
            localStorage.setItem(
                NumoriAiStagePicker.#preference,
                JSON.stringify({ id: stage.id, answerMode, level }),
            );
        } catch {
            // Keep the current selection in memory when storage is unavailable.
        }
        this.close();
        this.onStart({ level, formulaMode: stage.id, answerMode });
    }

    close() {
        this.dialog.close();
    }

    #createCard(mode) {
        const examples = {
            multiplication: ['6 × 7 = □', '□ × □ = 42'],
            addition: ['3 + 5 = □', '□ + □ = 8'],
            free: ['(2 + 3) × 4 = 20'],
        }[mode.id];
        const item = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'ai-stage';
        button.dataset.aiStage = mode.id;
        const label = document.createElement('strong');
        label.textContent = mode.label;
        const preview = document.createElement('small');
        preview.textContent = mode.operator
            ? '답 맞히기 ' + examples[0] + ' / 식 만들기 ' + examples[1]
            : examples[0];
        button.append(label, preview);
        item.append(button);

        const choices = document.createElement('div');
        choices.id = 'ai-ways-' + mode.id;
        choices.className = 'ai-ways';
        choices.setAttribute('role', 'group');
        choices.setAttribute('aria-label', mode.label + ' 풀이 방식');
        const ways = [];
        if (mode.operator) {
            button.setAttribute('aria-controls', choices.id);
            for (const [i, name] of ['답 맞히기', '식 만들기'].entries()) {
                const way = document.createElement('button');
                way.type = 'button';
                way.dataset.aiWay = i === 0 ? 'answer' : 'expression';
                const title = document.createElement('strong');
                title.textContent = name;
                const example = document.createElement('small');
                example.textContent = examples[i];
                way.append(title, example);
                way.addEventListener('click', () => {
                    this.#answerMode = i === 0;
                    this.#render();
                });
                ways.push(way);
                choices.append(way);
            }
            item.append(choices);
        }
        button.addEventListener('click', () => {
            const wasOpen = mode === this.#stage;
            this.#stage = wasOpen && mode.operator ? null : mode;
            this.#answerMode = mode.operator ? null : false;
            this.#render();
        });
        return { item, button, choices, ways, mode };
    }

    #render() {
        for (const { button, choices, ways, mode } of this.cards) {
            const selected = this.#stage === mode;
            button.dataset.selected = String(selected);
            if (mode.operator) button.setAttribute('aria-expanded', String(selected));
            else button.setAttribute('aria-pressed', String(selected));
            choices.hidden = !selected;
            for (const [i, way] of ways.entries())
                way.setAttribute(
                    'aria-pressed',
                    String(selected && this.#answerMode === (i === 0)),
                );
        }
        this.difficulty.hidden = this.#answerMode === null;
        this.#renderProgress();
    }

    #renderProgress() {
        const current = !this.#stage ? 'stage' : this.#answerMode === null ? 'way' : 'difficulty';
        const active = this.steps.findIndex((step) => step.dataset.aiStep === current);
        for (const [index, step] of this.steps.entries()) {
            step.hidden = step.dataset.aiStep === 'way' && this.#stage?.operator === null;
            step.dataset.done = String(index < active && !step.hidden);
            if (index === active) step.setAttribute('aria-current', 'step');
            else step.removeAttribute('aria-current');
        }
        this.status.textContent = {
            stage: '연산에 따라 2~3번 선택하면 시작해요.',
            way: '2번 남았어요. 풀이 방식을 골라요.',
            difficulty: '마지막 선택이에요. 난이도를 누르면 바로 시작해요.',
        }[current];
    }
};
