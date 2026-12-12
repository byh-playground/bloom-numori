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
        const list = make('div', 'up-list');
        const track = make('div', 'up-track');
        track.setAttribute('aria-hidden', 'true');
        const stops = types.map((type) => {
            const stop = make('span');
            stop.dataset.stop = type;
            return stop;
        });
        track.append(...stops);
        const buttons = types.map((type) => card(type));
        list.append(...buttons);
        const detail = make('div', 'up-detail');
        detail.setAttribute('role', 'status');
        root.append(head, list, detail, track);
        document.body.append(root);
        let anchor,
            mode = '',
            items = [],
            selected = null,
            current = null,
            resources = null;
        let signature = '';
        // The thumb moves on a short scale beside the full-size preview.
        // Derive both the visible stops and hit boundaries from the initial press.
        const slide = { neutralPx: 14, stepPx: 24, driftPx: 56 };
        let origin;
        function position(pointer) {
            const rect = anchor.getBoundingClientRect();
            const x = pointer?.x ?? rect.left + rect.width / 2;
            const y = pointer?.y ?? rect.top + rect.height / 2;
            const gap = 6;
            const down = y < 100;
            const room = down ? window.innerHeight - y : y;
            const step = Math.min(slide.stepPx, (room - gap - slide.neutralPx) / types.length);
            const span = step * types.length;
            origin = pointer ? { x, y, step, down, touch: pointer.touch } : null;
            track.hidden = !pointer;
            track.style.left = x + 'px';
            track.style.top = (down ? y + slide.neutralPx : y - slide.neutralPx - span) + 'px';
            track.style.height = span + 'px';
            const margin = 34;
            const leftSide = x >= window.innerWidth / 2;
            const space = (leftSide ? x : window.innerWidth - x) - margin - gap;
            const width = Math.min(264, window.innerWidth - 2 * gap, Math.max(154, space));
            root.style.width = width + 'px';
            const left = leftSide ? x - width - margin : x + margin;
            root.style.left = Math.max(gap, Math.min(window.innerWidth - width - gap, left)) + 'px';
            const height = root.offsetHeight;
            // A press near the inner edge of a wide trigger can leave very little
            // room beside the finger. Keep the list clear of the entire slide.
            const above = y - slide.neutralPx - span - gap - height;
            const top = down ? y : space < width && above >= gap ? above : y - height + 12;
            root.style.top = Math.max(gap, Math.min(window.innerHeight - height - gap, top)) + 'px';
            highlight();
        }
        function highlight(type = null) {
            selected = type;
            for (const stop of stops) stop.dataset.selected = String(stop.dataset.stop === type);
            for (const button of buttons) {
                button.dataset.selected = String(button.dataset.unitChoice === type);
                button.dataset.current = String(button.dataset.unitChoice === current);
            }
            const item = items.find((entry) => entry.type === selected);
            const message =
                item?.detail ??
                (origin
                    ? (origin.down ? '아래' : '위') + '로 밀고 놓기 · 제자리 취소'
                    : '↑ ↓ 선택 · 키를 놓으면 확정');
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
        function show(
            trigger,
            nextMode,
            nextItems,
            nextCurrent = null,
            nextResources = null,
            pointer = null,
        ) {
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
            title.textContent = mode === 'research' ? '병종 연구' : '다음 출격 병종';
            update(nextItems, nextCurrent, nextResources);
            position(pointer);
            trigger.setAttribute('aria-expanded', 'true');
        }
        function hide() {
            if (root.hidden) return;
            root.hidden = true;
            anchor?.setAttribute('aria-expanded', 'false');
            mode = '';
            origin = null;
            selected = null;
        }
        function accepts(x, y) {
            if (root.hidden || !origin) return false;
            const dx = Math.abs(x - origin.x);
            if (
                dx <= slide.driftPx &&
                Math.abs(y - origin.y) <=
                    slide.neutralPx + types.length * origin.step + slide.driftPx
            )
                return true;
            if (origin.touch) return false;
            const r = root.getBoundingClientRect();
            return (
                x >= Math.min(origin.x, r.left) - 12 &&
                x <= Math.max(origin.x, r.right) + 12 &&
                y >= Math.min(origin.y, r.top) - 12 &&
                y <= Math.max(origin.y, r.bottom) + 12
            );
        }
        function hit(x, y) {
            if (!origin || root.hidden) return null;
            if (!origin.touch) {
                const rect = list.getBoundingClientRect();
                if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
                    const index = Math.floor(((y - rect.top) * types.length) / rect.height);
                    return types[Math.min(types.length - 1, index)];
                }
                if (Math.abs(x - origin.x) > slide.driftPx) return null;
            }
            const travel = (y - origin.y) * (origin.down ? 1 : -1) - slide.neutralPx;
            if (travel < 0) return null;
            const index = Math.min(types.length - 1, Math.floor(travel / origin.step));
            return types[origin.down ? index : types.length - 1 - index];
        }
        return {
            show,
            hide,
            update,
            highlight,
            hit,
            accepts,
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
