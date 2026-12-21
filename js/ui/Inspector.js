// js/ui/Inspector.js
// Инлайновый редактор выделенного объекта прямо в правой панели.
// Модальный «РЕДАКТОР СИСТЕМЫ» остаётся как альтернативный путь
// (генератор, импорт/экспорт, пакетные операции).
//
// Принцип: никакой кнопки «сохранить». Любое изменение применяется
// сразу и сразу же проходит через SystemOps, чтобы не разъезжались
// parent.children, period, soi и журнал истории.

import { calculateTrueAnomaly } from '../physics/Kepler.js';
import {
    attachToParent,
    refreshOrbitalDerived,
    convertEntityType,
    setTrueAnomaly
} from '../engine/SystemOps.js';

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

export class Inspector {
    /**
     * deps: {
     *   getEntities(), timeManager, onChange(), setSelected(entity),
     *   bodySprites: {...}, shipSprites: {...}, guToKm
     * }
     */
    constructor(container, deps) {
        this.el = container;
        this.deps = deps;
        this.entity = null;
        this.lastRefresh = 0;
        this.collapsed = false;

        this.el.innerHTML = this.template();
        this.$ = (id) => this.el.querySelector('#' + id);
        this.bind();
    }

    template() {
        return `
        <div class="insp">
            <div class="insp-head">
                <span>ПАРАМЕТРЫ ОБЪЕКТА</span>
                <button type="button" id="ins-toggle" class="insp-toggle">[-]</button>
            </div>
            <div class="insp-body" id="ins-body">

                <div class="insp-row">
                    <label class="insp-f insp-wide">ИМЯ
                        <input type="text" id="ins-name" class="insp-input">
                    </label>
                </div>

                <div class="insp-row">
                    <label class="insp-f">ТИП
                        <select id="ins-type" class="insp-input">
                            <option value="star">Звезда</option>
                            <option value="planet">Планета</option>
                            <option value="moon">Луна</option>
                            <option value="station">Станция</option>
                            <option value="ship">Корабль</option>
                        </select>
                    </label>
                    <label class="insp-f">ЦВЕТ
                        <input type="color" id="ins-color" class="insp-input insp-color">
                    </label>
                </div>

                <div class="insp-row">
                    <label class="insp-f insp-wide">РОДИТЕЛЬ
                        <select id="ins-parent" class="insp-input"></select>
                    </label>
                </div>

                <div class="insp-row">
                    <label class="insp-f">РАДИУС
                        <input type="number" id="ins-radius" class="insp-input" step="0.5">
                    </label>
                    <label class="insp-f">МАССА (mu)
                        <input type="number" id="ins-mu" class="insp-input" step="10">
                    </label>
                </div>

                <div class="insp-sep">ОРБИТА</div>

                <div class="insp-row">
                    <label class="insp-f">БОЛЬШАЯ ПОЛУОСЬ
                        <input type="number" id="ins-a" class="insp-input" step="1">
                    </label>
                    <label class="insp-f">ЭКСЦЕНТРИСИТЕТ
                        <input type="number" id="ins-e" class="insp-input" step="0.01">
                    </label>
                </div>

                <div class="insp-row">
                    <label class="insp-f">ПОВОРОТ ω°
                        <input type="number" id="ins-omega" class="insp-input" step="1">
                    </label>
                    <label class="insp-f">ПОЛОЖЕНИЕ ν°
                        <input type="number" id="ins-nu" class="insp-input" step="1">
                    </label>
                </div>

                <div class="insp-row">
                    <label class="insp-f insp-wide">НАПРАВЛЕНИЕ
                        <select id="ins-direction" class="insp-input">
                            <option value="1">ПРЯМОЕ (против ч.с.)</option>
                            <option value="-1">ОБРАТНОЕ (по ч.с.)</option>
                        </select>
                    </label>
                </div>

                <div id="ins-body-fields">
                    <label class="insp-f insp-wide">Описание для Noosphere
                        <textarea id="ins-description" class="insp-input" rows="2"></textarea>
                    </label>
                    <div class="insp-row">
                        <label class="insp-f insp-wide">СПРАЙТ-КЛАСС
                            <select id="ins-sprite" class="insp-input"></select>
                        </label>
                    </div>

                    <div class="insp-sep">ПОЯСА / КОЛЬЦА</div>
                    <div id="ins-belts-list"></div>
                    <button type="button" id="ins-belt-add" class="btn" style="width: 100%; margin-top: 4px; font-size: 10px; padding: 5px;">+ ДОБАВИТЬ ПОЯС</button>
                </div>

                <div id="ins-ship-fields" class="insp-hidden">
                    <div class="insp-sep">КОРАБЛЬ</div>
                    <div class="insp-row">
                        <label class="insp-f insp-wide">КЛАСС (СПРАЙТ)
                            <select id="ins-shipclass" class="insp-input"></select>
                        </label>
                    </div>
                    <div class="insp-row">
                        <label class="insp-f">РАДАР
                            <input type="number" id="ins-radar" class="insp-input" step="10">
                        </label>
                        <label class="insp-f">МАГНИТ.
                            <input type="number" id="ins-mag" class="insp-input" step="10">
                        </label>
                    </div>
                </div>

                <div class="insp-sep">ТЕЛЕМЕТРИЯ</div>
                <div class="insp-readout">
                    <div><span>ДИСТ. ДО РОДИТЕЛЯ</span><b id="ins-ro-dist">---</b></div>
                    <div><span>СКОРОСТЬ</span><b id="ins-ro-vel">---</b></div>
                    <div><span>ПЕРИОД</span><b id="ins-ro-period">---</b></div>
                    <div><span>ПЕРИЦЕНТР / АПОЦЕНТР</span><b id="ins-ro-apsis">---</b></div>
                    <div><span>СФЕРА ВЛИЯНИЯ</span><b id="ins-ro-soi">---</b></div>
                </div>
            </div>
        </div>`;
    }

