// js/main.js
import { Renderer } from './ui/Renderer.js';
import { TimeManager, WARP_STEPS } from './engine/TimeManager.js';
import { CelestialBody } from './entities/CelestialBody.js';
import { Ship } from './entities/Ship.js';
import { Editor } from './ui/Editor.js';
import { Inspector } from './ui/Inspector.js';
import { OrbitTool } from './ui/OrbitTool.js';
import { SystemsMenu } from './ui/SystemsMenu.js';
import { SystemStore } from './engine/SystemStore.js';
import { generateOrbitPath, getTimeAtAnomaly } from './physics/Kepler.js';
import { entityBeltsBlockSegment } from './physics/belts.js';

const renderer = new Renderer('star-map');
const timeManager = new TimeManager();
const C_SPEED = 100;
const GU_TO_KM = 3000; // 1 единица движка = 3000 км

// --- УТИЛИТЫ ФОРМАТИРОВАНИЯ (СИ) ---

function formatTime(totalSeconds) {
    const d = Math.floor(totalSeconds / 86400);
    const h = Math.floor((totalSeconds % 86400) / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    const s = Math.floor(totalSeconds % 60);
    
    let res = "";
    if (d > 0) res += `${d}d `;
    res += `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    return res;
}

function formatDistance(gu) {
    const km = gu * GU_TO_KM;
    if (km < 299792) {
        // Если дистанция меньше 1 световой секунды, показываем в тысячах километров
        return `${Math.round(km).toLocaleString('ru-RU')} км`;
    } else {
        // Если больше - переводим в световое время (Ls, Lm, Lh)
        const ls = gu / C_SPEED;
        if (ls < 60) return `${ls.toFixed(2)} Ls`;
        if (ls < 3600) return `${(ls / 60).toFixed(2)} Lm`;
        return `${(ls / 3600).toFixed(2)} Lh`;
    }
}

function formatVelocity(guPerSec) {
    const kmPerSec = guPerSec * GU_TO_KM;
    return `${kmPerSec.toFixed(2)} км/с`;
}

// Обрати внимание на последний параметр (omega). Теперь орбиты повернуты!
const sun = new CelestialBody("Sol-Prime", "star", 15, null, 0, 0, 0, 0, 5000); 
const p1 = new CelestialBody("Icarus", "planet", 6, sun, 150, 0.2, 0, 0, 100);
const p2 = new CelestialBody("Goliath", "planet", 12, sun, 450, 0.05, 100, Math.PI / 4, 800);
const m1 = new CelestialBody("Titan", "moon", 3, p2, 40, 0.1, 0, -Math.PI / 6, 10);
const p3 = new CelestialBody("Pluto-X", "planet", 4, sun, 800, 0.7, 500, Math.PI / 2, 50);

const ship1 = new Ship("UNS-Ares", "Корвет", p2, 70, 0, 0); 
const ship2 = new Ship("Trident-9", "Фрегат", sun, 300, 0.4, 0, Math.PI);
p2.spriteClass = 'GASGIANT'; // ИСПРАВЛЕНО: ключ в библиотеке спрайтов без подчёркивания
p2.color = '#000000';

// Демонстрация астероидных поясов/колец: пояс вокруг звезды между Икаром
// и Голиафом, и кольца вокруг самого Голиафа (внутри его SoI, вне орбиты Титана).
sun.belts.push({ distance: 250, width: 40 });
p2.belts.push({ distance: 25, width: 6 });

let systemEntities = [sun, p1, p2, m1, p3, ship1, ship2];

// UI Элементы
const uiTime = document.getElementById('ui-time');
const uiWarp = document.getElementById('ui-warp');
const btnPause = document.getElementById('btn-pause');
const btnRand = document.getElementById('btn-rand');
const warpContainer = document.getElementById('warp-buttons');
const uiTrackedCount = document.getElementById('ui-tracked-count');
const btnBurn = document.getElementById('btn-burn');
const btnCopyTelemetry = document.getElementById('btn-copy-telemetry');
const inpCourse = document.getElementById('inp-course');
const inpDv = document.getElementById('inp-dv');
const inpDelay = document.getElementById('inp-delay');
const btnViewMode = document.getElementById('btn-view-mode');
let viewObserver = null;
const sensorsUI = document.getElementById('sensors-ui');
const chkRadar = document.getElementById('chk-radar');
const chkMag = document.getElementById('chk-mag');
const chkLadar = document.getElementById('chk-ladar');
const inpLadarAz = document.getElementById('inp-ladar-az');
const chkGrav = document.getElementById('chk-grav');
const chkThermal = document.getElementById('chk-thermal');
const chkPredict = document.getElementById('chk-predict');

// UI Выделенной цели
let selectedEntity = null;
let inspector = null;   // инлайновый редактор в сайдбаре
let orbitTool = null;   // инструмент телепортации / вектора орбиты
const panelTarget = document.getElementById('panel-target');
const tgtName = document.getElementById('tgt-name');
const tgtType = document.getElementById('tgt-type');
const maneuverUI = document.getElementById('maneuver-ui');
const entitySelect = document.getElementById('entity-select'); // <-- ДОБАВИЛИ ПЕРЕМЕННУЮ

uiTrackedCount.innerText = systemEntities.length;
function updateUI() {
    if (!selectedEntity) {
        panelTarget.style.display = 'none';
        if (inspector) inspector.setEntity(null);
        return;
    }
    
    panelTarget.style.display = 'block';
    tgtName.innerText = selectedEntity.name;
    if (inspector) inspector.setEntity(selectedEntity);
    
    // Рассчитываем текущую скорость объекта (гипотенуза векторов vx и vy)
    const velocityGU = Math.hypot(selectedEntity.vx, selectedEntity.vy);
    const velText = document.getElementById('tgt-vel');
    if (velText) velText.innerText = formatVelocity(velocityGU);
    
    if (selectedEntity.type === 'ship') {
        tgtType.innerText = `SHIP [${selectedEntity.shipClass}]`;
        maneuverUI.style.display = 'block';
        sensorsUI.style.display = 'block';
        
        chkRadar.checked = selectedEntity.radarActive;
        chkMag.checked = selectedEntity.magActive;
        chkLadar.checked = selectedEntity.ladarActive;
        inpLadarAz.value = selectedEntity.ladarAzimuth;
        chkGrav.checked = selectedEntity.gravSignature;
        chkThermal.checked = selectedEntity.thermalSignature;
    } else {
        tgtType.innerText = selectedEntity.type.toUpperCase();
        maneuverUI.style.display = 'none';
        sensorsUI.style.display = 'none';
    }

    // Синхронизируем выпадающий список (если он есть в HTML)
    if (entitySelect) {
        const index = systemEntities.indexOf(selectedEntity);
        if (index !== -1) entitySelect.value = index;
    }
}

const editor = new Editor(systemEntities, timeManager, () => {
    if (!systemEntities.includes(selectedEntity)) {
        selectedEntity = systemEntities.find(e => e.type === 'ship') || systemEntities[0];
        // viewObserver только для кораблей — звезда как наблюдатель ломает светозадержку
        viewObserver = (selectedEntity?.type === 'ship') ? selectedEntity : null;
        populateEntitySelect();
        updateUI();
    } else {
        populateEntitySelect();
    }
});

// --- МЕНЮ СОХРАНЁННЫХ СИСТЕМ (папка systems/) ---
const systemsMenu = new SystemsMenu(document.getElementById('systems-menu'), {
    store: new SystemStore(),
    serialize: () => editor.serialize(),
    load: (data) => editor.loadFromData(data)
});

// --- ИНЛАЙНОВЫЙ ИНСПЕКТОР И ИНСТРУМЕНТ ОРБИТ ---

// Общий колбэк на любое структурное изменение системы: подчищает повисшие
// ссылки (объект мог быть пересоздан при смене типа или удалён) и обновляет UI.
function onSystemChanged() {
    if (selectedEntity && !systemEntities.includes(selectedEntity)) selectedEntity = null;
    if (viewObserver && !systemEntities.includes(viewObserver)) {
        viewObserver = null;
        btnViewMode.innerText = "VIEW: GLOBAL (GM)";
        btnViewMode.style.borderColor = "#00ffcc";
        btnViewMode.style.color = "#00ffcc";
    }
    uiTrackedCount.innerText = systemEntities.length;
    populateEntitySelect();
}

function setSelectedEntity(entity) {
    selectedEntity = entity;
    updateUI();
}

inspector = new Inspector(document.getElementById('inspector'), {
    getEntities: () => systemEntities,
    timeManager,
    onChange: onSystemChanged,
    setSelected: (e) => { selectedEntity = e; },
    bodySprites: renderer.bodySprites,
    shipSprites: renderer.shipSprites,
    guToKm: GU_TO_KM
});

orbitTool = new OrbitTool({
    renderer,
    timeManager,
    getEntities: () => systemEntities,
    getSelected: () => selectedEntity,
    setSelected: setSelectedEntity,
    isGlobalView: () => viewObserver === null,
    onChange: () => { onSystemChanged(); updateUI(); },
    guToKm: GU_TO_KM
});

const btnNavTool = document.getElementById('btn-nav-tool');
const navToolOpts = document.getElementById('nav-tool-opts');
const selTpMode = document.getElementById('sel-tp-mode');

btnNavTool.addEventListener('click', () => {
    const on = !orbitTool.active;
    orbitTool.setActive(on);
    btnNavTool.innerText = on ? '[ NAV-EDIT: ВКЛ ]' : '[ NAV-EDIT: ВЫКЛ ]';
    btnNavTool.classList.toggle('active', on);
    navToolOpts.classList.toggle('insp-hidden', !on);
});

selTpMode.addEventListener('change', () => orbitTool.setVelocityMode(selTpMode.value));

// Escape отменяет текущую тягу, не применяя изменений
window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && orbitTool) orbitTool.cancel();
});

function populateEntitySelect() {
    if (!entitySelect) return; // Защита: если элемента нет в HTML, просто игнорируем
    entitySelect.innerHTML = '';
    systemEntities.forEach((e, index) => {
        const opt = document.createElement('option');
        opt.value = index;
        opt.textContent = e.name;
        if (e === selectedEntity) opt.selected = true;
        entitySelect.appendChild(opt);
    });
}
populateEntitySelect();

if (entitySelect) {
    entitySelect.addEventListener('change', (e) => {
        selectedEntity = systemEntities[e.target.value];
        updateUI();
    });
}

// --- ОБРАБОТКА КЛИКОВ (ВЫДЕЛЕНИЕ ОБЪЕКТОВ) ---
renderer.canvas.addEventListener('click', (e) => {
    // После перетаскивания инструментом NAV-EDIT браузер всё равно шлёт click.
    // Гасим его, иначе выделение сбросится сразу после редактирования орбиты.
    if (orbitTool && orbitTool.consumedClick) {
        orbitTool.consumedClick = false;
        return;
    }

    // Получаем координаты клика относительно канваса
    const rect = renderer.canvas.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;
    const worldClick = renderer.toWorld(mouseX, mouseY);

    let closestEntity = null;
    let minDistance = Infinity;

    systemEntities.forEach(entity => {
        const dx = entity.x - worldClick.x;
        const dy = entity.y - worldClick.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const hitRadius = Math.max(entity.radius, 10) / renderer.zoom; 
        if (dist < hitRadius && dist < minDistance) {
            minDistance = dist;
            closestEntity = entity;
        }
    });

    // Если кликнули в пустоту, проверяем, не кликнули ли мы ПО ОРБИТЕ текущего корабля
    let clickedOrbit = false;
    
    if (!closestEntity && selectedEntity && selectedEntity.type === 'ship' && selectedEntity.parent) {
        // Вектор от родителя к месту клика
        const dx = worldClick.x - selectedEntity.parent.renderX;
        const dy = worldClick.y - selectedEntity.parent.renderY;
        const clickAngle = Math.atan2(dy, dx);
        
        // Получаем угол (Истинную аномалию) места клика
        let theta = clickAngle - selectedEntity.renderOmega;
        theta = Math.atan2(Math.sin(theta), Math.cos(theta)); // Нормализация угла
        
        // Радиус орбиты в этом угле
        const e = selectedEntity.renderE;
        const a = selectedEntity.renderA;
        const r = (a * (1 - e * e)) / (1 + e * Math.cos(theta));
        
        const dist = Math.hypot(dx, dy);
        const hitTolerance = 15 / renderer.zoom; // Зона поражения кликом масштабируется зумом

        // Если дистанция от клика до центра совпадает с радиусом эллипса в этой точке
        if (Math.abs(dist - r) < hitTolerance) {
            clickedOrbit = true;
            
            // Вычисляем время до этой точки
            const targetTime = getTimeAtAnomaly(
                theta, 
                selectedEntity.period, 
                selectedEntity.renderE, 
                selectedEntity.offset, 
                selectedEntity.direction, 
                timeManager.time
            );
            
            // Обновляем инпут DELAY
            const delay = targetTime - timeManager.time;
            inpDelay.value = delay.toFixed(1);
            
            // Мигаем полем для обратной связи
            inpDelay.style.backgroundColor = 'rgba(255, 170, 0, 0.3)';
            setTimeout(() => inpDelay.style.backgroundColor = 'transparent', 300);
        }
    }

    if (closestEntity) {
        selectedEntity = closestEntity;
    } else if (!clickedOrbit) {
        // Снимаем выделение только если кликнули совсем в пустоту
        selectedEntity = null;
    }
    
    // Обновляем UI
    updateUI();
});

btnBurn.addEventListener('click', () => {
    if (selectedEntity && selectedEntity.type === 'ship') {
        const course = parseFloat(inpCourse.value);
        const dv = parseFloat(inpDv.value);
        const delay = parseFloat(inpDelay.value);
        
        if (isNaN(course) || isNaN(dv) || isNaN(delay)) {
            alert("SYS ERROR: Invalid input.");
            return;
        }
        
        // Вычисляем абсолютное время, когда маневр должен произойти
        const executionTime = timeManager.time + delay;
        
        // Загружаем маневр в бортовой компьютер корабля
        selectedEntity.planManeuver(course, dv, executionTime);
        
        // Кнопка мигает для подтверждения
        btnBurn.innerText = "NODE UPLOADED";
        setTimeout(() => btnBurn.innerText = "UPLOAD NODE", 1500);
    }
});

// --- ТЕЛЕМЕТРИЯ (ЭКСПОРТ В ТЕКСТ, СИ) ---

// Строит полный текстовый отчёт по системе: время, положения и скорости всех
// тел в реальных единицах СИ (км, км/с), плюс орбитальные и сенсорные данные.
// Используются истинные (не задержанные светом) координаты — это отчёт для ГМа.
function generateTelemetryReport() {
    const lines = [];
    const now = new Date();

    lines.push('=== ASTRO-NAV: ТЕЛЕМЕТРИЯ СИСТЕМЫ ===');
    lines.push(`ВРЕМЯ СИМУЛЯЦИИ: ${formatTime(timeManager.time)} (${timeManager.time.toFixed(2)} с)`);
    lines.push(`СФОРМИРОВАНО: ${now.toISOString()}`);
    lines.push(`ОБЪЕКТОВ В СИСТЕМЕ: ${systemEntities.length}`);
    lines.push(`МАСШТАБ: 1 GU = ${GU_TO_KM.toLocaleString('ru-RU')} км, C = ${C_SPEED} GU/с`);
    lines.push('-'.repeat(64));

    systemEntities.forEach(entity => {
        const posXkm = entity.x * GU_TO_KM;
        const posYkm = entity.y * GU_TO_KM;
        const vel = entity.getAbsoluteVelocityAtTime(timeManager.time);
        const velMag = Math.hypot(vel.vx, vel.vy);

        lines.push(`[${entity.type.toUpperCase()}] ${entity.name}`);
        lines.push(`  РОДИТЕЛЬ: ${entity.parent ? entity.parent.name : '--- (ЦЕНТР СИСТЕМЫ)'}`);
        lines.push(`  ПОЗИЦИЯ (абс.): X=${Math.round(posXkm).toLocaleString('ru-RU')} км, Y=${Math.round(posYkm).toLocaleString('ru-RU')} км`);
        lines.push(`  СКОРОСТЬ: ${formatVelocity(velMag)}`);
        lines.push(`  МАССА (mu): ${entity.mu}`);

        if (entity.parent) {
            const distToParent = Math.hypot(entity.x - entity.parent.x, entity.y - entity.parent.y);
            const direction = entity.direction >= 0 ? 'ПРЯМОЕ' : 'ОБРАТНОЕ';
            lines.push(`  ДИСТАНЦИЯ ОТ РОДИТЕЛЯ: ${formatDistance(distToParent)}`);
            lines.push(`  ОРБИТА: a=${entity.a} GU (${Math.round(entity.a * GU_TO_KM).toLocaleString('ru-RU')} км), e=${entity.e.toFixed(3)}, период=${formatTime(entity.period)}, направление=${direction}`);
        }

        if (entity.type === 'ship') {
            const headingDeg = (entity.heading * 180 / Math.PI).toFixed(1);
            lines.push(`  КЛАСС КОРАБЛЯ: ${entity.shipClass}`);
            lines.push(`  КУРС: ${headingDeg}°`);
            lines.push(`  СЕНСОРЫ: RADAR=${entity.radarActive ? 'ON' : 'OFF'} (${entity.radarRange} GU), LADAR=${entity.ladarActive ? 'ON' : 'OFF'} (AZ ${entity.ladarAzimuth}°), MAG=${entity.magActive ? 'ON' : 'OFF'} (${entity.magRange} GU)`);
            lines.push(`  СИГНАТУРЫ: GRAV=${entity.gravSignature ? 'ON' : 'OFF'}, THERMAL=${entity.thermalSignature ? 'ON' : 'OFF'}`);
        } else if (entity.spriteClass) {
            lines.push(`  СПРАЙТ-КЛАСС: ${entity.spriteClass}`);
        }
        if (entity.color) lines.push(`  ЦВЕТ: ${entity.color}`);
        if (entity.belts && entity.belts.length) {
            const beltsTxt = entity.belts
                .map(b => `[${b.distance}–${b.distance + b.width} GU]`)
                .join(', ');
            lines.push(`  ПОЯСА/КОЛЬЦА: ${beltsTxt}`);
        }

        lines.push('-'.repeat(64));
    });

    return lines.join('\n');
}

// Копирует текст в буфер обмена. Основной путь — Clipboard API,
// с фоллбеком через скрытый textarea на случай его недоступности.
function copyTextToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text);
    }
    return new Promise((resolve, reject) => {
        try {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.focus();
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
            resolve();
        } catch (err) {
            reject(err);
        }
    });
}

if (btnCopyTelemetry) {
    btnCopyTelemetry.addEventListener('click', () => {
        const report = generateTelemetryReport();
        const originalText = btnCopyTelemetry.innerText;
        copyTextToClipboard(report).then(() => {
            btnCopyTelemetry.innerText = "[ СКОПИРОВАНО ]";
            setTimeout(() => btnCopyTelemetry.innerText = originalText, 1500);
        }).catch(() => {
            alert("Не удалось скопировать телеметрию в буфер обмена.");
        });
    });
}

btnViewMode.addEventListener('click', () => {
    if (viewObserver === null) {
        // Пытаемся включить тактический вид
        if (selectedEntity && selectedEntity.type === 'ship') {
            viewObserver = selectedEntity;
            btnViewMode.innerText = `VIEW: TACTICAL [${selectedEntity.name}]`;
            btnViewMode.style.borderColor = "#ff0044";
            btnViewMode.style.color = "#ff0044";
        } else {
            alert("SYS: Select a ship first to enter Tactical View.");
        }
    } else {
        // Возвращаемся в глобальный вид
        viewObserver = null;
        btnViewMode.innerText = "VIEW: GLOBAL (GM)";
        btnViewMode.style.borderColor = "#00ffcc";
        btnViewMode.style.color = "#00ffcc";
    }
});

// ... (обработчики кнопок времени остаются как были) ...
btnPause.addEventListener('click', () => {
    const isPaused = timeManager.togglePause();
    btnPause.innerText = isPaused ? "> PLAY" : "|| PAUSE";
    btnPause.classList.toggle('active', isPaused);
});

btnRand.addEventListener('click', () => timeManager.addRandomTime());

// --- ТАЙМ-ВАРП: фиксированные ступени (см. WARP_STEPS) ---
const shortWarpLabel = (w) => w >= 1000000 ? `${w / 1000000}M` : (w >= 1000 ? `${w / 1000}k` : `${w}`);

WARP_STEPS.forEach((w, i) => {
    const btn = document.createElement('button');
    btn.className = 'btn btn-warp';
    btn.dataset.warpIndex = String(i);
    btn.textContent = `${shortWarpLabel(w)}x`;
    btn.title = `${w.toLocaleString('ru-RU')}x`;
    btn.addEventListener('click', () => applyWarpIndex(i));
    warpContainer.appendChild(btn);
});

function applyWarpIndex(i) {
    const idx = timeManager.setWarpIndex(i);
    uiWarp.innerText = `${WARP_STEPS[idx].toLocaleString('ru-RU')}x`;
    warpContainer.querySelectorAll('.btn-warp').forEach(b => {
        b.classList.toggle('active', Number(b.dataset.warpIndex) === idx);
    });
}
applyWarpIndex(0);

// Клавиши как в KSP: "." — быстрее, "," — медленнее (не срабатывают при вводе в поля)
window.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === '.' || e.key === 'ю') applyWarpIndex(timeManager.warpIndex + 1);
    else if (e.key === ',' || e.key === 'б') applyWarpIndex(timeManager.warpIndex - 1);
});

// УДАЛЕНО: второй обработчик btn-burn. Он пушил узел со схемой {time, dvX, dvY},
// которую updatePosition() не понимает (она читает executionTime), и трактовал
// поле DELTA-V как км/с, тогда как первый обработчик читает его как GU.
// Единственный корректный обработчик определён выше и использует planManeuver().

chkRadar.addEventListener('change', () => selectedEntity?.toggleRadar(timeManager.time));
chkMag.addEventListener('change', () => selectedEntity?.toggleMag(timeManager.time));
chkLadar.addEventListener('change', () => selectedEntity?.toggleLadar(timeManager.time));
inpLadarAz.addEventListener('change', () => selectedEntity?.setLadarAzimuth(parseFloat(inpLadarAz.value), timeManager.time));
chkGrav.addEventListener('change', () => selectedEntity?.toggleGravSignature(timeManager.time));
chkThermal.addEventListener('change', () => selectedEntity?.toggleThermal(timeManager.time));

// Функция проверки преград (лун, планет) между точкой А и точкой Б
function isLineOfSightClear(x1, y1, x2, y2) {
    for (const body of systemEntities) {
        // Корабли никогда не блокируют видимость для Ладара
        if (body.type === 'ship') continue;

        // НОВОЕ: Астероидные пояса/кольца блокируют радар/ладар/ИЛС независимо
        // от размера тела и типа. Проверяем ДО пропуска станций — пояс может
        // висеть и вокруг небольшого тела.
        if (entityBeltsBlockSegment(body, x1, y1, x2, y2)) return false;

        if (body.type === 'station') continue; // Станции малы, радиусом не затеняют
        
        // Векторная математика: находим кратчайшее расстояние от центра планеты до луча
        const l2 = Math.pow(x2 - x1, 2) + Math.pow(y2 - y1, 2);
        if (l2 === 0) continue;
        
        // Проекция точки (планеты) на отрезок луча
        let t = ((body.renderX - x1) * (x2 - x1) + (body.renderY - y1) * (y2 - y1)) / l2;
        t = Math.max(0, Math.min(1, t)); // Ограничиваем отрезком от 0 до 1
        
        const projX = x1 + t * (x2 - x1);
        const projY = y1 + t * (y2 - y1);
        
        const distToLine = Math.hypot(body.renderX - projX, body.renderY - projY);
        
        // Если луч прошел ближе к центру планеты, чем ее радиус — он заблокирован!
        if (distToLine < body.radius) {
            return false; 
        }
    }
    return true;
}

// Функция для проверки, попадает ли цель в узкий сектор Ладара
function isInLadarCone(observerX, observerY, targetX, targetY, azDeg) {
    const azRad = (azDeg - 90) * (Math.PI / 180);
    const angleToTarget = Math.atan2(targetY - observerY, targetX - observerX);
    
    // Нормализация разницы углов
    let diff = Math.abs(angleToTarget - azRad);
    while (diff > Math.PI) diff = Math.abs(diff - 2 * Math.PI);
    
    // Половина ширины луча (0.05 радиан ~ 3 градуса)
    return diff <= 0.05; 
}

// --- ГЛАВНЫЙ ЦИКЛ ---
const MAX_PHYSICS_STEP = 600;      // макс. шаг физики, секунд симуляции
const MAX_PHYSICS_SUBSTEPS = 500;  // потолок подшагов за кадр (защита от просадки FPS)

function renderLoop() {
    timeManager.update();
    uiTime.innerText = formatTime(timeManager.time);

    renderer.clear();

    const rootEntity = systemEntities.find(e => !e.parent) || sun;

    // На высоких ступенях варпа за один кадр проходят часы и дни симуляции.
    // Позиции считаются аналитически (Кеплер), но проверка границ сфер влияния
    // и исполнение манёвров идут по шагам времени — при одном огромном шаге
    // корабль мог бы "перепрыгнуть" небольшую SoI целиком. Поэтому большой
    // кадр разбивается на подшаги. При обычной скорости подшаг один (как раньше).
    const frameEnd = timeManager.time;
    const frameDelta = timeManager.lastDelta;
    const subSteps = Math.max(1, Math.min(MAX_PHYSICS_SUBSTEPS, Math.ceil(frameDelta / MAX_PHYSICS_STEP)));
    for (let i = 1; i < subSteps; i++) {
        rootEntity.updatePosition(frameEnd - frameDelta + frameDelta * i / subSteps, systemEntities);
    }
    rootEntity.updatePosition(frameEnd, systemEntities);
    rootEntity.updateRenderPosition(viewObserver, timeManager.time, C_SPEED);

    // Сначала рисуем зоны сенсоров (чтобы они были под кораблями)
    if (viewObserver && viewObserver.type === 'ship') {
        renderer.drawSensorZones(viewObserver, systemEntities);
    } else {
        // В режиме бога рисуем зоны всех кораблей
        systemEntities.forEach(e => {
            if (e.type === 'ship') renderer.drawSensorZones(e, systemEntities);
        });
    }

    // Внутри main.js в renderLoop():
    
    systemEntities.forEach(entity => {
        // --- УРОВНИ ОСВЕДОМЛЕННОСТИ (INTEL LEVELS) ---
        // 0 = Невидимый, 1 = Пеленг (Линия), 2 = Радар (Анонимная точка), 3 = Ладар (Полный профиль)
        const INTEL_NONE = 0;
        const INTEL_BEARING = 1;
        const INTEL_POSITION = 2;
        const INTEL_STATE = 3;

        let intelLevel = INTEL_STATE; // Для планет и режима бога - видим всё
        let bearingLabel = '';
        let bearingColor = '';

        if (viewObserver && viewObserver.type === 'ship' && entity.type === 'ship' && viewObserver !== entity) {
            intelLevel = INTEL_NONE;
            
            // Расчет дистанции и линии видимости
            const distToObserver = Math.hypot(entity.renderX - viewObserver.renderX, entity.renderY - viewObserver.renderY);
            const delay = distToObserver / C_SPEED;
            const pastState = entity.getHistoricalState(timeManager.time - delay);
            const hasLoS = isLineOfSightClear(viewObserver.renderX, viewObserver.renderY, entity.renderX, entity.renderY);

            // 1. СИСТЕМЫ ПРЕДУПРЕЖДЕНИЯ И ПАССИВНЫЕ (Дают INTEL_BEARING)
            if (pastState.gravSignature) {
                intelLevel = INTEL_BEARING;
                bearingLabel = 'GRAV'; bearingColor = '#ff00aa';
            }
            if (hasLoS) {
                if (pastState.thermalSignature && intelLevel < INTEL_BEARING) {
                    intelLevel = INTEL_BEARING;
                    bearingLabel = 'THERM'; bearingColor = '#ffaa00';
                }
                // ИСПРАВЛЕНИЕ 1: RWR ловит односторонний сигнал на двойной дистанции Радара
                if (pastState.radarActive && distToObserver <= (entity.radarRange * 2) && intelLevel < INTEL_BEARING) {
                    intelLevel = INTEL_BEARING;
                    bearingLabel = 'RWR'; bearingColor = '#ffff00';
                }
                // LWS (Laser Warning System) - Враг навел на нас Ладар!
                if (pastState.ladarActive && isInLadarCone(entity.renderX, entity.renderY, viewObserver.renderX, viewObserver.renderY, pastState.ladarAzimuth) && intelLevel < INTEL_BEARING) {
                    intelLevel = INTEL_BEARING;
                    bearingLabel = 'LWS'; bearingColor = '#ff0000'; 
                }
            }

            // 2. НАШ АКТИВНЫЙ РАДАР (Дает INTEL_POSITION)
            if (hasLoS && viewObserver.radarActive && distToObserver <= viewObserver.radarRange) {
                intelLevel = INTEL_POSITION;
            }

            // НОВОЕ: Магнитометр (Дает INTEL_POSITION, но БЕЗ проверки hasLoS —
            // именно поэтому он "прошибает" пояса, кольца и тела насквозь).
            // Раньше magActive/magRange только рисовались как зона и не влияли
            // на обнаружение вообще — теперь магнитометр реально что-то даёт.
            if (viewObserver.magActive && distToObserver <= viewObserver.magRange) {
                intelLevel = INTEL_POSITION;
            }

            // 3. НАШ ЛАДАР ИЛИ В УПОР (Дает INTEL_STATE - Полные данные)
            if (hasLoS) {
                if (viewObserver.ladarActive && isInLadarCone(viewObserver.renderX, viewObserver.renderY, entity.renderX, entity.renderY, viewObserver.ladarAzimuth)) {
                    intelLevel = INTEL_STATE;
                }
                if (distToObserver <= 50) { // Визуальный контакт в упор
                    intelLevel = INTEL_STATE;
                }
            }
        } else if (viewObserver && viewObserver === entity) {
            intelLevel = INTEL_STATE; // Себя мы видим всегда в полном качестве
        }

        // --- ОТРИСОВКА В ЗАВИСИМОСТИ ОТ INTEL LEVEL ---
        if (intelLevel > INTEL_NONE) {
            
            // Орбиту рисуем ТОЛЬКО если у нас полные данные (STATE) или это планета
            if (entity.parent && (intelLevel === INTEL_STATE || !viewObserver || entity.type !== 'ship')) {
                const renderA = entity.renderA !== undefined ? entity.renderA : entity.a;
                const renderE = entity.renderE !== undefined ? entity.renderE : entity.e;
                const renderOmega = entity.renderOmega !== undefined ? entity.renderOmega : entity.omega;
                
                const path = generateOrbitPath(renderA, renderE, renderOmega); 
                const renderPath = path.map(p => ({
                    x: p.x + entity.parent.renderX,
                    y: p.y + entity.parent.renderY
                }));
                
                const isSelectedShip = (entity === selectedEntity && entity.type === 'ship');
                const orbitColor = isSelectedShip ? 'rgba(255, 170, 0, 0.4)' : 'rgba(255, 255, 255, 0.2)';
                renderer.drawOrbit(renderPath, orbitColor, !isSelectedShip);
            }
            
            if (intelLevel === INTEL_BEARING) {
                renderer.drawBearing(viewObserver, entity, bearingColor, bearingLabel);
            } 
            else if (intelLevel === INTEL_POSITION) {
                renderer.drawRadarBlip(entity);
            } 
            else if (intelLevel === INTEL_STATE) {
                renderer.drawEntity(entity);
                
                // ИСПРАВЛЕНИЕ 2: Убрана проверка entity.maneuverNodes.length > 0, 
                // теперь перк прогнозирования работает всегда, отображая текущий курс
                if (entity === selectedEntity && entity.type === 'ship' && chkPredict.checked) {
                    const prediction = entity.getPredictedPath(systemEntities, timeManager.time);
                    if (prediction) {
                        const offsetX = entity.parent.renderX - entity.parent.x;
                        const offsetY = entity.parent.renderY - entity.parent.y;
                        renderer.drawPredictedPath(prediction, offsetX, offsetY);
                    }
                }
            }

            // Штриховой круг выделения (желтый прицел)
            if (entity === selectedEntity) {
                const screenPos = renderer.toScreen(entity.renderX, entity.renderY);
                renderer.ctx.beginPath();
                renderer.ctx.arc(screenPos.x, screenPos.y, (entity.radius * renderer.zoom) + 10, 0, Math.PI * 2);
                renderer.ctx.strokeStyle = '#ffaa00';
                renderer.ctx.setLineDash([4, 4]);
                renderer.ctx.stroke();
                renderer.ctx.setLineDash([]);
            }
        }
    });
    // Оверлей инструмента редактирования — поверх тел, под линейкой масштаба
    if (orbitTool) orbitTool.draw();
    if (inspector) inspector.refresh();

    renderer.drawScaleRuler(C_SPEED);
    requestAnimationFrame(renderLoop);
}

renderLoop();