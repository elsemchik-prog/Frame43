export interface MotionFrame {
  pan: number;
  velocity: number;
  moving: boolean;
}

export class VirtualCameraMotion {
  private position = 0.5;
  private velocity = 0;
  private target = 0.5;
  private filteredTarget = 0.5;
  private previousRawTarget = 0.5;
  private previousTargetTime = performance.now();
  private previousFrameTime = performance.now();
  private smoothCutUntil = 0;
  private fastAcquireUntil = 0;

  setTarget(target: number, now = performance.now(), smoothCut = false, fastAcquire = false): void {
    const clamped = Math.max(0, Math.min(1, target));
    if (smoothCut && Math.abs(clamped - this.position) >= 0.08) {
      this.smoothCutUntil = Math.max(this.smoothCutUntil, now + 900);
    }
    if (fastAcquire && !smoothCut && Math.abs(clamped - this.position) >= 0.04) {
      this.fastAcquireUntil = Math.max(this.fastAcquireUntil, now + 750);
    }
    const elapsed = Math.max(0.001, (now - this.previousTargetTime) / 1000);
    const targetSpeed = Math.abs(clamped - this.previousRawTarget) / elapsed;
    const cutoff = now < this.smoothCutUntil ? 0.48 : 0.75 + Math.min(3.5, targetSpeed * 0.22);
    const alpha = 1 - Math.exp(-2 * Math.PI * cutoff * elapsed);
    this.filteredTarget += (clamped - this.filteredTarget) * alpha;
    this.target = this.filteredTarget;
    this.previousRawTarget = clamped;
    this.previousTargetTime = now;
  }

  tick(now = performance.now()): MotionFrame {
    const elapsed = Math.min(0.05, Math.max(0.001, (now - this.previousFrameTime) / 1000));
    this.previousFrameTime = now;

    const smoothingCut = now < this.smoothCutUntil;
    const acquiringFocus = !smoothingCut && now < this.fastAcquireUntil;
    const omega = smoothingCut ? 4.1 : acquiringFocus ? 7 : 5.2;
    const desiredAcceleration = omega * omega * (this.target - this.position) - 2 * omega * this.velocity;
    const accelerationLimit = smoothingCut ? 0.48 : acquiringFocus ? 1.4 : 0.85;
    const velocityLimit = smoothingCut ? 0.16 : acquiringFocus ? 0.38 : 0.24;
    const acceleration = Math.max(-accelerationLimit, Math.min(accelerationLimit, desiredAcceleration));
    this.velocity = Math.max(-velocityLimit, Math.min(velocityLimit, this.velocity + acceleration * elapsed));
    this.position = Math.max(0, Math.min(1, this.position + this.velocity * elapsed));

    if (Math.abs(this.target - this.position) < 0.0015 && Math.abs(this.velocity) < 0.004) {
      this.position = this.target;
      this.velocity = 0;
    }

    return {
      pan: this.position,
      velocity: this.velocity,
      moving: this.velocity !== 0,
    };
  }

  jumpTo(position: number): void {
    this.position = Math.max(0, Math.min(1, position));
    this.target = this.position;
    this.filteredTarget = this.position;
    this.previousRawTarget = this.position;
    this.velocity = 0;
    this.smoothCutUntil = 0;
    this.fastAcquireUntil = 0;
    this.previousFrameTime = performance.now();
  }

  reset(): void {
    this.jumpTo(0.5);
  }
}
