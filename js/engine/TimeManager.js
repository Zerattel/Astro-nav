// js/engine/TimeManager.js

// Ступени тайм-варпа — как "on-rails" варп в KSP: 1, 5, 10, 50, 100, 1000, 10000, 100000.
// Два верхних (1M, 10M) добавлены как в моде Real Solar System для KSP: система
// в реальном масштабе в ~10 раз больше кербинской, и 100000x для неё мало
// (год на орбите Земли при 100000x — ~5 минут, а Нептун — почти 14 часов).
// Чтобы изменить набор ступеней, достаточно поправить этот массив.
export const WARP_STEPS = [1, 5, 10, 50, 100, 1000, 10000, 100000, 1000000, 10000000];

// Защита от скачка времени после возврата во вкладку / подвисания: при
// большом множителе один "длинный" кадр превратился бы в годы симуляции.
const MAX_REAL_DELTA = 0.25;

export class TimeManager {
    constructor() {
        this.time = 0;           // Внутреннее время симуляции
        this.timeScale = 1;      // Множитель времени (1x, 10x и т.д.)
        this.warpIndex = 0;      // Индекс текущей ступени в WARP_STEPS
        this.isPaused = false;   // Состояние паузы
        this.lastDelta = 0;      // Сколько секунд симуляции прошло в последнем кадре
        this.lastFrameTime = performance.now();
    }

    update() {
        const currentFrameTime = performance.now();
        // Разница в секундах между кадрами (обычно ~0.016с для 60fps)
        const deltaTime = Math.min((currentFrameTime - this.lastFrameTime) / 1000, MAX_REAL_DELTA);
        this.lastFrameTime = currentFrameTime;

        this.lastDelta = this.isPaused ? 0 : deltaTime * this.timeScale;
        this.time += this.lastDelta;
    }

    togglePause() {
        this.isPaused = !this.isPaused;
        return this.isPaused;
    }

    setTimeScale(scale) {
        this.timeScale = scale;
        const idx = WARP_STEPS.indexOf(scale);
        if (idx !== -1) this.warpIndex = idx;
    }

    // Выбор ступени по индексу (с ограничением по краям). Возвращает итоговый индекс.
    setWarpIndex(index) {
        this.warpIndex = Math.max(0, Math.min(WARP_STEPS.length - 1, index));
        this.timeScale = WARP_STEPS[this.warpIndex];
        return this.warpIndex;
    }

    // Шаг вверх/вниз по ступеням (+1 / -1), как клавиши "." и "," в KSP.
    stepWarp(direction) {
        return this.setWarpIndex(this.warpIndex + direction);
    }

    addRandomTime(minDays = 10, maxDays = 100) {
        // Добавляет большой скачок времени (для случайного разброса планет)
        const jump = minDays + Math.random() * (maxDays - minDays);
        this.time += jump * 100; // Условный коэффициент для заметного сдвига
    }
}
