'use client';

const eventName = 'forqan:school-data-updated';
const storageKey = 'forqan-school-data-updated';

export function announceSchoolDataUpdated() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(eventName));
  try { window.localStorage.setItem(storageKey, String(Date.now())); } catch { /* storage may be unavailable */ }
}

export function subscribeSchoolDataUpdated(callback: () => void) {
  if (typeof window === 'undefined') return () => {};
  const onUpdate = () => callback();
  const onStorage = (event: StorageEvent) => { if (event.key === storageKey) callback(); };
  window.addEventListener(eventName, onUpdate);
  window.addEventListener('storage', onStorage);
  return () => { window.removeEventListener(eventName, onUpdate); window.removeEventListener('storage', onStorage); };
}
