// js/ui/Editor.js
import { CelestialBody } from '../entities/CelestialBody.js';
import { Ship } from '../entities/Ship.js';
import { attachToParent, detachFromParent, refreshOrbitalDerived, convertEntityType } from '../engine/SystemOps.js';

export class Editor {
    constructor(entitiesArray, timeManager, onUpdateCallback) {
        this.entities = entitiesArray;
        this.timeManager = timeManager;
        this.onUpdate = onUpdateCallback;
        this.selectedEntityIndex = null;

        this.modal = document.getElementById('editor-modal');
        this.listContainer = document.getElementById('editor-entity-list');
        this.formContainer = document.getElementById('editor-entity-form');

        this.setupEventListeners();
    }

    setupEventListeners() {
        document.getElementById('btn-editor').addEventListener('click', () => this.open());
        document.getElementById('btn-close-editor').addEventListener('click', () => this.close());
        document.getElementById('btn-generate-system').addEventListener('click', () => this.generateRandomSystem());
        
        document.getElementById('btn-export-system').addEventListener('click', () => this.exportJSON());
        document.getElementById('btn-import-system').addEventListener('click', () => document.getElementById('import-file').click());
        document.getElementById('import-file').addEventListener('change', (e) => this.importJSON(e));
    }

    open() {
        this.modal.classList.remove('hidden');
        this.renderList();
    }

    close() {
        this.modal.classList.add('hidden');
    }

    renderList() {
        this.listContainer.innerHTML = '';
        
        const btnAdd = document.createElement('button');
        btnAdd.textContent = '+ ДОБАВИТЬ ОБЪЕКТ';
        btnAdd.style.width = '100%'; btnAdd.style.marginBottom = '15px';
        btnAdd.onclick = () => this.createNewEntity();
        this.listContainer.appendChild(btnAdd);

        this.entities.forEach((entity, index) => {
            const div = document.createElement('div');
            div.className = 'editor-list-item';
            div.textContent = `[${entity.type.toUpperCase()}] ${entity.name}`;
            div.onclick = () => this.renderForm(index);
            this.listContainer.appendChild(div);
        });
    }

    createNewEntity() {
        const parent = this.entities.find(e => e.type === 'star') || null;
        const newBody = new CelestialBody("New Planet", "planet", 10, parent, 100, 0, 0, 0, 100);
        this.entities.push(newBody);
        this.renderList();
        this.renderForm(this.entities.length - 1);
        this.onUpdate();
    }

    renderForm(index) {
        this.selectedEntityIndex = index;
        const entity = this.entities[index];
        
        // Создаем выпадающий список потенциальных родителей
        const parentOptions = this.entities
            .map((e, i) => i !== index ? `<option value="${i}" ${entity.parent === e ? 'selected' : ''}>${e.name}</option>` : '')
            .join('');

        let html = `
            <div class="form-group"><label>ИМЯ ОБЪЕКТА</label><input type="text" id="ed-name" value="${entity.name}"></div>
            <div class="form-group"><label>ТИП</label>
                <select id="ed-type">
                    <option value="star" ${entity.type==='star'?'selected':''}>Звезда</option>
                    <option value="planet" ${entity.type==='planet'?'selected':''}>Планета</option>
                    <option value="moon" ${entity.type==='moon'?'selected':''}>Луна</option>
                    <option value="station" ${entity.type==='station'?'selected':''}>Станция</option>
                    <option value="ship" ${entity.type==='ship'?'selected':''}>Корабль</option>
                </select>
            </div>
            <div class="form-group"><label>ЦВЕТ (HEX)</label><input type="color" id="ed-color" value="${entity.color || '#ffffff'}"></div>
            <div class="form-group"><label>РОДИТЕЛЬСКОЕ ТЕЛО</label>
                <select id="ed-parent">
                    <option value="null">-- НЕТ (ЦЕНТР) --</option>
                    ${parentOptions}
                </select>
            </div>
            <div style="display:flex; gap:10px;">
                <div class="form-group" style="flex:1;"><label>РАДИУС / РАЗМЕР</label><input type="number" id="ed-radius" value="${entity.radius ?? 0}"></div>
                <div class="form-group" style="flex:1;"><label>МАССА</label><input type="number" id="ed-mass" value="${entity.mu ?? entity.mass ?? 0}"></div>
            </div>
            <div style="display:flex; gap:10px;">
                <div class="form-group" style="flex:1;"><label>ОРБИТА (A)</label><input type="number" id="ed-a" value="${entity.a ?? 0}"></div>
                <div class="form-group" style="flex:1;"><label>ЭКСЦЕНТРИСИТЕТ (E)</label><input type="number" step="0.01" id="ed-e" value="${entity.e ?? 0}"></div>
                <div class="form-group" style="flex:1;"><label>ОМЕГА (OMEGA)</label><input type="number" step="0.1" id="ed-omega" value="${entity.omega ?? 0}"></div>
            </div>
        `;

        html += `<div id="ed-type-specific">${this.renderTypeSpecificFields(entity.type, entity)}</div>`;

        html += `
            <button class="btn-save" id="ed-save">СОХРАНИТЬ ИЗМЕНЕНИЯ</button>
            <button class="btn-delete" id="ed-delete">УДАЛИТЬ ОБЪЕКТ</button>
        `;

        this.formContainer.innerHTML = html;

        // При смене типа в селекте сразу перерисовываем специфичные поля
        // (ship vs. остальные), чтобы saveForm() потом не пытался прочитать
        // несуществующие в DOM инпуты и не падал с TypeError.
        document.getElementById('ed-type').onchange = (e) => {
            document.getElementById('ed-type-specific').innerHTML =
                this.renderTypeSpecificFields(e.target.value, entity);
        };

        document.getElementById('ed-save').onclick = () => this.saveForm();
        document.getElementById('ed-delete').onclick = () => {
            const victim = this.entities[this.selectedEntityIndex];
            // Детей удаляемого тела поднимаем к его родителю, чтобы не оставить
            // в дереве висящие ссылки на несуществующий объект.
            if (victim) {
                for (const child of victim.children.slice()) {
                    attachToParent(child, victim.parent);
                    refreshOrbitalDerived(child);
                }
                detachFromParent(victim);
            }
            this.entities.splice(this.selectedEntityIndex, 1);
            this.renderList();
            this.formContainer.innerHTML = '';
            this.onUpdate();
        };
    }

