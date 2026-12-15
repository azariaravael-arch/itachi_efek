import {
  FilesetResolver,
  HandLandmarker,
  ImageSegmenter,
  NormalizedLandmark,
} from '@mediapipe/tasks-vision';
import { SilhouettePoint } from '../vfx/crowRenderer';

export interface VisionFrameResult {
  hands: NormalizedLandmark[][];
  isClaspingAtChest: boolean;
  claspPoint: { x: number; y: number } | null;
  maskWidth: number;
  maskHeight: number;
  maskData: Float32Array | null;
}

const HAND_CONNECTIONS: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

export class MediaPipeVisionTracker {
  private handLandmarker: HandLandmarker | null = null;
  private imageSegmenter: ImageSegmenter | null = null;
  private initialized = false;
  private initializing = false;

  public async init(): Promise<void> {
    if (this.initialized || this.initializing) return;
    this.initializing = true;

    try {
      const vision = await FilesetResolver.forVisionTasks('/wasm');

      const [hands, segmenter] = await Promise.all([
        HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: '/models/hand_landmarker.task',
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.52,
          minHandPresenceConfidence: 0.52,
          minTrackingConfidence: 0.52,
        }).catch(() =>
          HandLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: '/models/hand_landmarker.task',
              delegate: 'CPU',
            },
            runningMode: 'VIDEO',
            numHands: 2,
            minHandDetectionConfidence: 0.52,
            minHandPresenceConfidence: 0.52,
            minTrackingConfidence: 0.52,
          })
        ),
        ImageSegmenter.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: '/models/selfie_segmenter.tflite',
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          outputCategoryMask: false,
          outputConfidenceMasks: true,
        }).catch(() =>
          ImageSegmenter.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: '/models/selfie_segmenter.tflite',
              delegate: 'CPU',
            },
            runningMode: 'VIDEO',
            outputCategoryMask: false,
            outputConfidenceMasks: true,
          })
        ),
      ]);

      this.handLandmarker = hands;
      this.imageSegmenter = segmenter;
      this.initialized = true;
    } finally {
      this.initializing = false;
    }
  }

  public isReady(): boolean {
    return this.initialized;
  }

  public detectHands(video: HTMLVideoElement, timestampMs: number): {
    hands: NormalizedLandmark[][];
    isClaspingAtChest: boolean;
    claspPoint: { x: number; y: number } | null;
  } {
    if (!this.handLandmarker) {
      return { hands: [], isClaspingAtChest: false, claspPoint: null };
    }
    try {
      const handRes = this.handLandmarker.detectForVideo(video, timestampMs);
      const hands = handRes.landmarks ?? [];
      const clasp = this.evaluateChestClasp(hands);
      return {
        hands,
        isClaspingAtChest: clasp.active,
        claspPoint: clasp.point,
      };
    } catch {
      return { hands: [], isClaspingAtChest: false, claspPoint: null };
    }
  }

  public segmentPerson(
    source: HTMLVideoElement | HTMLCanvasElement,
    timestampMs: number
  ): { maskWidth: number; maskHeight: number; maskData: Float32Array | null } {
    if (!this.imageSegmenter) {
      return { maskWidth: 0, maskHeight: 0, maskData: null };
    }
    try {
      const segRes = this.imageSegmenter.segmentForVideo(source, timestampMs);
      const confMask = segRes.confidenceMasks?.[0];
      let maskWidth = 0;
      let maskHeight = 0;
      let maskData: Float32Array | null = null;
      if (confMask) {
        maskWidth = confMask.width;
        maskHeight = confMask.height;
        maskData = new Float32Array(confMask.getAsFloat32Array());
      }
      segRes.close();
      return { maskWidth, maskHeight, maskData };
    } catch {
      return { maskWidth: 0, maskHeight: 0, maskData: null };
    }
  }

  private evaluateChestClasp(hands: NormalizedLandmark[][]): {
    active: boolean;
    point: { x: number; y: number } | null;
  } {
    if (hands.length < 2) {
      return { active: false, point: null };
    }

    const palmCenter = (lm: NormalizedLandmark[]): { x: number; y: number } => {
      const indices = [0, 5, 9, 13, 17];
      let sx = 0;
      let sy = 0;
      for (const idx of indices) {
        sx += lm[idx].x;
        sy += lm[idx].y;
      }
      return { x: sx / indices.length, y: sy / indices.length };
    };

    const p0 = palmCenter(hands[0]);
    const p1 = palmCenter(hands[1]);
    const dist = Math.hypot(p0.x - p1.x, p0.y - p1.y);
    const midX = (p0.x + p1.x) * 0.5;
    const midY = (p0.y + p1.y) * 0.5;

    const inChestZone = midX >= 0.22 && midX <= 0.78 && midY >= 0.24 && midY <= 0.92;
    const touching = dist < 0.19;

    return {
      active: inChestZone && touching,
      point: { x: midX, y: midY },
    };
  }

  public dispose(): void {
    this.handLandmarker?.close();
    this.imageSegmenter?.close();
    this.handLandmarker = null;
    this.imageSegmenter = null;
    this.initialized = false;
  }
}