    bind() {
        this.$('ins-toggle').addEventListener('click', () => {
            this.collapsed = !this.collapsed;
            this.$('ins-body').classList.toggle('insp-hidden', this.collapsed);
            this.$('ins-toggle').textContent = this.collapsed ? '[+]' : '[-]';
        });

        // Тип пересоздаёт объект — обрабатывается отдельно
        this.$('ins-type').addEventListener('change', () => this.applyType());

        this.$('ins-belt-add').addEventListener('click', () => this.addBelt());

        this.$('ins-description').addEventListener('input', (event) => {
            if (!this.entity || this.entity.type === 'ship') return;
            this.entity.description = event.target.value;
            this.deps.onChange();
        });

        const live = ['ins-name', 'ins-color', 'ins-parent', 'ins-radius', 'ins-mu',
                      'ins-a', 'ins-e', 'ins-omega', 'ins-nu', 'ins-direction',
                      'ins-sprite', 'ins-shipclass', 'ins-radar', 'ins-mag'];
        for (const id of live) {
            const node = this.$(id);
            if (!node) continue;
            node.addEventListener('change', () => this.apply());
        }
    }

    setEntity(entity) {
        this.entity = entity;
        if (!entity) return;
        this.rebuildOptions();
        this.fill(true);
    }

    rebuildOptions() {
        const entity = this.entity;

        // Список потенциальных родителей (без себя и без своего поддерева)
        const parentSel = this.$('ins-parent');
        parentSel.innerHTML = '<option value="-1">-- НЕТ (ЦЕНТР СИСТЕМЫ) --</option>';
        this.deps.getEntities().forEach((e, i) => {
            if (e === entity) return;
            if (e.type === 'ship') return;
            let node = e, cyclic = false;
            while (node) { if (node === entity) { cyclic = true; break; } node = node.parent; }
            if (cyclic) return;
            const opt = document.createElement('option');
            opt.value = String(i);
            opt.textContent = e.name;
            parentSel.appendChild(opt);
        });

        const fillSprite = (sel, lib, allowEmpty) => {
            sel.innerHTML = allowEmpty ? '<option value="">-- АВТО --</option>' : '';
            Object.keys(lib).forEach(key => {
                const opt = document.createElement('option');
                opt.value = key;
                opt.textContent = key;
                sel.appendChild(opt);
            });
        };
        fillSprite(this.$('ins-sprite'), this.deps.bodySprites, true);
        fillSprite(this.$('ins-shipclass'), this.deps.shipSprites, false);
    }