    // Рендерит блок полей, специфичных для типа (Корабль vs. остальные).
    // Вынесено отдельно, чтобы можно было перерисовать этот блок при смене
    // значения в селекте "ТИП" без полной пересборки формы.
    renderTypeSpecificFields(type, entity) {
        if (type === 'ship') {
            return `
                <hr style="border: 1px solid #333; margin: 15px 0;">
                <div class="form-group"><label>КЛАСС КОРАБЛЯ (Спрайт)</label><input type="text" id="ed-shipClass" value="${entity.shipClass || 'DEFAULT'}"></div>
                <div style="display:flex; gap:10px;">
                    <div class="form-group" style="flex:1;"><label>РАДАР (Дал.)</label><input type="number" id="ed-radar" value="${entity.radarRange ?? 150}"></div>
                    <div class="form-group" style="flex:1;"><label>ЛАДАР (Дал.)</label><input type="number" id="ed-ladar" value="${entity.ladarRange ?? 0}"></div>
                    <div class="form-group" style="flex:1;"><label>МАГ (Дал.)</label><input type="number" id="ed-mag" value="${entity.magRange ?? 50}"></div>
                </div>
            `;
        }
        return `<div class="form-group"><label>СПРАЙТ КЛАСС (Опционально)</label><input type="text" id="ed-spriteClass" value="${entity.spriteClass || ''}"></div>`;
    }