export function drawHandLandmarksOverlay(
  ctx: CanvasRenderingContext2D,
  hands: NormalizedLandmark[][],
  width: number,
  height: number,
  mirrored: boolean,
  claspProgress: number,
  claspPoint: { x: number; y: number } | null
): void {
  if (hands.length === 0) return;

  ctx.save();
  for (const hand of hands) {
    ctx.strokeStyle = 'rgba(244, 244, 245, 0.32)';
    ctx.lineWidth = 1.4;
    for (const [a, b] of HAND_CONNECTIONS) {
      const pA = hand[a];
      const pB = hand[b];
      const ax = (mirrored ? 1 - pA.x : pA.x) * width;
      const ay = pA.y * height;
      const bx = (mirrored ? 1 - pB.x : pB.x) * width;
      const by = pB.y * height;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    }

    ctx.fillStyle = '#e4e4e7';
    for (let i = 0; i < hand.length; i++) {
      const p = hand[i];
      const px = (mirrored ? 1 - p.x : p.x) * width;
      const py = p.y * height;
      ctx.beginPath();
      ctx.arc(px, py, i === 9 ? 3.5 : 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (claspPoint && claspProgress > 0.02) {
    const cx = (mirrored ? 1 - claspPoint.x : claspPoint.x) * width;
    const cy = claspPoint.y * height;
    const r = 32;

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#fafafa';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, claspProgress));
    ctx.stroke();
  }

  ctx.restore();
}

// Fast zero-GPU-readback silhouette point sampling directly from Float32Array mask
export function sampleSilhouettePointsFromMask(
  maskData: Float32Array,
  maskW: number,
  maskH: number,
  stageW: number,
  stageH: number,
  mirrored: boolean,
  maxPoints = 180
): SilhouettePoint[] {
  const candidates: SilhouettePoint[] = [];
  const step = Math.max(2, Math.floor(Math.min(maskW, maskH) / 48));

  for (let y = 0; y < maskH; y += step) {
    for (let x = 0; x < maskW; x += step) {
      const conf = maskData[y * maskW + x];
      if (conf > 0.55) {
        const nx = mirrored ? 1 - x / maskW : x / maskW;
        const ny = y / maskH;
        candidates.push({
          x: nx * stageW,
          y: ny * stageH,
        });
      }
    }
  }

  if (candidates.length <= maxPoints) return candidates;
  const sampled: SilhouettePoint[] = [];
  const stride = candidates.length / maxPoints;
  for (let i = 0; i < maxPoints; i++) {
    sampled.push(candidates[Math.floor(i * stride)]);
  }
  return sampled;
}