    /** full=true — перезаписать и поля ввода, иначе только показания. */
    fill(full) {
        const entity = this.entity;
        if (!entity) return;
        const time = this.deps.timeManager.time;
        const active = document.activeElement;
        const set = (id, value) => {
            const node = this.$(id);
            if (!node || node === active) return;   // не перебиваем то, что человек печатает
            node.value = value;
        };

        const isShip = entity.type === 'ship';
        this.$('ins-ship-fields').classList.toggle('insp-hidden', !isShip);
        this.$('ins-body-fields').classList.toggle('insp-hidden', isShip);

        if (full) {
            set('ins-name', entity.name);
            set('ins-description', entity.description || '');
            set('ins-type', entity.type);
            set('ins-color', entity.color || '#ffffff');
            const idx = this.deps.getEntities().indexOf(entity.parent);
            set('ins-parent', String(entity.parent ? idx : -1));
            set('ins-sprite', entity.spriteClass || '');
            set('ins-shipclass', entity.shipClass || 'DEFAULT');
            set('ins-radar', entity.radarRange ?? 150);
            set('ins-mag', entity.magRange ?? 50);
            if (!isShip) this.renderBeltsList();
        }

        set('ins-radius', round(entity.radius, 2));
        set('ins-mu', round(entity.mu, 2));
        set('ins-a', round(entity.a, 3));
        set('ins-e', round(entity.e, 4));
        set('ins-omega', round(normDeg(entity.omega * DEG), 2));
        set('ins-direction', String(entity.direction >= 0 ? 1 : -1));

        // Текущая истинная аномалия — живое значение
        if (entity.parent && entity.period) {
            const nu = calculateTrueAnomaly(time, entity.period, entity.e, entity.offset, entity.direction);
            set('ins-nu', round(normDeg(nu * DEG), 2));
        } else {
            set('ins-nu', 0);
        }

        // Блокируем орбитальные поля у корневого тела
        const orbital = ['ins-a', 'ins-e', 'ins-omega', 'ins-nu', 'ins-direction'];
        for (const id of orbital) this.$(id).disabled = !entity.parent;

        this.fillReadouts();
    }

    fillReadouts() {
        const entity = this.entity;
        const time = this.deps.timeManager.time;
        const km = this.deps.guToKm;
        const txt = (id, v) => { const n = this.$(id); if (n) n.textContent = v; };

        if (entity.parent) {
            const d = Math.hypot(entity.x - entity.parent.x, entity.y - entity.parent.y);
            txt('ins-ro-dist', `${fmt(d)} GU`);
        } else {
            txt('ins-ro-dist', '--- (ЦЕНТР)');
        }

        const v = entity.getAbsoluteVelocityAtTime(time);
        const vm = Math.hypot(v.vx, v.vy);
        txt('ins-ro-vel', isFinite(vm) ? `${(vm * km).toFixed(2)} км/с` : '---');

        if (entity.parent && entity.period && entity.e < 1) {
            txt('ins-ro-period', fmtTime(entity.period));
            const rp = entity.a * (1 - entity.e);
            const ra = entity.a * (1 + entity.e);
            txt('ins-ro-apsis', `${fmt(rp)} / ${fmt(ra)} GU`);
        } else if (entity.parent && entity.e >= 1) {
            txt('ins-ro-period', 'ГИПЕРБОЛА');
            txt('ins-ro-apsis', `${fmt(entity.a * (1 - entity.e))} GU / ∞`);
        } else {
            txt('ins-ro-period', '---');
            txt('ins-ro-apsis', '---');
        }

        txt('ins-ro-soi', isFinite(entity.soi) ? `${fmt(entity.soi)} GU` : 'БЕСКОНЕЧНА');
    }

    /** Периодическое обновление живых значений (не чаще 6 раз в секунду). */
    refresh() {
        if (!this.entity) return;
        const now = performance.now();
        if (now - this.lastRefresh < 160) return;
        this.lastRefresh = now;
        this.fill(false);
    }

    applyType() {
        if (!this.entity) return;
        const newType = this.$('ins-type').value;
        if (newType === this.entity.type) return;

        const next = convertEntityType(this.entity, newType,
                                       this.deps.getEntities(), this.deps.timeManager.time);
        this.deps.setSelected(next);
        this.entity = next;
        this.rebuildOptions();
        this.fill(true);
        this.deps.onChange();
    }

    apply() {
        const entity = this.entity;
        if (!entity) return;
        const time = this.deps.timeManager.time;
        const num = (id, fallback) => {
            const parsed = parseFloat(this.$(id).value);
            return isNaN(parsed) ? fallback : parsed;
        };

        entity.name = this.$('ins-name').value || entity.name;
        entity.color = this.$('ins-color').value;

        // Родитель — только через SystemOps, чтобы починились children
        const pIdx = parseInt(this.$('ins-parent').value, 10);
        const newParent = pIdx >= 0 ? this.deps.getEntities()[pIdx] : null;
        if (newParent !== entity.parent) attachToParent(entity, newParent);

        entity.radius = Math.max(0.1, num('ins-radius', entity.radius));
        entity.mu = Math.max(0.0001, num('ins-mu', entity.mu));

        if (entity.parent) {
            entity.a = num('ins-a', entity.a);
            let e = num('ins-e', entity.e);
            if (e < 0) e = 0;
            if (Math.abs(e - 1) < 0.001) e = e >= 1 ? 1.001 : 0.999; // обходим параболу
            entity.e = e;
            entity.omega = num('ins-omega', entity.omega * DEG) * RAD;
            entity.direction = parseInt(this.$('ins-direction').value, 10) >= 0 ? 1 : -1;
        }

        if (entity.type === 'ship') {
            entity.shipClass = this.$('ins-shipclass').value || 'DEFAULT';
            entity.radarRange = num('ins-radar', entity.radarRange ?? 150);
            entity.magRange = num('ins-mag', entity.magRange ?? 50);
        } else {
            const sprite = this.$('ins-sprite').value;
            entity.spriteClass = sprite || null;
        }

        // Период и SoI считаем ДО установки положения: offset зависит от периода
        refreshOrbitalDerived(entity);
        if (entity.parent) setTrueAnomaly(entity, num('ins-nu', 0) * RAD, time);

        if (typeof entity.commitStateToHistory === 'function') entity.commitStateToHistory(time);

        this.fill(false);
        this.deps.onChange();
    }