    saveForm() {
        let entity = this.entities[this.selectedEntityIndex];
        
        entity.name = document.getElementById('ed-name').value;
        const newType = document.getElementById('ed-type').value;
        entity.color = document.getElementById('ed-color').value;

        // Числовые поля: если ввод пустой/некорректный (NaN), не затираем
        // существующее значение мусором — оставляем как было.
        const readNumber = (id, fallback) => {
            const parsed = parseFloat(document.getElementById(id).value);
            return isNaN(parsed) ? fallback : parsed;
        };

        entity.radius = readNumber('ed-radius', entity.radius);
        entity.mu = readNumber('ed-mass', entity.mu);
        entity.a = readNumber('ed-a', entity.a);
        entity.e = readNumber('ed-e', entity.e);
        entity.omega = readNumber('ed-omega', entity.omega);
        
        // ИСПРАВЛЕНО: раньше здесь просто писалось entity.parent = ...,
        // из-за чего массивы children у обоих родителей оставались неверными
        // и рекурсивный updatePosition() переставал доходить до объекта.
        const parentIdx = document.getElementById('ed-parent').value;
        attachToParent(entity, parentIdx !== 'null' ? this.entities[parentIdx] : null);

        // ИСПРАВЛЕНО: смена типа корабль <-> не корабль пересоздаёт объект
        // нужным классом, иначе бывшая планета остаётся без maneuverNodes
        // и без обработки переходов между сферами влияния.
        if (newType !== entity.type) {
            entity = convertEntityType(entity, newType, this.entities, this.timeManager ? this.timeManager.time : 0);
        }

        // ИСПРАВЛЕНО: период и SoI пересчитываются после правки a / массы,
        // иначе орбита рисуется новая, а движение идёт по старому периоду.
        refreshOrbitalDerived(entity);

        if (newType === 'ship') {
            // Поля ship-специфичны и гарантированно есть в DOM, так как блок
            // #ed-type-specific перерисовывается при каждой смене типа (см. renderForm).
            entity.shipClass = document.getElementById('ed-shipClass')?.value || entity.shipClass || 'DEFAULT';
            entity.radarRange = readNumber('ed-radar', entity.radarRange ?? 150);
            entity.ladarRange = readNumber('ed-ladar', entity.ladarRange ?? 0);
            entity.magRange = readNumber('ed-mag', entity.magRange ?? 50);
        } else {
            entity.spriteClass = document.getElementById('ed-spriteClass')?.value || null;
            entity.calculateSoI(); // Пересчитываем Сферу Влияния при изменении массы/орбиты
        }

        this.renderList();
        this.onUpdate();
    }

    // --- ГЕНЕРАТОР ---
    generateRandomSystem() {
        this.entities.length = 0; // Очищаем массив

        const sun = new CelestialBody("Star-Prime", "star", 20, null, 0, 0, 0, 0, 10000);
        sun.color = "#ffffff";
        this.entities.push(sun);

        const numPlanets = 3 + Math.floor(Math.random() * 4);
        let currentA = 100;
        
        for (let i = 0; i < numPlanets; i++) {
            currentA += 50 + Math.random() * 200; // Дистанция орбиты
            const radius = 4 + Math.random() * 15;
            const mass = radius * 50; 
            
            const planet = new CelestialBody(`Planet-${i+1}`, "planet", radius, sun, currentA, Math.random() * 0.15, 0, Math.random() * Math.PI * 2, mass);
            planet.color = `hsl(${Math.random() * 360}, 60%, 50%)`;
            
            // 20% шанс на газовый гигант
            if (radius > 12 && Math.random() > 0.8) planet.spriteClass = 'GASGIANT';
            
            this.entities.push(planet);

            // Генерация лун
            const numMoons = Math.floor(Math.random() * 3);
            for (let j = 0; j < numMoons; j++) {
                const moonA = radius * 2 + 10 + Math.random() * 30;
                const moon = new CelestialBody(`${planet.name}-${j+1}`, "moon", 2 + Math.random() * 3, planet, moonA, Math.random() * 0.05, 0, Math.random() * Math.PI * 2, mass / 50);
                moon.color = '#aaaaaa';
                this.entities.push(moon);
            }
        }

        // Добавим один корабль игрока по умолчанию
        const ship = new Ship("UNS-Random", "CORVETTE", this.entities[1], 30, 0, 0);
        this.entities.push(ship);

        this.renderList();
        this.formContainer.innerHTML = '';
        this.onUpdate(); // Сигнал в main.js перепривязать камеру
    }

    // --- ЭКСПОРТ / ИМПОРТ ---
    // Формат файла v2: { version: 2, simTime: <время симуляции>, entities: [...] }
    // Это позволяет при загрузке восстановить не только орбитальные параметры,
    // но и точное положение тел на орбитах в момент сохранения.
    // Собирает объект сохранения (формат v2). Используется и экспортом в файл,
    // и меню систем (js/ui/SystemsMenu.js) для сохранения в папку systems.
    serialize() {
        const entities = this.entities.map(e => ({
            name: e.name, type: e.type, radius: e.radius,
            parent: e.parent ? e.parent.name : null, 
            // ИСПРАВЛЕНИЕ 1: Строго экспортируем нужные физические свойства
            a: e.a, e: e.e, offset: e.offset, omega: e.omega, mu: e.mu,
            direction: e.direction,
            color: e.color, spriteClass: e.spriteClass, shipClass: e.shipClass,
            description: typeof e.description === 'string' && e.description.trim() ? e.description : undefined,
            radarRange: e.radarRange, ladarRange: e.ladarRange, magRange: e.magRange,
            // Пояса/кольца — плоский массив {distance, width}, привязки к орбите нет
            belts: (e.belts && e.belts.length) ? e.belts.map(b => ({ distance: b.distance, width: b.width,
                description: typeof b.description === 'string' && b.description.trim() ? b.description : undefined })) : undefined
        }));

        return {
            version: 2,
            simTime: this.timeManager ? this.timeManager.time : 0,
            entities
        };
    }

