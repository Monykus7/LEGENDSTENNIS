import { registerSW } from 'virtual:pwa-register';

// New versions no longer reload the app by themselves (that wiped half-filled forms).
// Instead the app shows a "new version ready" banner and updates when the user taps Refresh.
let update: ((reload?: boolean) => Promise<void>) | null = null;
const listeners = new Set<() => void>();
let ready = false;

export function startPwa() {
  update = registerSW({
    immediate: true,
    onNeedRefresh() { ready = true; listeners.forEach(l => l()); },
  });
}
export const updateReady = () => ready;
export function onUpdateReady(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
export function applyUpdate() { void update?.(true); }
