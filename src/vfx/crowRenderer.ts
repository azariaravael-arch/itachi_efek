import { VanishPhase } from '../types/vfx';

export interface SilhouettePoint {
  x: number;
  y: number;
}

interface CrowParticle {
  originX: number;
  originY: number;
  targetX: number;
  targetY: number;
  ctrlX: number;
  ctrlY: number;
  delay: number;
  scale: number;
  isForeground: boolean;
  flapSpeed: number;
  flapPhase: number;
  bankAngle: number;
  streakAlpha: number;
}

interface FeatherParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  spin: number;
  swayPhase: number;
  size: number;
  alpha: number;
  delay: number;
}

interface ShatterCell {
  col: number;
  row: number;
  threshold: number; // 0..0.62 when this body cell breaks into crows
}

const SHATTER_COLS = 20;
const SHATTER_ROWS = 12;

export class KarasuVfxEngine {
  private crows: CrowParticle[] = [];
  private feathers: FeatherParticle[] = [];
  private shatterCells: ShatterCell[] = [];

  constructor() {
    this.buildShatterGrid();
  }

  private buildShatterGrid(): void {
    this.shatterCells = [];
    for (let r = 0; r < SHATTER_ROWS; r++) {
      const ny = r / SHATTER_ROWS; // top shatters slightly earlier than bottom
      for (let c = 0; c < SHATTER_COLS; c++) {
        const nx = Math.abs(c / (SHATTER_COLS - 1) - 0.5) * 2; // outer edges shatter slightly earlier
        const base = ny * 0.22 + (1 - nx) * 0.14;
        const threshold = Math.min(0.62, Math.max(0.02, base + Math.random() * 0.28));
        this.shatterCells.push({ col: c, row: r, threshold });
      }
    }
  }

  public spawnBurst(
    width: number,
    height: number,
    silhouettePoints: SilhouettePoint[],
    crowCount = 78
  ): void {
    this.crows = [];
    this.feathers = [];
    this.buildShatterGrid();

    const pts =
      silhouettePoints.length > 0
        ? silhouettePoints
        : this.createFallbackSilhouettePoints(width, height);

    // 1. Body-sourced cel-shaded crows erupting directly from silhouette pixels
    const bodyCrowTotal = Math.max(42, Math.round(crowCount * 0.84));
    for (let i = 0; i < bodyCrowTotal; i++) {
      const pt = pts[Math.floor((i / bodyCrowTotal) * pts.length) % pts.length];
      // Fan outward & upward like Itachi's crow dispersion
      const angle = -Math.PI * 0.5 + (Math.random() - 0.5) * Math.PI * 1.65;
      const dist = Math.max(width, height) * (0.65 + Math.random() * 0.55);
      const targetX = pt.x + Math.cos(angle) * dist;
      const targetY = pt.y + Math.sin(angle) * dist - height * 0.14;
      const midX = (pt.x + targetX) * 0.5 + (Math.random() - 0.5) * width * 0.34;
      const midY = (pt.y + targetY) * 0.5 - height * (0.08 + Math.random() * 0.24);

      this.crows.push({
        originX: pt.x + (Math.random() - 0.5) * 12,
        originY: pt.y + (Math.random() - 0.5) * 12,
        targetX,
        targetY,
        ctrlX: midX,
        ctrlY: midY,
        delay: Math.random() * 0.26,
        scale: 0.52 + Math.random() * 0.78,
        isForeground: false,
        flapSpeed: 14 + Math.random() * 7.5,
        flapPhase: Math.random() * Math.PI * 2,
        bankAngle: (Math.random() - 0.5) * 0.5,
        streakAlpha: 0.2 + Math.random() * 0.2,
      });
    }

    // 2. Dramatic foreground swooping crows crossing close past the lens
    const fgTotal = Math.max(8, Math.round(crowCount * 0.16));
    for (let i = 0; i < fgTotal; i++) {
      const pt = pts[Math.floor(Math.random() * pts.length)];
      const goLeft = i % 2 === 0;
      const targetX = goLeft ? -width * 0.32 : width * 1.32;
      const targetY = height * (0.05 + Math.random() * 0.68);
      const ctrlX = pt.x + (goLeft ? -width * 0.16 : width * 0.16);
      const ctrlY = pt.y - height * (0.14 + Math.random() * 0.22);

      this.crows.push({
        originX: pt.x,
        originY: pt.y,
        targetX,
        targetY,
        ctrlX,
        ctrlY,
        delay: 0.04 + Math.random() * 0.22,
        scale: 1.55 + Math.random() * 1.35,
        isForeground: true,
        flapSpeed: 10.5 + Math.random() * 4.5,
        flapPhase: Math.random() * Math.PI * 2,
        bankAngle: goLeft ? -0.36 : 0.36,
        streakAlpha: 0.38,
      });
    }

    // 3. Drifting black feathers tumbling gently in the wake
    const featherCount = Math.max(38, Math.round(crowCount * 0.9));
    for (let i = 0; i < featherCount; i++) {
      const pt = pts[Math.floor(Math.random() * pts.length)];
      this.feathers.push({
        x: pt.x + (Math.random() - 0.5) * 24,
        y: pt.y + (Math.random() - 0.5) * 24,
        vx: (Math.random() - 0.5) * 165,
        vy: -45 + Math.random() * 120,
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 5,
        swayPhase: Math.random() * Math.PI * 2,
        size: 7 + Math.random() * 11,
        alpha: 0.88,
        delay: Math.random() * 0.24,
      });
    }
  }

