import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  Maximize2,
  Minimize2,
  RefreshCw,
  Square,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { SourceMode, VanishPhase } from '../types/vfx';
import { KarasuVfxEngine, SilhouettePoint } from '../vfx/crowRenderer';
import { DemoStudioRenderer } from '../vfx/demoScene';
import {
  MediaPipeVisionTracker,
  drawHandLandmarksOverlay,
  sampleSilhouettePointsFromMask,
} from '../vision/mediapipeTracker';
import { soundEngine } from '../utils/soundEngine';

const STAGE_WIDTH = 1280;
const STAGE_HEIGHT = 720;
const EFFECT_DURATION_SEC = 1.65;
const CROW_COUNT = 78;

interface StudioStageProps {
  sourceMode: SourceMode;
  onSourceModeChange: (mode: SourceMode) => void;
}

export const StudioStage: React.FC<StudioStageProps> = ({ sourceMode, onSourceModeChange }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  // Pre-allocated offscreen canvases (zero per-frame allocations)
  const rawFrameCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgPlateCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const maskCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const smallMaskCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const smallMaskImgRef = useRef<ImageData | null>(null);
  const tempBgCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const crowEngineRef = useRef<KarasuVfxEngine>(new KarasuVfxEngine());
  const demoRendererRef = useRef<DemoStudioRenderer>(new DemoStudioRenderer());
  const trackerRef = useRef<MediaPipeVisionTracker>(new MediaPipeVisionTracker());

  const [phase, setPhase] = useState<VanishPhase>('present');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [captureCountdown, setCaptureCountdown] = useState<number | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Mutable animation & vision cache refs
  const phaseRef = useRef<VanishPhase>('present');
  const sourceModeRef = useRef<SourceMode>(sourceMode);
  const soundEnabledRef = useRef<boolean>(soundEnabled);
  const cameraActiveRef = useRef<boolean>(false);
  const phaseStartTimeRef = useRef<number>(0);
  const hasCleanBgRef = useRef<boolean>(false);
  const bgInitializedRef = useRef<boolean>(false);
  const claspAccumulatorRef = useRef<number>(0);
  const gestureCooldownUntilRef = useRef<number>(0);
  const lastSilhouettePointsRef = useRef<SilhouettePoint[]>([]);
  const demoClaspPreviewUntilRef = useRef<number>(0);
  const captureNowFlagRef = useRef<boolean>(false);

  // Throttled vision caches
  const lastHandTimeRef = useRef<number>(0);
  const lastSegTimeRef = useRef<number>(0);
  const cachedHandsRef = useRef<ReturnType<MediaPipeVisionTracker['detectHands']>>({
    hands: [],
    isClaspingAtChest: false,
    claspPoint: null,
  });
  const cachedMaskRef = useRef<{ width: number; height: number; data: Float32Array | null }>({
    width: 0,
    height: 0,
    data: null,
  });

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const countdownTimerRef = useRef<number | null>(null);

  useEffect(() => {
    sourceModeRef.current = sourceMode;
  }, [sourceMode]);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    const makeCanvas = (w = STAGE_WIDTH, h = STAGE_HEIGHT) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    };
    rawFrameCanvasRef.current = makeCanvas();
    bgPlateCanvasRef.current = makeCanvas();
    fgCanvasRef.current = makeCanvas();
    maskCanvasRef.current = makeCanvas();
    smallMaskCanvasRef.current = makeCanvas(256, 256);
    tempBgCanvasRef.current = makeCanvas();
  }, []);

  const updateMaskCanvases = useCallback(
    (maskData: Float32Array, mw: number, mh: number, dx: number, dy: number, dw: number, dh: number) => {
      const smallCanvas = smallMaskCanvasRef.current;
      const maskCanvas = maskCanvasRef.current;
      if (!smallCanvas || !maskCanvas) return;

      if (smallCanvas.width !== mw || smallCanvas.height !== mh) {
        smallCanvas.width = mw;
        smallCanvas.height = mh;
        smallMaskImgRef.current = null;
      }

      const smCtx = smallCanvas.getContext('2d');
      const maskCtx = maskCanvas.getContext('2d');
      if (!smCtx || !maskCtx) return;

      if (!smallMaskImgRef.current) {
        smallMaskImgRef.current = smCtx.createImageData(mw, mh);
      }

      const imgData = smallMaskImgRef.current;
      const d = imgData.data;
      for (let i = 0; i < maskData.length; i++) {
        const alpha = Math.max(0, Math.min(1, (maskData[i] - 0.28) / 0.36));
        const p = i * 4;
        d[p] = 255;
        d[p + 1] = 255;
        d[p + 2] = 255;
        d[p + 3] = (alpha * 255) | 0;
      }
      smCtx.putImageData(imgData, 0, 0);

      // Hardware bilinear upscaling provides clean smooth edges with zero CSS blur lag
      maskCtx.clearRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);
      maskCtx.save();
      maskCtx.imageSmoothingEnabled = true;
      maskCtx.imageSmoothingQuality = 'high';
      maskCtx.translate(STAGE_WIDTH, 0);
      maskCtx.scale(-1, 1);
      maskCtx.drawImage(smallCanvas, dx, dy, dw, dh);
      maskCtx.restore();
    },
    []
  );

  const triggerVanish = useCallback(() => {
    if (phaseRef.current === 'vanishing' || phaseRef.current === 'vanished') return;

    if (sourceModeRef.current === 'webcam' && cachedMaskRef.current.data) {
      const { data, width, height } = cachedMaskRef.current;
      const pts = sampleSilhouettePointsFromMask(data, width, height, STAGE_WIDTH, STAGE_HEIGHT, true, 180);
      if (pts.length > 0) {
        lastSilhouettePointsRef.current = pts;
      }
    } else if (sourceModeRef.current === 'demo') {
      // Sample center presenter area cleanly
      const pts: SilhouettePoint[] = [];
      for (let i = 0; i < 120; i++) {
        pts.push({
          x: STAGE_WIDTH * 0.5 + (Math.random() - 0.5) * STAGE_WIDTH * 0.24,
          y: STAGE_HEIGHT * (0.28 + Math.random() * 0.65),
        });
      }
      lastSilhouettePointsRef.current = pts;
    }

    crowEngineRef.current.spawnBurst(
      STAGE_WIDTH,
      STAGE_HEIGHT,
      lastSilhouettePointsRef.current,
      CROW_COUNT
    );

    if (soundEnabledRef.current) {
      soundEngine.playCrowVanish();
    }

    phaseStartTimeRef.current = performance.now();
    phaseRef.current = 'vanishing';
    setPhase('vanishing');
  }, []);

  const triggerReappear = useCallback(() => {
    if (phaseRef.current === 'reappearing' || phaseRef.current === 'present') return;

    crowEngineRef.current.spawnBurst(
      STAGE_WIDTH,
      STAGE_HEIGHT,
      lastSilhouettePointsRef.current,
      CROW_COUNT
    );

    if (soundEnabledRef.current) {
      soundEngine.playReappear();
    }

    phaseStartTimeRef.current = performance.now();
    phaseRef.current = 'reappearing';
    setPhase('reappearing');
  }, []);

  const startBackgroundCapture = useCallback(() => {
    if (sourceModeRef.current === 'demo') return;
    if (countdownTimerRef.current) {
      window.clearInterval(countdownTimerRef.current);
    }

    let remaining = 3;
    setCaptureCountdown(remaining);

    countdownTimerRef.current = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        if (countdownTimerRef.current) {
          window.clearInterval(countdownTimerRef.current);
          countdownTimerRef.current = null;
        }
        captureNowFlagRef.current = true;
        setCaptureCountdown(null);
      } else {
        setCaptureCountdown(remaining);
      }
    }, 1000);
  }, []);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    setIsRecording(false);
  }, []);

  const toggleRecording = useCallback(() => {
    if (isRecording) {
      stopRecording();
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;

    try {
      const stream = canvas.captureStream(30);
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm';
      const recorder = new MediaRecorder(stream, { mimeType });

      recordedChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(recordedChunksRef.current, { type: mimeType });
        setRecordedUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return URL.createObjectURL(blob);
        });
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setRecordSeconds(0);
      setIsRecording(true);
      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      // Ignore if unsupported
    }
  }, [isRecording, stopRecording]);

  // Keyboard shortcuts: V (vanish), R (reappear), B (capture background)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const k = e.key.toLowerCase();
      if (k === 'v') {
        if (sourceModeRef.current === 'demo') {
          demoClaspPreviewUntilRef.current = performance.now() + 240;
          window.setTimeout(triggerVanish, 160);
        } else {
          triggerVanish();
        }
      } else if (k === 'r') {
        triggerReappear();
      } else if (k === 'b') {
        startBackgroundCapture();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [startBackgroundCapture, triggerReappear, triggerVanish]);

  // Webcam + MediaPipe init
  useEffect(() => {
    let cancelled = false;
    let activeStream: MediaStream | null = null;

    const startWebcam = async () => {
      if (sourceMode !== 'webcam') {
        cameraActiveRef.current = false;
        setCameraActive(false);
        setCameraError(null);
        return;
      }

      hasCleanBgRef.current = false;
      bgInitializedRef.current = false;
      cachedMaskRef.current = { width: 0, height: 0, data: null };
      setCameraError(null);

      if (!trackerRef.current.isReady()) {
        trackerRef.current.init().catch(() => {
          // Fallback to manual controls if WASM fails
        });
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        activeStream = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          if (!cancelled) {
            cameraActiveRef.current = true;
            setCameraActive(true);
            setCameraError(null);
          }
        }
      } catch {
        if (!cancelled) {
          cameraActiveRef.current = false;
          setCameraActive(false);
          setCameraError('Kamera tidak tersedia atau izin ditolak.');
        }
      }
    };

    void startWebcam();

    return () => {
      cancelled = true;
      if (activeStream) activeStream.getTracks().forEach((t) => t.stop());
      if (videoRef.current) videoRef.current.srcObject = null;
    };
  }, [sourceMode]);

  // Buttery 60fps Canvas Render Loop (throttled MediaPipe inference + zero GPU readbacks)
  useEffect(() => {
    let rafId = 0;
    let lastFrameTime = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastFrameTime) / 1000);
      lastFrameTime = now;
      const elapsedSec = now / 1000;

      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      const rawCanvas = rawFrameCanvasRef.current;
      const bgCanvas = bgPlateCanvasRef.current;
      const fgCanvas = fgCanvasRef.current;
      const maskCanvas = maskCanvasRef.current;
      const tempBgCanvas = tempBgCanvasRef.current;

      if (!canvas || !ctx || !rawCanvas || !bgCanvas || !fgCanvas || !maskCanvas || !tempBgCanvas) {
        rafId = requestAnimationFrame(tick);
        return;
      }

      const curPhase = phaseRef.current;
      const curMode = sourceModeRef.current;

      let progress = 0;
      if (curPhase === 'vanishing' || curPhase === 'reappearing') {
        const durMs = EFFECT_DURATION_SEC * 1000;
        progress = Math.min(1, (now - phaseStartTimeRef.current) / durMs);
        if (progress >= 1) {
          const nextPhase: VanishPhase = curPhase === 'vanishing' ? 'vanished' : 'present';
          phaseRef.current = nextPhase;
          setPhase(nextPhase);
        }
      }

      if (curMode === 'demo') {
        const demoBg = demoRendererRef.current.getBackgroundCanvas(STAGE_WIDTH, STAGE_HEIGHT);
        bgCanvas.getContext('2d')?.drawImage(demoBg, 0, 0);

        const isClaspedPose = now < demoClaspPreviewUntilRef.current || curPhase === 'vanishing';
        const demoFg = demoRendererRef.current.renderPersonMaskLayer(
          STAGE_WIDTH,
          STAGE_HEIGHT,
          elapsedSec,
          isClaspedPose
        );
        const fgCtx = fgCanvas.getContext('2d');
        if (fgCtx) {
          fgCtx.clearRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);
          fgCtx.drawImage(demoFg, 0, 0);
        }

        ctx.clearRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);
        ctx.drawImage(bgCanvas, 0, 0);

        if (curPhase === 'present') {
          ctx.drawImage(fgCanvas, 0, 0);
        } else if (curPhase === 'vanishing' || curPhase === 'reappearing') {
          crowEngineRef.current.renderShatteringSilhouette(
            ctx,
            fgCanvas,
            STAGE_WIDTH,
            STAGE_HEIGHT,
            curPhase,
            progress
          );
        }

        crowEngineRef.current.renderEffects(ctx, curPhase, progress, elapsedSec);
      } else {
        // WEBCAM MODE (Optimized for zero face lag)
        const video = videoRef.current;
        const rawCtx = rawCanvas.getContext('2d');
        const bgCtx = bgCanvas.getContext('2d');
        const fgCtx = fgCanvas.getContext('2d');
        const tbCtx = tempBgCanvas.getContext('2d');

        if (!cameraActiveRef.current || !video || video.readyState < 2 || !rawCtx || !bgCtx || !fgCtx || !tbCtx) {
          ctx.fillStyle = '#09090b';
          ctx.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);
          rafId = requestAnimationFrame(tick);
          return;
        }

        // Draw mirrored camera frame onto rawCanvas at full 60fps
        const vw = video.videoWidth || STAGE_WIDTH;
        const vh = video.videoHeight || STAGE_HEIGHT;
        const scale = Math.max(STAGE_WIDTH / vw, STAGE_HEIGHT / vh);
        const dw = vw * scale;
        const dh = vh * scale;
        const dx = (STAGE_WIDTH - dw) / 2;
        const dy = (STAGE_HEIGHT - dh) / 2;

        rawCtx.save();
        rawCtx.translate(STAGE_WIDTH, 0);
        rawCtx.scale(-1, 1);
        rawCtx.drawImage(video, dx, dy, dw, dh);
        rawCtx.restore();

        if (!bgInitializedRef.current) {
          bgCtx.drawImage(rawCanvas, 0, 0);
          bgInitializedRef.current = true;
        }

        if (captureNowFlagRef.current) {
          bgCtx.drawImage(rawCanvas, 0, 0);
          captureNowFlagRef.current = false;
          hasCleanBgRef.current = true;
        }

        const ready = trackerRef.current.isReady();

        // 1. Throttled Hand Landmarker (~18 Hz = every 55ms)
        if (ready && now - lastHandTimeRef.current >= 55) {
          lastHandTimeRef.current = now;
          cachedHandsRef.current = trackerRef.current.detectHands(video, now);
        }

        // 2. Throttled Image Segmenter:
        //    - Every 45ms during transition so the shattering body stays crisp
        //    - Every 150ms when present to quietly learn background & ready silhouette points
        //    - Paused when vanished (0% wasted CPU!)
        const segInterval = curPhase === 'vanishing' || curPhase === 'reappearing' ? 45 : 150;
        if (ready && curPhase !== 'vanished' && now - lastSegTimeRef.current >= segInterval) {
          lastSegTimeRef.current = now;
          const seg = trackerRef.current.segmentPerson(video, now);
          if (seg.maskData && seg.maskWidth > 0 && seg.maskHeight > 0) {
            cachedMaskRef.current = {
              width: seg.maskWidth,
              height: seg.maskHeight,
              data: seg.maskData,
            };
            updateMaskCanvases(seg.maskData, seg.maskWidth, seg.maskHeight, dx, dy, dw, dh);

            // Softly update clean room background plate while present (if not manually locked)
            if (!hasCleanBgRef.current && curPhase === 'present') {
              tbCtx.clearRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);
              tbCtx.globalCompositeOperation = 'source-over';
              tbCtx.drawImage(rawCanvas, 0, 0);
              tbCtx.globalCompositeOperation = 'destination-out';
              tbCtx.drawImage(maskCanvas, 0, 0);

              bgCtx.save();
              bgCtx.globalAlpha = 0.14;
              bgCtx.drawImage(tempBgCanvas, 0, 0);
              bgCtx.restore();
            }
          }
        }

        // Gesture hold-to-trigger evaluation every frame using latest hand result
        const handState = cachedHandsRef.current;
        if (now > gestureCooldownUntilRef.current) {
          if (handState.isClaspingAtChest) {
            claspAccumulatorRef.current = Math.min(1, claspAccumulatorRef.current + dt / 0.3);
            if (claspAccumulatorRef.current >= 1) {
              claspAccumulatorRef.current = 0;
              gestureCooldownUntilRef.current = now + 1500;
              if (phaseRef.current === 'present') {
                triggerVanish();
              } else if (phaseRef.current === 'vanished') {
                triggerReappear();
              }
            }
          } else {
            claspAccumulatorRef.current = Math.max(0, claspAccumulatorRef.current - dt * 2.5);
          }
        } else {
          claspAccumulatorRef.current = 0;
        }

        // Compose Output Canvas
        ctx.clearRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);

        if (curPhase === 'present') {
          // ZERO-LAG DIRECT DRAW: Your live camera face renders straight at full native 60fps!
          ctx.drawImage(rawCanvas, 0, 0);
        } else if (curPhase === 'vanished') {
          // Clean empty room background
          ctx.drawImage(bgCanvas, 0, 0);
        } else {
          // During Vanish / Reappear transition: draw empty room + shattering silhouette
          ctx.drawImage(bgCanvas, 0, 0);

          if (cachedMaskRef.current.data) {
            fgCtx.clearRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);
            fgCtx.globalCompositeOperation = 'source-over';
            fgCtx.drawImage(rawCanvas, 0, 0);
            fgCtx.globalCompositeOperation = 'destination-in';
            fgCtx.drawImage(maskCanvas, 0, 0);
            fgCtx.globalCompositeOperation = 'source-over';

            crowEngineRef.current.renderShatteringSilhouette(
              ctx,
              fgCanvas,
              STAGE_WIDTH,
              STAGE_HEIGHT,
              curPhase,
              progress
            );
          } else {
            // Quick graceful fade fallback if model not ready yet
            const alpha = curPhase === 'vanishing' ? Math.max(0, 1 - progress * 2) : progress;
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.drawImage(rawCanvas, 0, 0);
            ctx.restore();
          }
        }

        // Flapping cel-shaded crows & feathers
        crowEngineRef.current.renderEffects(ctx, curPhase, progress, elapsedSec);

        // Subtle clasp progress ring when bringing hands together
        if (claspAccumulatorRef.current > 0.04) {
          drawHandLandmarksOverlay(
            ctx,
            handState.hands,
            STAGE_WIDTH,
            STAGE_HEIGHT,
            true,
            claspAccumulatorRef.current,
            handState.claspPoint
          );
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [triggerReappear, triggerVanish, updateMaskCanvases]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void containerRef.current.requestFullscreen();
    }
  };

  const formatTimer = (sec: number) => {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

  return (
    <div
      ref={containerRef}
      className="relative w-full aspect-video bg-zinc-950 rounded-xl overflow-hidden border border-zinc-800 shadow-2xl select-none"
    >
      <video ref={videoRef} playsInline muted className="hidden" />
      <canvas
        ref={canvasRef}
        width={STAGE_WIDTH}
        height={STAGE_HEIGHT}
        className="w-full h-full object-cover block"
      />

      {/* Standby / camera error overlay */}
      {sourceMode === 'webcam' && !cameraActive && (
        <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-zinc-950/90">
          <Camera className="w-8 h-8 text-zinc-200 mb-3" />
          <p className="text-sm text-zinc-300 mb-4">
            {cameraError ?? 'Mengaktifkan kamera...'}
          </p>
          <button
            type="button"
            onClick={() => onSourceModeChange('demo')}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Buka Mode Demo
          </button>
        </div>
      )}

      {/* 3-Second Room Capture Countdown */}
      {captureCountdown !== null && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/50">
          <div className="text-7xl font-bold font-mono-tabular text-white">
            {captureCountdown}
          </div>
        </div>
      )}

      {/* Active Recording Timer */}
      {isRecording && (
        <div className="absolute top-4 left-4 flex items-center gap-2 px-3 py-1.5 rounded-lg bg-black/75 border border-zinc-700 text-xs font-mono-tabular text-zinc-100">
          <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
          <span>REC {formatTimer(recordSeconds)}</span>
        </div>
      )}

      {/* Minimal Bottom Effect Dock */}
      <div className="absolute inset-x-0 bottom-0 px-4 py-3.5 bg-gradient-to-t from-black/85 via-black/45 to-transparent flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onSourceModeChange(sourceMode === 'webcam' ? 'demo' : 'webcam')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-700 text-zinc-100 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5 text-zinc-300" />
            <span>{sourceMode === 'webcam' ? 'Kamera' : 'Demo'}</span>
          </button>

          {phase === 'present' || phase === 'reappearing' ? (
            <button
              type="button"
              onClick={() => {
                if (sourceMode === 'demo') {
                  demoClaspPreviewUntilRef.current = performance.now() + 240;
                  window.setTimeout(triggerVanish, 160);
                } else {
                  triggerVanish();
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <EyeOff className="w-3.5 h-3.5" />
              <span>Gagak (V)</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={triggerReappear}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Kembali (R)</span>
            </button>
          )}

          {sourceMode === 'webcam' && (
            <button
              type="button"
              onClick={startBackgroundCapture}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Latar (B)</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSoundEnabled((s) => !s)}
            aria-label={soundEnabled ? 'Matikan Suara' : 'Nyalakan Suara'}
            className="p-2 rounded-lg bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 transition-colors cursor-pointer"
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 text-zinc-500" />}
          </button>

          <button
            type="button"
            onClick={toggleRecording}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isRecording
                ? 'bg-red-600 text-white'
                : 'bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-700 text-zinc-200'
            }`}
          >
            {isRecording ? <Square className="w-3.5 h-3.5" /> : <Video className="w-3.5 h-3.5" />}
            <span>{isRecording ? 'Stop' : 'Rekam'}</span>
          </button>

          {recordedUrl && !isRecording && (
            <a
              href={recordedUrl}
              download="karasu-bunshin.webm"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Unduh Video</span>
            </a>
          )}

          <a
            href="/python/karasu_cam.py"
            download="karasu_cam.py"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <FileCode2 className="w-3.5 h-3.5" />
            <span>Unduh Python (.py)</span>
          </a>

          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label={isFullscreen ? 'Keluar Layar Penuh' : 'Layar Penuh'}
            className="p-2 rounded-lg bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 transition-colors cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </div>
  );
};
