// js/engine/SystemStore.js
// Хранилище сохранённых систем (папка systems/).
//
// Страница отдаётся статическим сервером (Live Server), поэтому напрямую писать
// файлы на диск она не может. Есть два режима:
//
//  1. ПАПКА (Chrome / Edge / Opera): один раз выбираешь папку systems через
//     системный диалог — дальше менюшка видит все *.json в ней и сохраняет
//     изменения прямо в файлы. Доступ запоминается между запусками
//     (браузер может лишь попросить подтвердить его одним кликом).
//  2. МАНИФЕСТ (любой браузер / хостинг): список берётся из systems/index.json,
//     системы читаются обычным fetch. Писать на диск нельзя — "сохранить"
//     скачивает файл, который надо положить в systems/ вручную.

const DB_NAME = 'astro-nav';
const DB_STORE = 'handles';
const DB_KEY = 'systems-dir';

const MANIFEST_URL = 'systems/index.json';
const SYSTEMS_DIR_URL = 'systems/';
const MANIFEST_FILE = 'index.json'; // служебный файл, системой не является

// --- Мини-обёртка над IndexedDB для хранения дескриптора папки ---

function openDb() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function idbGet(key) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
        const req = db.transaction(DB_STORE, 'readonly').objectStore(DB_STORE).get(key);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function idbSet(key, value) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

/** Приводит введённое имя к безопасному имени файла вида "name.json". */
export function toSafeFileName(raw) {
    let name = String(raw || '').trim().replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_');
    name = name.replace(/^\.+/, '');              // без скрытых/служебных имён
    if (!name) return null;
    if (!/\.json$/i.test(name)) name += '.json';
    if (name.toLowerCase() === MANIFEST_FILE) return null;
    return name;
}

export class SystemStore {
    constructor() {
        this.dir = null;               // FileSystemDirectoryHandle, если выбран
        this.permission = 'none';      // 'none' | 'prompt' | 'granted' | 'denied'
        this.canPickFolder = typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
    }

    get folderName() { return this.dir ? this.dir.name : null; }
    get writable() { return !!this.dir && this.permission === 'granted'; }

    /** Восстанавливает ранее выбранную папку (без диалогов). */
    async init() {
        if (!this.canPickFolder) return;
        try {
            const handle = await idbGet(DB_KEY);
            if (handle) {
                this.dir = handle;
                await this.refreshPermission();
            }
        } catch (err) {
            console.warn('[SystemStore] не удалось восстановить папку:', err);
        }
    }

    async refreshPermission() {
        if (!this.dir) { this.permission = 'none'; return this.permission; }
        try {
            this.permission = await this.dir.queryPermission({ mode: 'readwrite' });
        } catch {
            this.permission = 'denied';
        }
        return this.permission;
    }

    /**
     * Подключает папку. Вызывать ТОЛЬКО из обработчика клика (нужен жест пользователя):
     * если папка уже запомнена — просит разрешение, иначе открывает диалог выбора.
     */
    async connect() {
        if (!this.canPickFolder) throw new Error('Браузер не поддерживает доступ к папкам (нужен Chrome / Edge)');

        if (this.dir && this.permission !== 'granted') {
            const res = await this.dir.requestPermission({ mode: 'readwrite' });
            this.permission = res;
            if (res === 'granted') return;
            // разрешение не дали — предлагаем выбрать папку заново
        }
        this.dir = await window.showDirectoryPicker({ id: 'astro-nav-systems', mode: 'readwrite' });
        this.permission = 'granted';
        try { await idbSet(DB_KEY, this.dir); } catch (err) {
            console.warn('[SystemStore] не удалось запомнить папку:', err);
        }
    }

    /** Список систем: { mode: 'folder' | 'manifest' | 'none', files: [имена] }. */
    async list() {
        if (this.writable) {
            const files = [];
            for await (const [name, handle] of this.dir.entries()) {
                if (handle.kind === 'file' && /\.json$/i.test(name) && name.toLowerCase() !== MANIFEST_FILE) {
                    files.push(name);
                }
            }
            files.sort((a, b) => a.localeCompare(b, 'ru'));
            return { mode: 'folder', files };
        }

        try {
            const res = await fetch(MANIFEST_URL, { cache: 'no-store' });
            if (res.ok) {
                const manifest = await res.json();
                const raw = Array.isArray(manifest) ? manifest : manifest.systems;
                const files = (Array.isArray(raw) ? raw : [])
                    .map(f => String(f))
                    .filter(f => /\.json$/i.test(f) && f.toLowerCase() !== MANIFEST_FILE);
                return { mode: 'manifest', files };
            }
        } catch (err) {
            console.warn('[SystemStore] манифест недоступен:', err);
        }
        return { mode: 'none', files: [] };
    }

    /** Читает и разбирает JSON системы. */
    async read(file) {
        if (this.writable) {
            const handle = await this.dir.getFileHandle(file);
            return JSON.parse(await (await handle.getFile()).text());
        }
        const res = await fetch(SYSTEMS_DIR_URL + encodeURIComponent(file), { cache: 'no-store' });
        if (!res.ok) throw new Error(`не удалось загрузить ${file} (HTTP ${res.status})`);
        return JSON.parse(await res.text());
    }

    /**
     * Сохраняет систему. Возвращает 'folder', если файл записан в папку,
     * или 'download', если пришлось скачать (папка не подключена).
     */
    async write(file, data) {
        const text = JSON.stringify(data, null, 2);

        if (this.writable) {
            const handle = await this.dir.getFileHandle(file, { create: true });
            const stream = await handle.createWritable();
            try {
                await stream.write(text);
            } finally {
                await stream.close();
            }
            return 'folder';
        }

        const blob = new Blob([text], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = file;
        a.click();
        URL.revokeObjectURL(url);
        return 'download';
    }
}
