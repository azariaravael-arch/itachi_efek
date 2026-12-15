// Renders a clean virtual studio room + animated presenter silhouette for Demo Mode

export class DemoStudioRenderer {
  private bgCanvas: HTMLCanvasElement;
  private personCanvas: HTMLCanvasElement;
  private width = 0;
  private height = 0;

  constructor() {
    this.bgCanvas = document.createElement('canvas');
    this.personCanvas = document.createElement('canvas');
  }

  private ensureSize(width: number, height: number): void {
    if (this.width === width && this.height === height) return;
    this.width = width;
    this.height = height;
    this.bgCanvas.width = width;
    this.bgCanvas.height = height;
    this.personCanvas.width = width;
    this.personCanvas.height = height;
    this.drawRoomBackground();
  }

  private drawRoomBackground(): void {
    const ctx = this.bgCanvas.getContext('2d');
    if (!ctx) return;
    const w = this.width;
    const h = this.height;

    const wallGrad = ctx.createLinearGradient(0, 0, 0, h);
    wallGrad.addColorStop(0, '#1e2028');
    wallGrad.addColorStop(0.68, '#171920');
    wallGrad.addColorStop(1, '#101116');
    ctx.fillStyle = wallGrad;
    ctx.fillRect(0, 0, w, h);

    const beamGrad = ctx.createLinearGradient(0, 0, w * 0.65, h * 0.75);
    beamGrad.addColorStop(0, 'rgba(248, 250, 252, 0.09)');
    beamGrad.addColorStop(0.5, 'rgba(226, 232, 240, 0.03)');
    beamGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = beamGrad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(w * 0.55, 0);
    ctx.lineTo(w * 0.85, h);
    ctx.lineTo(w * 0.1, h);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#242731';
    ctx.fillRect(w * 0.06, h * 0.22, w * 0.2, h * 0.56);
    ctx.fillStyle = '#14161c';
    ctx.fillRect(w * 0.075, h * 0.24, w * 0.17, h * 0.15);
    ctx.fillRect(w * 0.075, h * 0.42, w * 0.17, h * 0.15);
    ctx.fillRect(w * 0.075, h * 0.6, w * 0.17, h * 0.15);

    const bookColors = ['#3f3f46', '#52525b', '#7f1d1d', '#334155', '#27272a'];
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = bookColors[i % bookColors.length];
      ctx.fillRect(w * (0.085 + i * 0.022), h * 0.27, w * 0.017, h * 0.12);
    }

    ctx.fillStyle = '#27272a';
    ctx.fillRect(w * 0.74, h * 0.16, w * 0.16, h * 0.26);
    ctx.fillStyle = '#18181b';
    ctx.fillRect(w * 0.752, h * 0.178, w * 0.136, h * 0.224);

    ctx.fillStyle = '#18181b';
    ctx.fillRect(0, h * 0.82, w, h * 0.18);
    ctx.fillStyle = '#27272a';
    ctx.fillRect(0, h * 0.82, w, 3);

    ctx.fillStyle = '#111216';
    ctx.beginPath();
    ctx.roundRect(w * 0.42, h * 0.48, w * 0.16, h * 0.34, 24);
    ctx.fill();
  }

  public getBackgroundCanvas(width: number, height: number): HTMLCanvasElement {
    this.ensureSize(width, height);
    return this.bgCanvas;
  }

  public renderPersonMaskLayer(
    width: number,
    height: number,
    timeSec: number,
    handsClasped: boolean
  ): HTMLCanvasElement {
    this.ensureSize(width, height);
    const ctx = this.personCanvas.getContext('2d');
    if (!ctx) return this.personCanvas;

    const breathe = Math.sin(timeSec * 2.1) * 3.5;
    const sway = Math.sin(timeSec * 1.15) * 4;
    const cx = width * 0.5 + sway;
    const cy = height * 0.52 + breathe;

    ctx.clearRect(0, 0, width, height);
    ctx.save();

    ctx.fillStyle = '#111217';
    ctx.beginPath();
    ctx.moveTo(cx - width * 0.145, height);
    ctx.quadraticCurveTo(cx - width * 0.155, cy + height * 0.05, cx - width * 0.065, cy - height * 0.03);
    ctx.lineTo(cx + width * 0.065, cy - height * 0.03);
    ctx.quadraticCurveTo(cx + width * 0.155, cy + height * 0.05, cx + width * 0.145, height);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#d4a38b';
    ctx.fillRect(cx - width * 0.024, cy - height * 0.11, width * 0.048, height * 0.085);

    ctx.fillStyle = '#dfb29b';
    ctx.beginPath();
    ctx.ellipse(cx, cy - height * 0.18, width * 0.052, height * 0.105, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#09090d';
    ctx.beginPath();
    ctx.ellipse(cx, cy - height * 0.23, width * 0.058, height * 0.075, 0, Math.PI * 0.9, Math.PI * 2.1);
    ctx.fill();
    ctx.fillRect(cx - width * 0.055, cy - height * 0.22, width * 0.015, height * 0.12);
    ctx.fillRect(cx + width * 0.04, cy - height * 0.22, width * 0.015, height * 0.12);

    ctx.fillStyle = '#18181b';
    ctx.beginPath();
    ctx.ellipse(cx - width * 0.02, cy - height * 0.185, 4.5, 2.5, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + width * 0.02, cy - height * 0.185, 4.5, 2.5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#6b4235';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 10, cy - height * 0.132);
    ctx.quadraticCurveTo(cx, cy - height * 0.13, cx + 10, cy - height * 0.132);
    ctx.stroke();

    if (handsClasped) {
      ctx.strokeStyle = '#14151b';
      ctx.lineWidth = width * 0.036;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - width * 0.115, cy + height * 0.16);
      ctx.lineTo(cx - width * 0.018, cy + height * 0.11);
      ctx.moveTo(cx + width * 0.115, cy + height * 0.16);
      ctx.lineTo(cx + width * 0.018, cy + height * 0.11);
      ctx.stroke();

      ctx.fillStyle = '#dfb29b';
      ctx.beginPath();
      ctx.roundRect(cx - width * 0.022, cy + height * 0.06, width * 0.044, height * 0.095, 8);
      ctx.fill();
    }

    ctx.restore();
    return this.personCanvas;
  }
}
