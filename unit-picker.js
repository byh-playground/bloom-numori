/* One picker, fixed type order, for research and non-consuming unit selection. */
globalThis.NumoriUnitPicker = (() => {
    'use strict';
    const types = Object.freeze(['shield', 'archer', 'spear', 'charger', 'thrower']);
    const make = (tag, className, text = '') => {
        const node = document.createElement(tag);
        node.className = className;
        node.textContent = text;
        return node;
    };
    function card(type, passive = false) {
        const node = make(passive ? 'span' : 'button', 'up-choice');
        if (!passive) {
            node.type = 'button';
            node.tabIndex = -1;
        }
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
        if (!passive) {
            const costs = make('span', 'up-requirements');
            costs.hidden = true;
            for (const kind of ['digits', 'operators']) {
                const value = make('span', 'up-requirement');
                value.dataset.resource = kind;
                costs.append(value);
            }
            node.append(costs);
        }
        return node;
    }
    function paint(node) {
        if (node.dataset.painted || !globalThis.NumoriWorld?.portrait) return;
        globalThis.NumoriWorld.portrait(node.querySelector('canvas'), node.dataset.unitChoice, 0);
        node.dataset.painted = 'true';
    }
    function create() {
        const root = make('div', 'up-picker');
        root.hidden = true;
        root.setAttribute('role', 'group');
        const header = make('div', 'up-header');
        const title = make('div', 'up-title');
        const stockView = make('div', 'up-stock');
        stockView.hidden = true;
        stockView.title = '작성 중인 식과 목표 풀이를 제외한 연구 가능 블록';
        const stockDigits = make('b', 'up-stock-digits');
        const stockOperators = make('b', 'up-stock-operators');
        const digitsGroup = make('span', 'up-stock-group', '숫자 ');
        const operatorsGroup = make('span', 'up-stock-group', '연산 ');
        digitsGroup.append(stockDigits);
        operatorsGroup.append(stockOperators);
        stockView.append(digitsGroup, operatorsGroup);
        header.append(title, stockView);
        const fan = make('div', 'up-fan');
        const buttons = types.map((type) => card(type));
        fan.append(...buttons);
        const detail = make('div', 'up-detail');
        detail.setAttribute('role', 'status');
        root.append(header, fan, detail);
        document.body.append(root);
        let anchor,
            mode = '',
            items = [],
            selected = null,
            current = null;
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
        function highlight(type = null) {
            selected = type;
            for (const button of buttons) {
                button.dataset.selected = String(button.dataset.unitChoice === type);
                button.dataset.current = String(button.dataset.unitChoice === current);
            }
            const item = items.find((entry) => entry.type === selected);
            const message =
                item?.detail ??
                (mode === 'research'
                    ? '병종을 선택하면 강화 효과가 표시돼요.'
                    : '다음 출격에 사용할 병종을 선택하세요.');
            if (detail.textContent !== message) detail.textContent = message;
        }
        function update(data, nextCurrent = current) {
            items = data.items;
            current = nextCurrent;
            const stock = data.stock;
            const key = JSON.stringify([items, current, stock]);
            if (signature === key) return;
            signature = key;
            stockView.hidden = mode !== 'research' || !stock;
            if (stock) {
                stockDigits.textContent = stock.digits;
                stockOperators.textContent = stock.operators;
                stockView.setAttribute('aria-label', '연구 가능 숫자 ' + stock.digits + '개, 연산 ' + stock.operators + '개');
            }
            for (const button of buttons) {
                const item = items.find((entry) => entry.type === button.dataset.unitChoice);
                if (!item) continue;
                button.dataset.ready = String(item.ready);
                button.dataset.max = String(!!item.max);
                button.setAttribute('aria-disabled', String(!item.ready));
                button.setAttribute(
                    'aria-label',
                    item.aria ?? globalThis.Battle.types[item.type].name + ' · ' + item.detail,
                );
                button.querySelector('.up-info').textContent = item.info;
                button.querySelector('.up-extra').textContent = item.extra || '';
                const costs = button.querySelector('.up-requirements');
                costs.hidden = !item.requirements;
                if (item.requirements) {
                    for (const value of costs.children) {
                        const kind = value.dataset.resource;
                        const cost = item.requirements[kind];
                        value.textContent = cost.count;
                        value.dataset.ready = String(cost.ready);
                        value.setAttribute('aria-label', (kind === 'digits' ? '숫자 ' : '연산 ') + cost.count + '개 필요 · ' + (cost.ready ? '충족' : '부족'));
                    }
                }
                paint(button);
            }
            highlight(selected);
        }
        function show(trigger, nextMode, data, nextCurrent = null) {
            if (!root.hidden) hide();
            anchor = trigger;
            mode = nextMode;
            selected = null;
            signature = '';
            root.hidden = false;
            root.dataset.mode = mode;
            root.setAttribute(
                'aria-label',
                mode === 'research' ? '연구 병종 선택' : '소환 병종 선택',
            );
            title.textContent =
                mode === 'research' ? '병종 연구' : '다음 출격 병종 · 놓으면 선택';
            update(data, nextCurrent);
            position();
            trigger.setAttribute('aria-expanded', 'true');
        }
        function hide() {
            if (root.hidden) return;
            root.hidden = true;
            anchor?.setAttribute('aria-expanded', 'false');
            mode = '';
            selected = null;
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
        return {
            show,
            hide,
            update,
            highlight,
            hit,
            bounds: () => (root.hidden ? null : root.getBoundingClientRect()),
            get visible() {
                return !root.hidden;
            },
            get mode() {
                return mode;
            },
            destroy() {
                hide();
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
