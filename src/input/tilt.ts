// Device tilt (DeviceOrientation). iOS needs a permission request from a user gesture.
export interface TiltOpts {
  onTilt(x: number, y: number): void;  // -1..1 (x = left/right, y = forward/back), relative to the pose at start/recalibrate
  range?: number;                      // degrees that map to +-1, default 30
  sensitivity?: number;
}
export interface TiltHandle { recalibrate(): void; destroy(): void }

export const tiltSupported = (): boolean => typeof DeviceOrientationEvent !== 'undefined';

/** Call from a tap handler. Resolves true when tilt can be used. */
export async function requestTiltPermission(): Promise<boolean> {
  const D = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<'granted' | 'denied'> };
  if (typeof D?.requestPermission === 'function') {
    try { return (await D.requestPermission()) === 'granted'; } catch { return false; }
  }
  return tiltSupported();
}

export function createTilt(o: TiltOpts): TiltHandle {
  let b0: number | null = null, g0 = 0;
  const range = o.range ?? 30, sens = o.sensitivity ?? 1;
  let lastB = 0, lastG = 0;
  const on = (e: DeviceOrientationEvent) => {
    if (e.beta == null || e.gamma == null) return;
    lastB = e.beta; lastG = e.gamma;
    if (b0 == null) { b0 = lastB; g0 = lastG; }
    const c = (v: number) => Math.max(-1, Math.min(1, (v / range) * sens));
    o.onTilt(c(lastG - g0), c(lastB - b0));
  };
  window.addEventListener('deviceorientation', on);
  return { recalibrate: () => { b0 = lastB; g0 = lastG; }, destroy: () => window.removeEventListener('deviceorientation', on) };
}
