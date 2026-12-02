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
    const resourceKinds = Object.freeze([
        { key: 'digits', label: '숫자', symbol: '123' },
        { key: 'operators', label: '연산자', symbol: '±' },
    ]);
    function resourceCell(kind, stock = false) {
        const cell = make('span', stock ? 'up-stock-item' : 'up-requirement');
        cell.dataset.resource = kind.key;
        const symbol = make('span', 'up-resource-symbol', kind.symbol);
        symbol.setAttribute('aria-hidden', 'true');
        cell.append(symbol, make('b', 'up-resource-count'));
        if (!stock) {
            const mark = make('span', 'up-resource-mark');
            mark.setAttribute('aria-hidden', 'true');
            cell.append(mark);
        }
        return cell;
    }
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
            const level = make('b', 'up-research-level');
            const costs = make('span', 'up-requirements');
            costs.append(...resourceKinds.map((kind) => resourceCell(kind)));
            costs.append(make('b', 'up-max', 'MAX'));
            level.hidden = costs.hidden = true;
            node.append(level, costs);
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
        const head = make('div', 'up-head');
        const title = make('div', 'up-title');
        const stock = make('div', 'up-stock');
        stock.hidden = true;
        stock.title = '작성 중인 식, 보관식, 현재 목표 풀이에 예약된 블록을 제외한 연구 가능 수량';
        stock.append(
            make('span', 'up-stock-label', '사용 가능'),
            ...resourceKinds.map((kind) => resourceCell(kind, true)),
        );
        head.append(title, stock);
        const fan = make('div', 'up-fan');
        const buttons = types.map((type) => card(type));
        fan.append(...buttons);
        const detail = make('div', 'up-detail');
        detail.setAttribute('role', 'status');
        root.append(head, fan, detail);
        document.body.append(root);
        let anchor,
            mode = '',
            items = [],
            selected = null,
            current = null,
            resources = null;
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
                    ? '병종을 가리켜 강화 효과 확인'
                    : '다음 출격에 사용할 병종을 선택하세요.');
            if (detail.textContent !== message) detail.textContent = message;
        }
        function update(nextItems, nextCurrent = current, nextResources = resources) {
            items = nextItems;
            current = nextCurrent;
            resources = nextResources;
            const key = JSON.stringify([items, current, resources]);
            if (signature === key) return;
            signature = key;
            const researching = mode === 'research';
            stock.hidden = !researching;
            if (researching && resources) {
                for (const kind of resourceKinds) {
                    const cell = stock.querySelector('[data-resource="' + kind.key + '"]');
                    cell.querySelector('.up-resource-count').textContent = resources[kind.key];
                    cell.setAttribute(
                        'aria-label',
                        '사용 가능한 ' + kind.label + ' ' + resources[kind.key] + '개',
                    );
                }
            }
            for (const button of buttons) {
                const item = items.find((entry) => entry.type === button.dataset.unitChoice);
                if (!item) continue;
                button.dataset.ready = String(item.ready);
                button.setAttribute('aria-disabled', String(!item.ready));
                const info = button.querySelector('.up-info');
                const extra = button.querySelector('.up-extra');
                const level = button.querySelector('.up-research-level');
                const costs = button.querySelector('.up-requirements');
                info.hidden = extra.hidden = researching;
                level.hidden = costs.hidden = !researching;
                let label = globalThis.Battle.types[item.type].name + ' · ' + item.detail;
                if (researching) {
                    button.dataset.max = String(!!item.max);
                    level.textContent = item.max
                        ? 'Lv.' + item.level
                        : item.level + ' → ' + item.next;
                    costs.querySelector('.up-max').hidden = !item.max;
                    label =
                        globalThis.Battle.types[item.type].name +
                        ' · ' +
                        level.textContent +
                        ' · ' +
                        item.detail;
                    for (const kind of resourceKinds) {
                        const cell = costs.querySelector('[data-resource="' + kind.key + '"]');
                        cell.hidden = !!item.max;
                        if (item.max) continue;
                        const requirement = item.requirements[kind.key];
                        cell.dataset.met = String(requirement.met);
                        cell.querySelector('.up-resource-count').textContent = requirement.count;
                        cell.querySelector('.up-resource-mark').textContent = requirement.met
                            ? '✓'
                            : '!';
                        const description =
                            kind.label +
                            ' ' +
                            requirement.count +
                            '개 필요 · ' +
                            (requirement.met ? '충족' : '부족');
                        cell.setAttribute('aria-label', description);
                        label += ' · ' + description;
                    }
                } else {
                    delete button.dataset.max;
                    info.textContent = item.info;
                    extra.textContent = item.extra || '';
                }
                button.setAttribute('aria-label', label);
                paint(button);
            }
            highlight(selected);
        }
        function show(trigger, nextMode, nextItems, nextCurrent = null, nextResources = null) {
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
            title.textContent = mode === 'research' ? '병종 연구' : '다음 출격 병종 · 놓으면 선택';
            update(nextItems, nextCurrent, nextResources);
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
