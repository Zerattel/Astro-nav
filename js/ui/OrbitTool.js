// js/ui/OrbitTool.js
// Прямое манипулирование орбитами мышью по карте.
//
//   ЛКМ + тащить            — телепортация тела в точку с авто-переназначением
//                             родителя по самой глубокой сфере влияния
//   Shift + ЛКМ + тащить    — задание вектора скорости в текущей точке:
//                             длина стрелки = величина скорости,
//                             направление стрелки = направление скорости
//   Ctrl (во время тяги)    — снап угла по 15°
//
// Масштаб стрелки привязан к физике точки, а не к абстрактным числам:
// кольцо радиусом REF_PIXELS = круговая скорость, кольцо REF_PIXELS*sqrt(2) =
// вторая космическая. Рядом с кольцами вектор примагничивается.

import { generateOrbitPath, cartesianToKepler } from '../physics/Kepler.js';
import {
    findDominantParent,
    previewTeleport,
    applyCartesianState,
    circularSpeed
} from '../engine/SystemOps.js';

const REF_PIXELS = 90;          // экранная длина вектора круговой скорости
const SNAP_PIXELS = 7;          // зона примагничивания к кольцам
const ESCAPE_FACTOR = Math.SQRT2;

export class OrbitTool {
    /**
     * deps: {
     *   renderer, timeManager,
     *   getEntities(), getSelected(), setSelected(entity),
     *   isGlobalView(), onChange(), guToKm
     * }
     */
    constructor(deps) {
        this.deps = deps;
        this.renderer = deps.renderer;

        this.active = false;              // включён ли инструмент
        this.velocityMode = 'circular';   // 'circular' | 'preserve'

        this.mode = null;                 // null | 'teleport' | 'vector'
        this.target = null;
        this.cursorScreen = { x: 0, y: 0 };
        this.cursorWorld = { x: 0, y: 0 };
        this.hover = null;
        this.preview = null;
        this.status = '';
        this.consumedClick = false;
        this.pauseRestore = null;

        this.renderer.inputHandler = this;
    }

    setActive(on) {
        this.active = on;
        if (!on) this.cancel();
        this.renderer.canvas.style.cursor = on ? 'cell' : 'crosshair';
    }

    setVelocityMode(mode) {
        this.velocityMode = mode;
    }

    cancel() {
        this.restorePause();
        this.mode = null;
        this.target = null;
        this.preview = null;
        this.status = '';
    }

    // --- Вспомогательное ---

    toCanvas(e) {
        const rect = this.renderer.canvas.getBoundingClientRect();
        return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }

    pick(worldX, worldY) {
        let best = null;
        let minDist = Infinity;
        for (const entity of this.deps.getEntities()) {
            const d = Math.hypot(entity.renderX - worldX, entity.renderY - worldY);
            const hit = Math.max(entity.radius, 12) / this.renderer.zoom;
            if (d < hit && d < minDist) { minDist = d; best = entity; }
        }
        return best;
    }

    holdPause() {
        const tm = this.deps.timeManager;
        if (this.pauseRestore === null) {
            this.pauseRestore = tm.isPaused;
            tm.isPaused = true;
        }
    }

    restorePause() {
        const tm = this.deps.timeManager;
        if (this.pauseRestore !== null) {
            tm.isPaused = this.pauseRestore;
            this.pauseRestore = null;
        }
    }

    // --- Ввод ---

    onMouseDown(e) {
        if (!this.active || e.button !== 0) return false;

        const c = this.toCanvas(e);
        if (c.x < 0 || c.y < 0 || c.x > this.renderer.canvas.width || c.y > this.renderer.canvas.height) return false;

        const world = this.renderer.toWorld(c.x, c.y);
        const hit = this.pick(world.x, world.y);
        if (!hit) return false;

        if (!this.deps.isGlobalView()) {
            this.status = 'РЕДАКТИРОВАНИЕ НЕДОСТУПНО В ТАКТИЧЕСКОМ ВИДЕ';
            return true;
        }

        this.deps.setSelected(hit);
        this.target = hit;
        this.mode = e.shiftKey ? 'vector' : 'teleport';
        this.cursorScreen = c;
        this.cursorWorld = world;
        this.consumedClick = true;
        this.holdPause();
        this.updatePreview(e);
        return true;
    }

