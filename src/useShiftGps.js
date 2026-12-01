import { useEffect, useState } from 'react';
import { activeBreak, addFix } from './shift-route.js';

// shortcut: foreground browser GPS; continuous screen-off capture needs a native app.
export function useShiftGps(shift, saveField) {
  const [status, setStatus] = useState('');
  const shiftId = shift?.id;
  const paused = Boolean(activeBreak(shift));
  const enabled = Boolean(shift?.gps && !paused);
  useEffect(() => {
    if (!enabled) return;
    const gps = navigator.geolocation;
    if (!gps) {
      setStatus('Location is unavailable on this device.');
      return;
    }
    let watch;
    let segment;
    function stop() {
      if (watch !== undefined) gps.clearWatch(watch);
      watch = undefined;
      segment = undefined;
    }
    function update() {
      stop();
      if (document.hidden) {
        setStatus('GPS paused while the tracker is hidden.');
        return;
      }
      const currentSegment = crypto.randomUUID();
      segment = currentSegment;
      setStatus('Waiting for a GPS fix…');
      watch = gps.watchPosition(({ coords, timestamp }) => {
        if (segment !== currentSegment || document.hidden) return;
        const point = { lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy,
          at: Math.min(timestamp, Date.now()), segment: currentSegment };
        if (Date.now() - point.at > 15000) return;
        if (point.accuracy > 65) {
          setStatus('Weak GPS signal. Waiting for a better fix…');
          return;
        }
        const saved = saveField(previous => {
          const latest = previous.shifts.find(entry => entry.id === shiftId);
          if (!latest || latest.out || !latest.gps || activeBreak(latest) || point.at < Date.parse(latest.in)) return previous;
          const points = latest.points || [];
          const nextPoints = addFix(points, point);
          if (nextPoints === points) return previous;
          return { ...previous, shifts: previous.shifts.map(entry => entry.id === shiftId
            ? { ...entry, points: nextPoints } : entry) };
        }, { quiet: true });
        setStatus(saved === false ? 'GPS could not be saved in this browser.' : 'GPS recording while this page is visible.');
      }, error => {
        if (segment === currentSegment) setStatus(error.code === 1
          ? 'Location permission is off.' : 'GPS unavailable. Waiting for a location fix…');
      }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
    }
    update();
    document.addEventListener('visibilitychange', update);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', update);
    };
  }, [enabled, shiftId, saveField]);
  return paused ? 'GPS paused during break.' : enabled ? status : 'Route recording is off.';
}
