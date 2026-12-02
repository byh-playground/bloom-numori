/* One picker, fixed type order, for research, summoning and prepared orders. */
globalThis.NumoriUnitPicker = (() => {
    'use strict';
    const types = Object.freeze(['shield', 'archer', 'spear', 'charger', 'thrower']);
    const routes = ['upper', 'bridge', 'supply'];
    const routeLabels = ['← 상단', '중앙', '하단 →'];
    const make = (tag, className, text = '') => {
        const node = document.createElement(tag);
        node.className = className;
        node.textContent = text;
        return node;
    };
    function card(type, passive = false) {
        const node = make(passive ? 'span' : 'button', 'up-choice');
        if (!passive) node.type = 'button';
        node.dataset.unitChoice = type;
        const portrait = document.createElement('canvas');
        portrait.width = portrait.height = 48;
        portrait.setAttribute('aria-hidden', 'true');
        node.append(
            portrait,
            make('b', 'up-name', globalThis.Battle.types[type].name),
            make('small', 'up-info'),
            make('small', 'up-extra'),
        );
        return node;
    }
    function paint(node) {
        if (node.dataset.painted || !globalThis.NumoriWorld?.portrait) return;
        globalThis.NumoriWorld.portrait(node.querySelector('canvas'), node.dataset.unitChoice, 0);
        node.dataset.painted = 'true';
    }
    function create({ onChoose, onClose } = {}) {
        const root = make('div', 'up-picker');
        root.hidden = true;
        root.setAttribute('role', 'group');
        const title = make('div', 'up-title');
        const fan = make('div', 'up-fan');
        const buttons = types.map((type) => card(type));
        fan.append(...buttons);
        const detail = make('div', 'up-detail');
        detail.setAttribute('role', 'status');
        const routeRow = make('div', 'up-routes');
        const routeNodes = routes.map((route, i) => {
            const node = make('span', 'up-route', routeLabels[i]);
            node.dataset.unitRoute = route;
            return node;
        });
        routeRow.append(...routeNodes);
        root.append(title, fan, detail, routeRow);
        document.body.append(root);
        let anchor,
            mode = '',
            items = [],
            selected = null,
            current = null,
            route = 'bridge';
        let signature = '';
        function position() {
            const rect = anchor.getBoundingClientRect();
            const width = Math.min(344, window.innerWidth - 12);
            root.style.width = width + 'px';
            root.style.left =
                Math.max(
                    6,
                    Math.min(window.innerWidth - width - 6, rect.left + rect.width / 2 - width / 2),
                ) + 'px';
            const height = root.offsetHeight;
            root.style.top =
                (rect.top >= height + 10
                    ? rect.top - height - 5
                    : Math.max(5, Math.min(window.innerHeight - height - 5, rect.bottom + 5))) +
                'px';
        }
        function highlight(type = null, nextRoute = 'bridge') {
            selected = type;
            route = nextRoute;
            for (const button of buttons) {
                button.dataset.selected = String(button.dataset.unitChoice === type);
                button.dataset.current = String(button.dataset.unitChoice === current);
            }
            const item = items.find((entry) => entry.type === selected);
            const message =
                item?.detail ??
                (mode === 'research'
                    ? '병종을 고르면 강화 효과와 연구 비용을 확인해요.'
                    : mode === 'select'
                      ? '다음 출격에 사용할 병종을 선택하세요.'
                      : '병종 위에서 놓거나 전선까지 이동해 놓으세요.');
            if (detail.textContent !== message) detail.textContent = message;
            routeRow.dataset.chosen = String(Boolean(type));
            for (const node of routeNodes)
                node.dataset.selected = String(node.dataset.unitRoute === route && Boolean(type));
        }
        function update(nextItems, nextCurrent = current) {
            items = nextItems;
            current = nextCurrent;
            const key = JSON.stringify([items, current]);
            if (signature === key) return;
            signature = key;
            for (const button of buttons) {
                const item = items.find((entry) => entry.type === button.dataset.unitChoice);
                if (!item) continue;
                button.dataset.ready = String(item.ready);
                button.setAttribute('aria-disabled', String(!item.ready));
                button.setAttribute(
                    'aria-label',
                    globalThis.Battle.types[item.type].name + ' · ' + item.detail,
                );
                button.querySelector('.up-info').textContent = item.info;
                button.querySelector('.up-extra').textContent = item.extra || '';
                paint(button);
            }
            highlight(selected, route);
        }
        function show(trigger, nextMode, nextItems, nextCurrent = null, focus = false) {
            if (!root.hidden) hide();
            anchor = trigger;
            mode = nextMode;
            selected = null;
            route = 'bridge';
            signature = '';
            root.hidden = false;
            root.dataset.mode = mode;
            root.setAttribute(
                'aria-label',
                mode === 'research' ? '연구 병종 선택' : '소환 병종 선택',
            );
            title.textContent =
                mode === 'research'
                    ? '병종 연구 · 놓으면 시작'
                    : mode === 'hold'
                      ? '병력 준비 · 병종 선택'
                      : '병종 선택 · 놓으면 출격';
            if (mode === 'select') title.textContent = '다음 출격 병종';
            routeRow.hidden = mode !== 'produce';
            update(nextItems, nextCurrent);
            position();
            trigger.setAttribute('aria-expanded', 'true');
            if (focus)
                (
                    buttons.find((button) => button.dataset.unitChoice === nextCurrent) ??
                    buttons[0]
                ).focus({ preventScroll: true });
        }
        function hide(restore = false) {
            if (root.hidden) return;
            root.hidden = true;
            anchor?.setAttribute('aria-expanded', 'false');
            if (restore) anchor?.focus({ preventScroll: true });
            mode = '';
            selected = null;
            onClose?.();
        }
        function contains(x, y, node) {
            const r = node.getBoundingClientRect();
            return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
        }
        function hit(x, y) {
            if (root.hidden) return null;
            const direct = buttons.find((node) => contains(x, y, node));
            if (direct) return direct.dataset.unitChoice;
            // Small gaps between the five fan sectors are also selectable.
            if (!contains(x, y, fan)) return null;
            let nearest = null,
                distance = 18;
            for (const node of buttons) {
                const r = node.getBoundingClientRect();
                const d = Math.hypot(
                    Math.max(r.left - x, x - r.right, 0),
                    Math.max(r.top - y, y - r.bottom, 0),
                );
                if (d < distance) {
                    nearest = node.dataset.unitChoice;
                    distance = d;
                }
            }
            return nearest;
        }
        function routeAt(x, y) {
            if (routeRow.hidden || !selected) return null;
            return routeNodes.find((node) => contains(x, y, node))?.dataset.unitRoute ?? null;
        }
        root.addEventListener('click', (event) => {
            const button = event.target.closest('[data-unit-choice]');
            if (!button) return;
            const type = button.dataset.unitChoice;
            const chosenMode = mode;
            hide(true);
            onChoose?.(type, chosenMode, 'bridge');
        });
        root.addEventListener('pointerover', (event) => {
            const button = event.target.closest('[data-unit-choice]');
            if (button) highlight(button.dataset.unitChoice);
        });
        root.addEventListener('focusin', (event) => {
            if (event.target.dataset.unitChoice) highlight(event.target.dataset.unitChoice);
        });
        root.addEventListener('keydown', (event) => {
            if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
            event.preventDefault();
            const index = buttons.indexOf(document.activeElement);
            const delta = ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 1;
            buttons[(index + delta + buttons.length) % buttons.length].focus({
                preventScroll: true,
            });
        });
        function outside(event) {
            if (!root.hidden && !root.contains(event.target) && !anchor?.contains(event.target))
                hide();
        }
        document.addEventListener('pointerdown', outside);
        window.addEventListener('resize', hide);
        return {
            show,
            hide,
            update,
            highlight,
            hit,
            routeAt,
            get visible() {
                return !root.hidden;
            },
            get mode() {
                return mode;
            },
            destroy() {
                document.removeEventListener('pointerdown', outside);
                window.removeEventListener('resize', hide);
                root.remove();
            },
        };
    }
    function mini(parent) {
        const root = make('div', 'up-mini');
        root.hidden = true;
        const nodes = types.map((type) => card(type, true));
        root.append(...nodes);
        parent.append(root);
        return {
            show(type, mode) {
                root.hidden = false;
                root.dataset.mode = mode;
                for (const node of nodes) {
                    node.dataset.selected = String(node.dataset.unitChoice === type);
                    paint(node);
                }
            },
            hide() {
                root.hidden = true;
            },
        };
    }
    return Object.freeze({ types, create, mini });
})();
