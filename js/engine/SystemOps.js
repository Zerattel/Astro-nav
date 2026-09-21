// js/engine/SystemOps.js
// Операции над структурой системы: перепривязка родителей, пересчёт орбит,
// телепортация и прямая установка вектора скорости.
//
// Всё, что меняет орбитальное состояние тела, обязано проходить через этот
// модуль — иначе легко забыть про parent.children, period или orbitalHistory
// и получить тело, которое рисуется в одном месте, а живёт в другом.

import { cartesianToKepler, calculatePeriod, offsetFromTrueAnomaly } from '../physics/Kepler.js';
import { CelestialBody } from '../entities/CelestialBody.js';
import { Ship } from '../entities/Ship.js';

/** true, если candidate — это entity или кто-то из его поддерева. */
export function isInSubtree(candidate, entity) {
    let node = candidate;
    while (node) {
        if (node === entity) return true;
        node = node.parent;
    }
    return false;
}

export function detachFromParent(entity) {
    if (entity.parent && Array.isArray(entity.parent.children)) {
        const i = entity.parent.children.indexOf(entity);
        if (i > -1) entity.parent.children.splice(i, 1);
    }
    entity.parent = null;
}

/**
 * Привязывает entity к newParent, корректно обновляя массивы children
 * с обеих сторон. Защищено от создания циклов в дереве.
 */
export function attachToParent(entity, newParent) {
    if (newParent === entity) return false;
    if (newParent && isInSubtree(newParent, entity)) return false; // цикл

    detachFromParent(entity);
    entity.parent = newParent || null;
    if (newParent) {
        if (!Array.isArray(newParent.children)) newParent.children = [];
        if (!newParent.children.includes(entity)) newParent.children.push(entity);
    }
    return true;
}

/** Пересчитывает производные величины: период обращения и сферу влияния. */
export function refreshOrbitalDerived(entity) {
    if (entity.parent && entity.a !== 0) {
        entity.period = calculatePeriod(Math.abs(entity.a), entity.parent.mu);
    } else {
        entity.period = 0;
    }
    entity.calculateSoI();
}

/**
 * Ищет тело, в чьей сфере влияния находится точка (x, y).
 * Выбирается САМАЯ ГЛУБОКАЯ (наименьшая) SoI — так луна выигрывает
 * у планеты, а планета у звезды. Корневое тело (soi = Infinity)
 * используется как запасной вариант.
 */
export function findDominantParent(x, y, entities, exclude = null) {
    let best = null;
    let bestSoi = Infinity;
    let fallback = null;

    for (const body of entities) {
        if (body === exclude) continue;
        if (body.type === 'ship') continue;          // корабли не держат SoI
        if (exclude && isInSubtree(body, exclude)) continue; // нельзя орбитить своего ребёнка

        if (!isFinite(body.soi)) {
            // Корневое тело: годится всегда, но только если ничего глубже не нашлось
            if (!fallback || !body.parent) fallback = body;
            continue;
        }

        const dist = Math.hypot(x - body.x, y - body.y);
        if (dist < body.soi && body.soi < bestSoi) {
            bestSoi = body.soi;
            best = body;
        }
    }

    return best || fallback;
}

/** Круговая скорость на радиусе r для гравпараметра mu. */
export function circularSpeed(mu, r) {
    if (r <= 0) return 0;
    return Math.sqrt(mu / r);
}

/**
 * Вектор круговой орбитальной скорости в точке (relX, relY) относительно
 * родителя. direction: +1 — против часовой (прямое), -1 — обратное.
 */
export function circularRelVelocity(relX, relY, mu, direction = 1) {
    const r = Math.hypot(relX, relY);
    if (r <= 0) return { vx: 0, vy: 0 };
    const v = circularSpeed(mu, r) * (direction >= 0 ? 1 : -1);
    return { vx: -relY / r * v, vy: relX / r * v };
}

/**
 * Базовая операция: задать телу состояние через вектор положения и скорости
 * ОТНОСИТЕЛЬНО указанного родителя. Всё остальное (a, e, omega, offset,
 * period, direction, soi, журнал истории) выводится отсюда.
 */
export function applyCartesianState(entity, parent, relX, relY, relVx, relVy, time) {
    if (!parent) return false;
    if (!attachToParent(entity, parent)) return false;

    const orbit = cartesianToKepler(relX, relY, relVx, relVy, time, parent.mu);
    if (!isFinite(orbit.a) || !isFinite(orbit.e) || !isFinite(orbit.offset)) return false;

    entity.a = orbit.a;
    entity.e = orbit.e;
    entity.omega = orbit.omega;
    entity.offset = orbit.offset;
    entity.period = orbit.period;
    entity.direction = orbit.direction;
    entity.calculateSoI();

    if (typeof entity.commitStateToHistory === 'function') entity.commitStateToHistory(time);
    return true;
}

