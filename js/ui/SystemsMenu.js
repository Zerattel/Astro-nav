// js/ui/SystemsMenu.js
// Меню сохранённых систем: список файлов из папки systems/, открытие по клику,
// сохранение изменений обратно в тот же файл и "Сохранить как…" под новым именем.
// Логика работы с диском — в js/engine/SystemStore.js.

import { toSafeFileName } from '../engine/SystemStore.js';
import { bakeNoosphereSystem, downloadNoosphereSystem } from '../engine/NoosphereExport.js';

export class SystemsMenu {
    /**
     * deps: {
     *   store,               // SystemStore
     *   serialize(): object, // текущая система -> объект сохранения (Editor.serialize)
     *   load(data): void,    // объект сохранения -> загрузить в симуляцию (Editor.loadFromData)
     * }
     */
    constructor(container, deps) {
        this.el = container;
        this.store = deps.store;
        this.serialize = deps.serialize;
        this.load = deps.load;

        this.listing = { mode: 'none', files: [] };
        this.current = null;     // { file } — система, открытая из списка / сохранённая
        this.snapshot = null;    // ключ состояния на момент последней загрузки/сохранения
        this.busy = false;
        this.msgTimer = null;

        this.el.innerHTML = `
            <div class="sys-menu">
                <div id="sys-status" class="sys-status"></div>
                <div id="sys-list" class="sys-list"></div>
                <div id="sys-current" class="sys-current"></div>
                <div class="sys-actions">
                    <button type="button" id="sys-save" class="btn">СОХРАНИТЬ</button>
                    <button type="button" id="sys-saveas" class="btn">КАК…</button>
                    <button type="button" id="sys-refresh" class="btn" title="Обновить список">⟳</button>
                </div>
                <button type="button" id="sys-export-noosphere" class="btn sys-folder" style="margin-bottom: 5px;">Экспорт для Noosphere</button>
                <button type="button" id="sys-folder" class="btn sys-folder"></button>
                <div id="sys-msg" class="sys-msg"></div>
            </div>`;
        this.$ = (id) => this.el.querySelector('#' + id);

        this.$('sys-save').addEventListener('click', () => this.save());
        this.$('sys-saveas').addEventListener('click', () => this.saveAs());
        this.$('sys-refresh').addEventListener('click', () => this.refresh());
        this.$('sys-export-noosphere').addEventListener('click', () => this.exportNoosphere());
        this.$('sys-folder').addEventListener('click', () => this.connectFolder());

        // Ctrl+S — сохранить открытую систему (если ни одна не открыта, оставляем браузеру)
        window.addEventListener('keydown', (e) => {
            if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS' && this.current) {
                e.preventDefault();
                this.save();
            }
        });

        // Индикатор "есть несохранённые изменения" — обновляем раз в секунду
        setInterval(() => this.renderCurrent(), 1000);