    onMouseMove(e) {
        const c = this.toCanvas(e);
        this.cursorScreen = c;
        this.cursorWorld = this.renderer.toWorld(c.x, c.y);

        if (!this.active) { this.hover = null; return; }
        if (!this.mode) {
            this.hover = this.pick(this.cursorWorld.x, this.cursorWorld.y);
            return;
        }
        this.updatePreview(e);
    }

    onMouseUp(e) {
        if (!this.mode || !this.target) { this.restorePause(); return; }

        const time = this.deps.timeManager.time;
        const p = this.preview;

        if (p && p.valid) {
            applyCartesianState(this.target, p.parent, p.relX, p.relY, p.vx, p.vy, time);
            this.deps.onChange();
        }

        this.restorePause();
        this.mode = null;
        this.target = null;
        this.preview = null;
        this.status = '';
    }

    // --- Расчёт превью ---

    updatePreview(e) {
        const time = this.deps.timeManager.time;
        const entities = this.deps.getEntities();

        if (this.mode === 'teleport') {
            const p = previewTeleport(this.target, this.cursorWorld.x, this.cursorWorld.y,
                                      entities, time, this.velocityMode);
            if (!p) {
                this.preview = { valid: false };
                this.status = 'НЕТ ПОДХОДЯЩЕГО РОДИТЕЛЬСКОГО ТЕЛА';
                return;
            }
            this.preview = { valid: true, kind: 'teleport', ...p,
                             anchorWorld: { x: this.cursorWorld.x, y: this.cursorWorld.y } };
            this.status = `SOI: ${p.parent.name}`;
            return;
        }

        // --- режим вектора ---
        const anchor = { x: this.target.x, y: this.target.y };
        const parent = findDominantParent(anchor.x, anchor.y, entities, this.target)
                    || this.target.parent;
        if (!parent) { this.preview = { valid: false }; return; }

        const relX = anchor.x - parent.x;
        const relY = anchor.y - parent.y;
        const r = Math.hypot(relX, relY);
        const vCirc = circularSpeed(parent.mu, r);

        const anchorScreen = this.renderer.toScreen(anchor.x, anchor.y);
        let dx = this.cursorScreen.x - anchorScreen.x;
        let dy = this.cursorScreen.y - anchorScreen.y;
        let px = Math.hypot(dx, dy);
        if (px < 1e-6) { this.preview = { valid: false }; return; }

        let angle = Math.atan2(dy, dx);
        if (e && e.ctrlKey) {
            const step = Math.PI / 12; // 15°
            angle = Math.round(angle / step) * step;
        }

        // Примагничивание к кольцам круговой и второй космической скорости
        let snapped = null;
        if (Math.abs(px - REF_PIXELS) < SNAP_PIXELS) { px = REF_PIXELS; snapped = 'CIRC'; }
        else if (Math.abs(px - REF_PIXELS * ESCAPE_FACTOR) < SNAP_PIXELS) {
            px = REF_PIXELS * ESCAPE_FACTOR; snapped = 'ESCAPE';
        }

        const speed = (px / REF_PIXELS) * vCirc;
        const vx = Math.cos(angle) * speed;
        const vy = Math.sin(angle) * speed;

        const orbit = cartesianToKepler(relX, relY, vx, vy, time, parent.mu);

        this.preview = {
            valid: isFinite(orbit.a) && isFinite(orbit.e),
            kind: 'vector',
            parent, relX, relY, vx, vy, orbit,
            anchorWorld: anchor, anchorScreen,
            px, angle, speed, vCirc, snapped
        };

        const kms = speed * this.deps.guToKm;
        const ratio = vCirc > 0 ? speed / vCirc : 0;
        this.status = `V=${kms.toFixed(2)} км/с (${ratio.toFixed(2)}x круговой)` +
                      (snapped ? ` [${snapped}]` : '');
    }

