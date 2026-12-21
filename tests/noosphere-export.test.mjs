import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bakeNoosphereSystem, noosphereFileName } from '../js/engine/NoosphereExport.js';
import { SystemsMenu } from '../js/ui/SystemsMenu.js';
import { Editor } from '../js/ui/Editor.js';

const sample = JSON.parse(readFileSync(new URL('../systems/aqm-2k.json', import.meta.url), 'utf8'));
const root = { name: 'Test Sun', type: 'star', radius: 234.56, color: '#ffffaa' };
const moon = { name: 'Test Moon', type: 'moon', parent: 'Test Sun', a: 90000.001, e: 0, mu: 0,
    offset: 5, position: { x: 1 }, description: 'A <b>literal</b> sentence.',
    belts: [{ distance: 4.32, width: 0.33, description: 'Rocky' }] };

test('legacy AQM-2K and current save shapes export the same complete hierarchy', () => {
    const data = bakeNoosphereSystem(sample);
    assert.deepEqual(data, bakeNoosphereSystem({ version: 2, entities: sample, simTime: 1200 }));
    assert.equal(data.name, 'AQM-2K');
    assert.equal(data.entities.length, 16);
    assert.equal(data.entities.filter(x => x.type === 'planet').length, 4);
    assert.equal(data.entities.filter(x => x.type === 'moon').length, 9);
    assert.equal(data.entities.filter(x => x.type === 'station').length, 2);
    assert.equal(data.entities.find(x => x.name === 'AQM-2K-4-1').parentId, 'AQM-2K-4');
    assert.deepEqual(data.units, { distance: 'GU', angle: 'rad' });
});

test('allows only public map fields while keeping exact units and values', () => {
    const ship = { name: 'Not public', type: 'ship', parent: 'Test Sun', radar: 100 };
    const map = bakeNoosphereSystem([root, moon, ship]);
    assert.deepEqual(map.entities[1], {
        id: 'Test Moon', parentId: 'Test Sun', name: 'Test Moon', type: 'moon',
        a: 90000.001, e: 0, mu: 0, description: moon.description, belts: moon.belts
    });
    assert.equal(map.entities.length, 2);
    assert.equal(noosphereFileName(' AQM / 2K '), 'aqm-2k.system.json');
    assert.equal(noosphereFileName('CON'), 'system-con.system.json');
});

test('rejects ambiguous names, missing parents, cycles and malformed belts', () => {
    assert.throws(() => bakeNoosphereSystem([root, { ...root }]), /Test Sun/);
    assert.throws(() => bakeNoosphereSystem([moon]), /Test Sun/);
    assert.throws(() => bakeNoosphereSystem([{ ...root, parent: 'Test Moon' }, moon]), /Test/);
    assert.throws(() => bakeNoosphereSystem([root, { ...moon, belts: [{ distance: 1, width: 0 }] }]), /Test Moon/);
});

test('optional descriptions survive the Astro save and reload path', () => {
    const editor = Object.assign(Object.create(Editor.prototype), {
        entities: [], timeManager: { time: 0 }, renderList() {}, onUpdate() {}, formContainer: {}
    });
    editor.loadFromData([root, moon]);
    const savedMoon = editor.serialize().entities[1];
    assert.equal(savedMoon.description, moon.description);
    assert.deepEqual(savedMoon.belts, moon.belts);
});

test('SystemsMenu export uses the current file without changing its save state', async () => {
    let clicked = false, payload, message, file;
    const createObjectURL = URL.createObjectURL, revokeObjectURL = URL.revokeObjectURL;
    globalThis.document = {
        createElement: () => ({ click() { clicked = true; file = this.download; }, remove() {} }),
        body: { appendChild() {} }
    };
    URL.createObjectURL = blob => { payload = blob; return 'blob:fixture'; };
    URL.revokeObjectURL = () => {};
    try {
        const menu = { current: { file: 'aqm-2k.json' }, busy: false, serialize: () => ({ entities: sample }),
            message: (text, error) => { message = { text, error }; } };
        SystemsMenu.prototype.exportNoosphere.call(menu);
        assert.equal(clicked, true);
        assert.equal(file, 'aqm-2k.system.json');
        assert.equal(message.error, undefined);
        assert.deepEqual(JSON.parse(await payload.text()), bakeNoosphereSystem(sample));
        assert.equal(menu.current.file, 'aqm-2k.json');
    } finally {
        delete globalThis.document;
        URL.createObjectURL = createObjectURL;
        URL.revokeObjectURL = revokeObjectURL;
    }
});
