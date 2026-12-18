// js/physics/Belts.js
// Геометрия астероидных поясов / колец: плоское кольцо (аннулус) вокруг тела,
// заданное отдалением (внутренний радиус) и шириной (толщина кольца, наружу
// от отдаления). Пояс не имеет массы, скорости и собственной орбиты — это
// чисто геометрическая помеха, привязанная к позиции родительского тела.
// Гравитометры и магнитометры её игнорируют; радар, ладар и ИЛС — нет
// (см. main.js: isLineOfSightClear и отдельную проводку магнитометра).

/**
 * Ближайшее и дальнее расстояние от точки (cx, cy) до отрезка (x1,y1)-(x2,y2).
 * Квадрат расстояния — квадратичная функция параметра t вдоль отрезка,
 * поэтому у неё один минимум, а максимум всегда достигается на одном из
 * концов отрезка.
 */
function segmentDistanceRange(x1, y1, x2, y2, cx, cy) {
    const vx = x2 - x1, vy = y2 - y1;
    const len2 = vx * vx + vy * vy;
    const d1 = Math.hypot(x1 - cx, y1 - cy);
    const d2 = Math.hypot(x2 - cx, y2 - cy);

    if (len2 < 1e-9) return { min: d1, max: d1 };

    let t = ((cx - x1) * vx + (cy - y1) * vy) / len2;
    t = Math.max(0, Math.min(1, t));
    const px = x1 + t * vx, py = y1 + t * vy;
    const dMin = Math.hypot(px - cx, py - cy);

    return { min: dMin, max: Math.max(d1, d2) };
}

/** true, если отрезок пересекает кольцо [rIn, rOut] вокруг точки (cx, cy). */
export function segmentIntersectsAnnulus(x1, y1, x2, y2, cx, cy, rIn, rOut) {
    if (rOut <= rIn) return false;
    const { min, max } = segmentDistanceRange(x1, y1, x2, y2, cx, cy);
    return min <= rOut && max >= rIn;
}

/**
 * true, если отрезок наблюдатель-цель перекрыт хотя бы одним поясом тела.
 * Использует body.renderX/renderY — то есть, как и обычное затенение
 * телами, считается по положению с учётом задержки света.
 */
export function entityBeltsBlockSegment(body, x1, y1, x2, y2) {
    if (!body.belts || body.belts.length === 0) return false;
    for (const belt of body.belts) {
        const rIn = belt.distance;
        const rOut = belt.distance + belt.width;
        if (segmentIntersectsAnnulus(x1, y1, x2, y2, body.renderX, body.renderY, rIn, rOut)) {
            return true;
        }
    }
    return false;
}