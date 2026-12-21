// Public wiki projection only. Astro-nav saves still use their original format.
const ENTITY_TYPES = new Set(['star', 'planet', 'moon', 'station']);
const NUMBER_FIELDS = ['radius', 'a', 'e', 'omega', 'mu'];
const text = value => typeof value === 'string' ? value.trim() : '';
const COLOR = /^(?:#[\da-f]{3,8}|(?:rgba?|hsla?)\([\d.,%\s+\-/]+\))$/i;

export function noosphereFileName(name) {
    const slug = text(name).normalize('NFKC').toLowerCase()
        .replace(/[^\p{Letter}\p{Number}]+/gu, '-').replace(/^-|-$/g, '')
        .slice(0, 100).replace(/-$/g, '') || 'system';
    return `${/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(slug) ? 'system-' : ''}${slug}.system.json`;
}

export function bakeNoosphereSystem(source, { name } = {}) {
    const entities = Array.isArray(source) ? source : source?.entities;
    if (!Array.isArray(entities)) throw new Error('Нет списка объектов системы.');

    const byName = new Map();
    const allNames = new Set();
    for (const entity of entities) {
        if (!ENTITY_TYPES.has(entity?.type) && entity?.type !== 'ship') continue;
        const id = text(entity.name);
        if (entity.type === 'ship' && !id) continue;
        if (!id) throw new Error('У объекта системы нет имени.');
        if (allNames.has(id)) throw new Error(`Имя «${id}» используется несколько раз.`);
        allNames.add(id);
        if (entity.type === 'ship') continue;

        if (entity.parent != null && typeof entity.parent !== 'string') {
            throw new Error(`У «${id}» указан неверный родительский объект.`);
        }
        const item = { id, parentId: text(entity.parent) || null, name: id, type: entity.type };
        for (const key of NUMBER_FIELDS) {
            const value = key === 'mu' ? (entity.mu ?? entity.mass) : entity[key];
            if (value == null) continue;
            if (!Number.isFinite(value)) throw new Error(`«${id}»: поле ${key} должно быть числом.`);
            item[key] = value;
        }
        const color = text(entity.color);
        if (COLOR.test(color)) item.color = color;
        for (const key of ['spriteClass', 'description']) {
            const value = text(entity[key]);
            if (value) item[key] = value;
        }
        if (Array.isArray(entity.belts) && entity.belts.length) {
            item.belts = entity.belts.map((belt, i) => {
                const { distance, width } = belt ?? {};
                if (!Number.isFinite(distance) || distance < 0 || !Number.isFinite(width) || width <= 0) {
                    throw new Error(`«${id}», пояс ${i + 1}: проверь расстояние и ширину.`);
                }
                const description = text(belt.description);
                return { distance, width, ...(description ? { description } : {}) };
            });
        }
        byName.set(id, item);
    }

    if (!byName.size) throw new Error('В системе нет небесных тел или станций для экспорта.');
    const resolved = new Set();
    for (const item of byName.values()) {
        const trail = new Set();
        let current = item;
        while (current && !resolved.has(current.id)) {
            if (trail.has(current.id)) throw new Error(`Циклическая орбита у «${current.name}».`);
            trail.add(current.id);
            if (current.parentId === null) break;
            const parent = byName.get(current.parentId);
            if (!parent) throw new Error(`«${current.name}»: родитель «${current.parentId}» отсутствует в карте.`);
            current = parent;
        }
        for (const id of trail) resolved.add(id);
    }

    const output = [...byName.values()];
    const roots = output.filter(item => item.parentId === null);
    const stars = roots.filter(item => item.type === 'star');
    return {
        schemaVersion: 1,
        name: text(name) || text(source?.name) || (stars.length ? stars : roots).map(item => item.name).join(' / '),
        units: { distance: 'GU', angle: 'rad' },
        entities: output
    };
}

export function downloadNoosphereSystem(data, name) {
    const blob = new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = noosphereFileName(name || data.name);
    document.body.appendChild(link);
    try {
        link.click();
    } finally {
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    return link.download;
}