    // --- Отрисовка ---

    draw() {
        const ctx = this.renderer.ctx;
        if (!this.active) return;

        if (this.hover && !this.mode) this.drawHoverRing(this.hover);
        if (!this.mode || !this.preview) { this.drawHint(); return; }

        if (this.preview.valid) {
            this.drawPreviewOrbit(this.preview);
            this.drawSoIHighlight(this.preview.parent);
        }

        if (this.preview.kind === 'teleport') this.drawTeleportGizmo(this.preview);
        else if (this.preview.kind === 'vector') this.drawVectorGizmo(this.preview);

        this.drawHint();
        ctx.setLineDash([]);
    }

    drawHoverRing(entity) {
        const ctx = this.renderer.ctx;
        const p = this.renderer.toScreen(entity.renderX, entity.renderY);
        const r = Math.max(entity.radius * this.renderer.zoom, 6) + 6;
        ctx.save();
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255, 170, 0, 0.6)';
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 3]);
        ctx.stroke();
        ctx.restore();
    }

    drawSoIHighlight(parent) {
        if (!parent || !isFinite(parent.soi)) return;
        const ctx = this.renderer.ctx;
        const p = this.renderer.toScreen(parent.x, parent.y);
        ctx.save();
        ctx.beginPath();
        ctx.arc(p.x, p.y, parent.soi * this.renderer.zoom, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255, 170, 0, 0.35)';
        ctx.lineWidth = 1;
        ctx.setLineDash([6, 6]);
        ctx.stroke();
        ctx.restore();
    }

    drawPreviewOrbit(p) {
        const ctx = this.renderer.ctx;
        const path = generateOrbitPath(p.orbit.a, p.orbit.e, p.orbit.omega, 140);
        if (!path.length) return;

        ctx.save();
        ctx.beginPath();
        const s0 = this.renderer.toScreen(path[0].x + p.parent.x, path[0].y + p.parent.y);
        ctx.moveTo(s0.x, s0.y);
        for (let i = 1; i < path.length; i++) {
            const s = this.renderer.toScreen(path[i].x + p.parent.x, path[i].y + p.parent.y);
            ctx.lineTo(s.x, s.y);
        }
        ctx.strokeStyle = p.orbit.e >= 1 ? 'rgba(255, 60, 60, 0.9)' : 'rgba(255, 170, 0, 0.9)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 4]);
        ctx.stroke();
        ctx.restore();
    }

    drawTeleportGizmo(p) {
        const ctx = this.renderer.ctx;
        const from = this.renderer.toScreen(this.target.x, this.target.y);
        const to = this.renderer.toScreen(p.anchorWorld.x, p.anchorWorld.y);
        const parentPos = this.renderer.toScreen(p.parent.x, p.parent.y);

        ctx.save();
        // Траектория переноса
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(to.x, to.y);
        ctx.strokeStyle = 'rgba(255, 170, 0, 0.4)';
        ctx.setLineDash([3, 5]);
        ctx.lineWidth = 1;
        ctx.stroke();

        // Связь с новым родителем
        ctx.beginPath();
        ctx.moveTo(parentPos.x, parentPos.y);
        ctx.lineTo(to.x, to.y);
        ctx.strokeStyle = 'rgba(0, 255, 204, 0.35)';
        ctx.setLineDash([2, 6]);
        ctx.stroke();
        ctx.setLineDash([]);

        // Призрак тела
        ctx.beginPath();
        ctx.arc(to.x, to.y, 10, 0, Math.PI * 2);
        ctx.strokeStyle = '#ffaa00';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(to.x - 16, to.y); ctx.lineTo(to.x + 16, to.y);
        ctx.moveTo(to.x, to.y - 16); ctx.lineTo(to.x, to.y + 16);
        ctx.stroke();
        ctx.restore();
    }

    drawVectorGizmo(p) {
        const ctx = this.renderer.ctx;
        const a = this.renderer.toScreen(p.anchorWorld.x, p.anchorWorld.y);

        ctx.save();
        // Направляющие кольца: круговая и вторая космическая скорость
        ctx.setLineDash([3, 5]);
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(0, 255, 204, 0.45)';
        ctx.beginPath(); ctx.arc(a.x, a.y, REF_PIXELS, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = 'rgba(255, 60, 60, 0.45)';
        ctx.beginPath(); ctx.arc(a.x, a.y, REF_PIXELS * ESCAPE_FACTOR, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);

        ctx.font = '9px Courier New';
        ctx.textAlign = 'left';
        ctx.fillStyle = 'rgba(0, 255, 204, 0.7)';
        ctx.fillText('V-CIRC', a.x + REF_PIXELS + 4, a.y - 2);
        ctx.fillStyle = 'rgba(255, 60, 60, 0.7)';
        ctx.fillText('V-ESC', a.x + REF_PIXELS * ESCAPE_FACTOR + 4, a.y - 2);

        // Сама стрелка
        const ex = a.x + Math.cos(p.angle) * p.px;
        const ey = a.y + Math.sin(p.angle) * p.px;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(ex, ey);
        ctx.strokeStyle = p.snapped ? '#00ffcc' : '#ffaa00';
        ctx.lineWidth = 2;
        ctx.stroke();

        const head = 9;
        ctx.beginPath();
        ctx.moveTo(ex, ey);
        ctx.lineTo(ex - Math.cos(p.angle - 0.4) * head, ey - Math.sin(p.angle - 0.4) * head);
        ctx.lineTo(ex - Math.cos(p.angle + 0.4) * head, ey - Math.sin(p.angle + 0.4) * head);
        ctx.closePath();
        ctx.fillStyle = p.snapped ? '#00ffcc' : '#ffaa00';
        ctx.fill();
        ctx.restore();
    }

    drawHint() {
        const ctx = this.renderer.ctx;
        const lines = [];

        if (this.mode === 'vector' && this.preview && this.preview.valid) {
            const o = this.preview.orbit;
            const rp = o.a * (1 - o.e);
            lines.push(this.status);
            lines.push(`a=${o.a.toFixed(1)} GU  e=${o.e.toFixed(3)}  ` +
                       (o.e < 1 ? `Rp=${rp.toFixed(1)} GU` : 'ГИПЕРБОЛА — УХОД ИЗ SOI'));
        } else if (this.mode === 'teleport' && this.preview && this.preview.valid) {
            const o = this.preview.orbit;
            lines.push(this.status);
            lines.push(`a=${o.a.toFixed(1)} GU  e=${o.e.toFixed(3)}  ` +
                       `режим: ${this.velocityMode === 'circular' ? 'КРУГОВАЯ' : 'СОХР. СКОРОСТЬ'}`);
        } else if (this.status) {
            lines.push(this.status);
        } else {
            lines.push('NAV-EDIT: ЛКМ — ТЕЛЕПОРТ · SHIFT+ЛКМ — ВЕКТОР ОРБИТЫ · CTRL — СНАП 15°');
        }

        ctx.save();
        ctx.font = '11px Courier New';
        ctx.textAlign = 'left';
        const x = 15;
        let y = this.renderer.canvas.height - 52;
        for (const line of lines) {
            const w = ctx.measureText(line).width;
            ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
            ctx.fillRect(x - 5, y - 11, w + 10, 16);
            ctx.fillStyle = '#ffaa00';
            ctx.fillText(line, x, y);
            y += 17;
        }
        ctx.restore();
    }
}