/**
 * Считает состояние, которое получится при телепортации в точку (worldX, worldY),
 * НЕ применяя его. Используется для живого превью под курсором.
 *
 * velocityMode: 'circular' — круговая орбита вокруг нового родителя,
 *               'preserve' — сохранить текущий вектор абсолютной скорости.
 */
export function previewTeleport(entity, worldX, worldY, entities, time, velocityMode = 'circular') {
    const parent = findDominantParent(worldX, worldY, entities, entity);
    if (!parent) return null;

    let relX = worldX - parent.x;
    let relY = worldY - parent.y;
    if (Math.hypot(relX, relY) < 1e-4) relX = 1e-4; // защита от деления на ноль в центре

    let vel;
    if (velocityMode === 'preserve') {
        const absV = entity.getAbsoluteVelocityAtTime(time);
        const parV = parent.getAbsoluteVelocityAtTime(time);
        vel = { vx: absV.vx - parV.vx, vy: absV.vy - parV.vy };
        if (!isFinite(vel.vx) || !isFinite(vel.vy) || Math.hypot(vel.vx, vel.vy) < 1e-9) {
            vel = circularRelVelocity(relX, relY, parent.mu, entity.direction);
        }
    } else {
        vel = circularRelVelocity(relX, relY, parent.mu, entity.direction);
    }

    const orbit = cartesianToKepler(relX, relY, vel.vx, vel.vy, time, parent.mu);
    return { parent, relX, relY, vx: vel.vx, vy: vel.vy, orbit };
}

/** Применяет телепортацию. Возвращает нового родителя или null при отказе. */
export function teleportEntity(entity, worldX, worldY, entities, time, velocityMode = 'circular') {
    const p = previewTeleport(entity, worldX, worldY, entities, time, velocityMode);
    if (!p) return null;
    return applyCartesianState(entity, p.parent, p.relX, p.relY, p.vx, p.vy, time) ? p.parent : null;
}

/**
 * Меняет тип объекта. Если меняется «корабль <-> не корабль», объект
 * ПЕРЕСОЗДАЁТСЯ нужным классом (иначе бывшая планета останется без
 * maneuverNodes и без SoI-переходов), а ссылки в дереве переносятся.
 *
 * Возвращает актуальный объект (тот же самый или новый).
 */
export function convertEntityType(entity, newType, entities, time) {
    const wasShip = entity instanceof Ship;
    const willBeShip = newType === 'ship';

    if (wasShip === willBeShip) {
        entity.type = newType;
        refreshOrbitalDerived(entity);
        return entity;
    }

    const parent = entity.parent;
    const children = Array.isArray(entity.children) ? entity.children.slice() : [];
    const index = entities.indexOf(entity);

    let next;
    if (willBeShip) {
        next = new Ship(entity.name, entity.shipClass || 'CORVETTE', parent,
                        entity.a, entity.e, entity.offset, entity.omega);
        next.radius = entity.radius;
        next.mu = entity.mu;
        next.radarRange = entity.radarRange ?? 150;
        next.magRange   = entity.magRange   ?? 50;
        next.ladarRange = entity.ladarRange ?? 0;
    } else {
        next = new CelestialBody(entity.name, newType, entity.radius, parent,
                                 entity.a, entity.e, entity.offset, entity.omega, entity.mu);
        next.spriteClass = entity.spriteClass || null;
    }

    next.color = entity.color;
    next.direction = entity.direction;
    next.orbitalHistory[0].direction = entity.direction;

    // Конструктор уже добавил next в parent.children — убираем оттуда старый объект
    detachFromParent(entity);

    // Переносим детей на новый объект
    for (const child of children) attachToParent(child, next);

    if (index > -1) entities[index] = next; else entities.push(next);

    refreshOrbitalDerived(next);
    if (typeof next.commitStateToHistory === 'function') next.commitStateToHistory(time);
    return next;
}

/**
 * Ставит тело в заданную точку орбиты по истинной аномалии (в радианах),
 * пересчитывая внутренний временной сдвиг offset.
 */
export function setTrueAnomaly(entity, theta, time) {
    if (!entity.parent || !entity.period) return;
    entity.offset = offsetFromTrueAnomaly(theta, entity.e, entity.period, entity.direction, time);
}