    exportJSON() {
        const data = this.serialize();

        const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = 'system_export.json';
        a.click();
        URL.revokeObjectURL(url);
    }

    // Загружает систему из уже разобранного JSON (формат v2 или старый массив).
    // Бросает исключение при неверной структуре — вызывающий показывает ошибку.
    // Текущая система стирается только ПОСЛЕ проверки, что в файле есть что загружать.
    loadFromData(parsed) {
        // Поддержка двух форматов:
        // - Новый (v2): { version: 2, simTime: N, entities: [...] }
        // - Старый: просто массив сущностей, без данных о времени.
        //   В этом случае время симуляции не трогаем — грузится "по старинке".
        const isNewFormat = !Array.isArray(parsed) && parsed && Array.isArray(parsed.entities);
        const data = isNewFormat ? parsed.entities : parsed;

        if (!Array.isArray(data) || data.length === 0) {
            throw new Error('в файле нет ни одного объекта системы');
        }
        if (!data.some(d => d && !d.parent)) {
            throw new Error('в файле нет корневого объекта (звезды без parent)');
        }

        this.entities.length = 0;

        const dataByName = new Map(data.map(d => [d.name, d]));
        const created = new Map();

        // Создаём объекты сверху вниз: сначала родитель, потом дети.
        // Это гарантирует что конструктор получит правильный parent.mu
        // и корректно посчитает period, soi и orbitalHistory[0].period
        const build = (name, parentObj) => {
            if (created.has(name)) return;
            const d = dataByName.get(name);
            if (!d) return;

            const mu     = d.mu     !== undefined ? d.mu     : (d.mass !== undefined ? d.mass : 3947.84);
            const offset = d.offset !== undefined ? d.offset : 0;
            const omega  = d.omega  !== undefined ? d.omega  : 0;

            let obj;
            if (d.type === 'ship') {
                obj = new Ship(d.name, d.shipClass || "DEFAULT", parentObj, d.a, d.e, offset, omega);
                if (d.radarRange !== undefined) obj.radarRange = d.radarRange;
                if (d.ladarRange !== undefined) obj.ladarRange = d.ladarRange;
                if (d.magRange   !== undefined) obj.magRange   = d.magRange;
            } else {
                obj = new CelestialBody(d.name, d.type, d.radius, parentObj, d.a, d.e, offset, omega, mu);
                if (d.spriteClass) obj.spriteClass = d.spriteClass;
            }
            if (d.color) obj.color = d.color;
            if (typeof d.description === 'string') obj.description = d.description;

            // Восстанавливаем пояса/кольца (плоский массив {distance, width})
            if (Array.isArray(d.belts)) {
                obj.belts = d.belts
                    .map(b => ({ distance: Number(b.distance) || 0, width: Number(b.width) || 0,
                        description: typeof b.description === 'string' ? b.description : undefined }))
                    .filter(b => b.width > 0);
            }

            // Восстанавливаем направление обращения (важно для точного положения на орбите)
            if (d.direction !== undefined) {
                obj.direction = d.direction;
                obj.orbitalHistory[0].direction = d.direction;
            }

            created.set(name, obj);
            this.entities.push(obj);

            // Рекурсивно создаём детей этого объекта
            for (const childD of data) {
                if (childD.parent === name) {
                    build(childD.name, obj);
                }
            }
        };

        // Стартуем с корневых объектов (без родителя)
        for (const d of data) {
            if (!d.parent) build(d.name, null);
        }

        // Восстанавливаем время симуляции (только для нового формата),
        // чтобы небесные тела оказались ровно там же, где были при сохранении.
        if (isNewFormat && this.timeManager && typeof parsed.simTime === 'number') {
            this.timeManager.time = parsed.simTime;
        }

        this.renderList();
        this.formContainer.innerHTML = '';
        this.onUpdate();
    }

    importJSON(event) {
        const file = event.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                this.loadFromData(JSON.parse(e.target.result));
            } catch (err) {
                alert("Ошибка чтения файла: " + err.message);
            }
            event.target.value = ''; // чтобы тот же файл можно было выбрать повторно
        };
        reader.readAsText(file);
    }
}