        this.init();
    }

    async init() {
        await this.store.init();
        await this.refresh();
    }

    // --- Состояние ---

    stateKey() {
        // Время симуляции в ключ не входит: сам ход времени — не "изменение системы"
        return JSON.stringify(this.serialize().entities);
    }

    isDirty() {
        return !!this.current && this.snapshot !== null && this.stateKey() !== this.snapshot;
    }

    markClean() {
        this.snapshot = this.stateKey();
    }

    // --- Отрисовка ---

    async refresh() {
        try {
            this.listing = await this.store.list();
        } catch (err) {
            this.listing = { mode: 'none', files: [] };
            this.message(`Не удалось прочитать список: ${err.message}`, true);
        }
        this.renderStatus();
        this.renderList();
        this.renderCurrent();
    }

    renderStatus() {
        const s = this.store;
        let text;
        let folderLabel = null;

        if (s.writable) {
            text = `ПАПКА: ${s.folderName} · запись разрешена`;
            folderLabel = '[ СМЕНИТЬ ПАПКУ ]';
        } else if (s.dir && s.permission === 'prompt') {
            text = `ПАПКА «${s.folderName}» запомнена, нужно подтвердить доступ`;
            folderLabel = `[ РАЗРЕШИТЬ ДОСТУП К «${s.folderName}» ]`;
        } else if (s.canPickFolder) {
            text = 'ПАПКА НЕ ПОДКЛЮЧЕНА · список из манифеста, «сохранить» скачивает файл';
            folderLabel = '[ ПОДКЛЮЧИТЬ ПАПКУ systems ]';
        } else {
            text = 'БРАУЗЕР БЕЗ ДОСТУПА К ПАПКАМ · только чтение, «сохранить» скачивает файл';
        }

        this.$('sys-status').textContent = text;
        const btn = this.$('sys-folder');
        btn.style.display = folderLabel ? '' : 'none';
        if (folderLabel) btn.textContent = folderLabel;
    }

    renderList() {
        const list = this.$('sys-list');
        list.innerHTML = '';

        if (this.listing.files.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'sys-empty';
            empty.textContent = this.listing.mode === 'none'
                ? 'СПИСОК НЕДОСТУПЕН — подключи папку systems'
                : 'В ПАПКЕ НЕТ СИСТЕМ (*.json)';
            list.appendChild(empty);
            return;
        }

        for (const file of this.listing.files) {
            const item = document.createElement('button');
            item.type = 'button';
            item.className = 'sys-item' + (this.current && this.current.file === file ? ' active' : '');
            item.textContent = file.replace(/\.json$/i, '');
            item.title = file;
            item.addEventListener('click', () => this.open(file));
            list.appendChild(item);
        }
    }

    renderCurrent() {
        const node = this.$('sys-current');
        if (!this.current) {
            node.textContent = 'ОТКРЫТА: — (рабочая система не из файла)';
            node.classList.remove('dirty');
            return;
        }
        const dirty = this.isDirty();
        node.textContent = `ОТКРЫТА: ${this.current.file}${dirty ? '  ● ИЗМЕНЕНО' : ''}`;
        node.classList.toggle('dirty', dirty);
    }

    message(text, isError = false) {
        const node = this.$('sys-msg');
        node.textContent = text;
        node.classList.toggle('error', isError);
        clearTimeout(this.msgTimer);
        this.msgTimer = setTimeout(() => { node.textContent = ''; }, 6000);
    }

    // --- Действия ---

    exportNoosphere() {
        if (this.busy) return;
        try {
            const data = bakeNoosphereSystem(this.serialize());
            const name = this.current?.file.replace(/\.json$/i, '');
            const file = downloadNoosphereSystem(data, name);
            this.message(`Скачан ${file}. Помести его в каталог карт Noosphere.`);
        } catch (err) {
            this.message(`Не удалось экспортировать карту: ${err.message}`, true);
        }
    }

    async connectFolder() {
        try {
            await this.store.connect();
            await this.refresh();
            this.message(`Папка подключена: ${this.store.folderName}`);
        } catch (err) {
            if (err && err.name === 'AbortError') return; // закрыл диалог выбора
            this.message(`Не удалось подключить папку: ${err.message}`, true);
        }
    }

    async open(file) {
        if (this.busy) return;
        if (this.isDirty() &&
            !confirm(`В «${this.current.file}» есть несохранённые изменения.\nОткрыть «${file}» без сохранения?`)) {
            return;
        }

        this.busy = true;
        try {
            const data = await this.store.read(file);
            this.load(data);                 // бросает исключение при неверном файле — тогда ничего не меняется
            this.current = { file };
            this.markClean();
            this.renderList();
            this.renderCurrent();
            this.message(`Загружено: ${file}`);
        } catch (err) {
            this.message(`Ошибка загрузки ${file}: ${err.message}`, true);
        } finally {
            this.busy = false;
        }
    }

    async save() {
        if (!this.current) return this.saveAs();
        await this.writeAs(this.current.file);
    }

    async saveAs() {
        const suggested = this.current ? this.current.file : 'new-system.json';
        const raw = prompt('Имя файла системы:', suggested);
        if (raw === null) return;

        const file = toSafeFileName(raw);
        if (!file) {
            this.message('Недопустимое имя файла', true);
            return;
        }
        const exists = this.listing.files.some(f => f.toLowerCase() === file.toLowerCase());
        const isCurrent = this.current && this.current.file.toLowerCase() === file.toLowerCase();
        if (exists && !isCurrent && !confirm(`Файл «${file}» уже есть. Перезаписать?`)) return;

        await this.writeAs(file);
    }

    async writeAs(file) {
        if (this.busy) return;
        this.busy = true;
        try {
            const where = await this.store.write(file, this.serialize());
            this.current = { file };
            this.markClean();
            await this.refresh();
            const t = new Date().toLocaleTimeString('ru-RU');
            this.message(where === 'folder'
                ? `Сохранено: ${file} (${t})`
                : `Скачан ${file} — положи его в папку systems/ (папка не подключена)`);
        } catch (err) {
            this.message(`Ошибка сохранения: ${err.message}`, true);
        } finally {
            this.busy = false;
        }
    }
}
