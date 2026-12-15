// Study tracks: the app shows one at a time (topbar switch); API calls default to the active one.
export const TRACKS = {
  ccna: { id: 'ccna', name: 'CCNA', exam: 'CCNA 200-301 · v2.0', version: 'v2.0', field: 'networking' },
  cka: { id: 'cka', name: 'CKA', exam: 'CKA · Kubernetes v1.37', version: 'v1.37', field: 'Kubernetes' },
} as const;
export type TrackId = keyof typeof TRACKS;

let active: TrackId = (localStorage.getItem('labpane.track') as TrackId) in TRACKS ? (localStorage.getItem('labpane.track') as TrackId) : 'ccna';
export const getTrack = (): TrackId => active;
export const trackInfo = (t: string = active) => TRACKS[(t in TRACKS ? t : 'ccna') as TrackId];
export function setTrack(t: string) {
  if (!(t in TRACKS) || t === active) return;
  active = t as TrackId;
  localStorage.setItem('labpane.track', t);
  window.dispatchEvent(new CustomEvent('labpane:track', { detail: t }));
}