    // --- ПОЯСА / КОЛЬЦА ---

    renderBeltsList() {
        const entity = this.entity;
        const list = this.$('ins-belts-list');
        if (!list || !entity || entity.type === 'ship') return;

        if (!Array.isArray(entity.belts)) entity.belts = [];

        if (entity.belts.length === 0) {
            list.innerHTML = '<p style="font-size: 10px; opacity: 0.4;">НЕТ ПОЯСОВ</p>';
            return;
        }

        list.innerHTML = entity.belts.map((belt, i) => `
            <div class="insp-belt-row" data-idx="${i}">
                <label class="insp-f">ОТДАЛЕНИЕ
                    <input type="number" class="insp-input ins-belt-dist" step="1" min="0" value="${round(belt.distance, 2)}">
                </label>
                <label class="insp-f">ШИРИНА
                    <input type="number" class="insp-input ins-belt-width" step="1" min="0.1" value="${round(belt.width, 2)}">
                </label>
                <button type="button" class="insp-belt-del" title="Удалить пояс">×</button>
            </div>
        `).join('');

        list.querySelectorAll('.insp-belt-row').forEach(row => {
            const idx = parseInt(row.dataset.idx, 10);
            const desc = document.createElement('input');
            desc.type = 'text';
            desc.className = 'insp-input';
            desc.placeholder = 'Описание пояса для Noosphere';
            desc.setAttribute('aria-label', desc.placeholder);
            desc.value = entity.belts[idx].description || '';
            desc.addEventListener('input', () => {
                entity.belts[idx].description = desc.value;
                this.deps.onChange();
            });
            row.after(desc);
            row.querySelector('.ins-belt-dist').addEventListener('change', (e) => this.applyBelt(idx, 'distance', e.target.value));
            row.querySelector('.ins-belt-width').addEventListener('change', (e) => this.applyBelt(idx, 'width', e.target.value));
            row.querySelector('.insp-belt-del').addEventListener('click', () => this.removeBelt(idx));
        });
    }

    applyBelt(index, field, rawValue) {
        const entity = this.entity;
        if (!entity || !entity.belts || !entity.belts[index]) return;
        let v = parseFloat(rawValue);
        if (isNaN(v) || v < 0) v = 0;
        // Ширина не может быть нулевой — иначе кольцо вырождается в линию
        if (field === 'width' && v <= 0) v = 0.1;
        entity.belts[index][field] = v;
        this.deps.onChange();
    }

    addBelt() {
        const entity = this.entity;
        if (!entity || entity.type === 'ship') return;
        if (!Array.isArray(entity.belts)) entity.belts = [];
        // Разумные значения по умолчанию: сразу за телом, чтобы было видно
        const dist = Math.max(entity.radius * 3, 10);
        entity.belts.push({ distance: dist, width: Math.max(entity.radius * 0.5, 2) });
        this.renderBeltsList();
        this.deps.onChange();
    }

    removeBelt(index) {
        const entity = this.entity;
        if (!entity || !entity.belts) return;
        entity.belts.splice(index, 1);
        this.renderBeltsList();
        this.deps.onChange();
    }
}

function round(v, digits) {
    if (!isFinite(v)) return 0;
    const k = Math.pow(10, digits);
    return Math.round(v * k) / k;
}

function normDeg(d) {
    let x = d % 360;
    if (x < 0) x += 360;
    return x;
}

function fmt(v) {
    if (!isFinite(v)) return '∞';
    return Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('ru-RU') : v.toFixed(1);
}

function fmtTime(totalSeconds) {
    if (!isFinite(totalSeconds) || totalSeconds <= 0) return '---';
    const d = Math.floor(totalSeconds / 86400);
    const h = Math.floor((totalSeconds % 86400) / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    const s = Math.floor(totalSeconds % 60);
    return (d > 0 ? `${d}d ` : '') +
           `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}