  private createFallbackSilhouettePoints(width: number, height: number): SilhouettePoint[] {
    const points: SilhouettePoint[] = [];
    const cx = width * 0.5;
    const cy = height * 0.58;
    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * Math.PI * 2;
      const rx = width * 0.13 * (0.4 + Math.random() * 0.65);
      const ry = height * 0.28 * (0.35 + Math.random() * 0.65);
      points.push({
        x: cx + Math.cos(a) * rx,
        y: cy + Math.sin(a) * ry,
      });
    }
    return points;
  }

  // Organic cell-based body shatter (0 GPU readback, pure fast GPU-to-GPU blitting)
  public renderShatteringSilhouette(
    ctx: CanvasRenderingContext2D,
    fgCanvas: HTMLCanvasElement,
    width: number,
    height: number,
    phase: VanishPhase,
    progress: number
  ): void {
    const cellW = width / SHATTER_COLS;
    const cellH = height / SHATTER_ROWS;
    const shatterT = phase === 'vanishing' ? progress : 1 - progress;

    for (const cell of this.shatterCells) {
      // Cell fades rapidly over a 0.16 window around its threshold
      const alpha = Math.max(0, Math.min(1, (cell.threshold + 0.14 - shatterT) / 0.16));
      if (alpha <= 0.02) continue;

      const sx = cell.col * cellW;
      const sy = cell.row * cellH;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.drawImage(fgCanvas, sx, sy, cellW + 1, cellH + 1, sx, sy, cellW + 1, cellH + 1);
      ctx.restore();
    }
  }

  public renderEffects(
    ctx: CanvasRenderingContext2D,
    phase: VanishPhase,
    progress: number,
    elapsedSec: number
  ): void {
    if (phase === 'present') return;

    const animT =
      phase === 'vanishing'
        ? progress
        : phase === 'reappearing'
          ? 1 - progress
          : 1;

    if (phase === 'vanishing' || phase === 'reappearing') {
      this.renderFeathers(ctx, animT, elapsedSec);

      for (const crow of this.crows) {
        if (!crow.isForeground) {
          this.drawCrowAtProgress(ctx, crow, animT, elapsedSec, phase === 'reappearing');
        }
      }
      for (const crow of this.crows) {
        if (crow.isForeground) {
          this.drawCrowAtProgress(ctx, crow, animT, elapsedSec, phase === 'reappearing');
        }
      }
    }
  }

  private drawCrowAtProgress(
    ctx: CanvasRenderingContext2D,
    crow: CrowParticle,
    globalT: number,
    elapsedSec: number,
    reverse: boolean
  ): void {
    const localRaw = (globalT - crow.delay) / (1 - crow.delay);
    if (localRaw <= 0.005 || localRaw >= 0.995) return;

    const t = reverse
      ? localRaw * localRaw * (3 - 2 * localRaw)
      : 1 - Math.pow(1 - localRaw, 2.2);

    const inv = 1 - t;
    const x = inv * inv * crow.originX + 2 * inv * t * crow.ctrlX + t * t * crow.targetX;
    const y = inv * inv * crow.originY + 2 * inv * t * crow.ctrlY + t * t * crow.targetY;

    const dx = 2 * inv * (crow.ctrlX - crow.originX) + 2 * t * (crow.targetX - crow.ctrlX);
    const dy = 2 * inv * (crow.ctrlY - crow.originY) + 2 * t * (crow.targetY - crow.ctrlY);
    const moveAngle = Math.atan2(dy, dx) * 0.34 + crow.bankAngle * (1 - t);

    const fade = Math.min(1, localRaw * 6.5) * Math.min(1, (1 - localRaw) * 4.5);
    const flap = Math.sin(elapsedSec * crow.flapSpeed + crow.flapPhase);

    // Subtle dark ink flight streak
    ctx.save();
    ctx.globalAlpha = fade * crow.streakAlpha;
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = crow.isForeground ? 3.2 : 1.5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - dx * 0.048, y - dy * 0.048);
    ctx.stroke();
    ctx.restore();

    // Detailed cel-shaded crow with splayed primary wingtip feathers
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(moveAngle);
    const scale = crow.scale * (0.75 + 0.45 * Math.sin(t * Math.PI * 0.7));
    ctx.scale(scale, scale);
    ctx.globalAlpha = fade;

    const wingLift = flap * 21;
    const wingReach = 31 - Math.abs(flap) * 5.5;

    ctx.fillStyle = '#060608';
    ctx.strokeStyle = 'rgba(63, 63, 70, 0.72)';
    ctx.lineWidth = crow.isForeground ? 1.8 : 1.1;

    ctx.beginPath();
    ctx.moveTo(0, -6);
    // Left wing leading edge + splayed primary wingtip feathers
    ctx.quadraticCurveTo(-wingReach * 0.45, -14 - wingLift * 0.9, -wingReach, -5 - wingLift);
    ctx.lineTo(-wingReach * 0.84, -1 - wingLift * 0.8);
    ctx.lineTo(-wingReach * 0.94, 2 - wingLift * 0.72);
    ctx.lineTo(-wingReach * 0.74, 4 - wingLift * 0.58);
    ctx.quadraticCurveTo(-wingReach * 0.46, 7 - wingLift * 0.32, -6.5, 3);
    // Fan tail
    ctx.lineTo(-11, 17);
    ctx.lineTo(-3, 14);
    ctx.lineTo(0, 17);
    ctx.lineTo(3, 14);
    ctx.lineTo(11, 17);
    ctx.lineTo(6.5, 3);
    // Right wing trailing edge + splayed primary wingtip feathers
    ctx.quadraticCurveTo(wingReach * 0.46, 7 - wingLift * 0.32, wingReach * 0.74, 4 - wingLift * 0.58);
    ctx.lineTo(wingReach * 0.94, 2 - wingLift * 0.72);
    ctx.lineTo(wingReach * 0.84, -1 - wingLift * 0.8);
    ctx.lineTo(wingReach, -5 - wingLift);
    ctx.quadraticCurveTo(wingReach * 0.45, -14 - wingLift * 0.9, 0, -6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Sleek crow head & sharp beak
    ctx.beginPath();
    ctx.arc(0, -8.5, 4.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-2, -11.5);
    ctx.lineTo(0, -19.5);
    ctx.lineTo(2.2, -11.5);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  private renderFeathers(ctx: CanvasRenderingContext2D, animT: number, elapsedSec: number): void {
    for (const f of this.feathers) {
      const local = (animT - f.delay) / (1 - f.delay);
      if (local <= 0 || local >= 1) continue;

      const fx = f.x + f.vx * local + Math.sin(elapsedSec * 3.4 + f.swayPhase) * 18 * local;
      const fy = f.y + f.vy * local + 95 * local * local;
      const fade = Math.sin(local * Math.PI);

      ctx.save();
      ctx.translate(fx, fy);
      ctx.rotate(f.angle + f.spin * local * 2.2);
      ctx.globalAlpha = f.alpha * fade;

      ctx.fillStyle = '#08080b';
      ctx.strokeStyle = 'rgba(82, 82, 91, 0.5)';
      ctx.lineWidth = 0.9;

      ctx.beginPath();
      ctx.moveTo(-f.size, 0);
      ctx.quadraticCurveTo(0, -f.size * 0.42, f.size, 0);
      ctx.quadraticCurveTo(0, f.size * 0.28, -f.size, 0);
      ctx.fill();
      ctx.stroke();

      ctx.restore();
    }
  }
}
