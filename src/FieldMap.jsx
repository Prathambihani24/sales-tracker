import React, { useEffect, useMemo, useRef, useState } from 'react';

const key = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
const mapId = import.meta.env.VITE_GOOGLE_MAPS_MAP_ID || 'DEMO_MAP_ID';
let mapsRequest;
const emptyPaths = [];

function loadGoogleMaps() {
  if (window.google?.maps?.importLibrary) return Promise.resolve();
  if (mapsRequest) return mapsRequest;
  mapsRequest = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const callback = 'unqueFieldMapReady';
    const previousAuthFailure = window.gm_authFailure;
    function cleanup() {
      clearTimeout(timeout);
      delete window[callback];
      window.gm_authFailure = previousAuthFailure;
    }
    function fail() {
      cleanup();
      script.remove();
      reject(new Error('Unable to load Google Maps'));
    }
    const timeout = window.setTimeout(fail, 12000);
    window[callback] = () => {
      clearTimeout(timeout);
      delete window[callback];
      resolve();
    };
    // Keep listening for Google's asynchronous key and domain validation.
    window.gm_authFailure = () => {
      previousAuthFailure?.();
      window.dispatchEvent(new Event('unque-map-auth-error'));
      fail();
    };
    const query = new URLSearchParams({ key, loading: 'async', callback, v: 'weekly' });
    script.src = 'https://maps.googleapis.com/maps/api/js?' + query;
    script.async = true;
    script.onerror = fail;
    document.head.append(script);
  });
  return mapsRequest;
}

export default function FieldMap({ visits, paths = emptyPaths, onSelect }) {
  const container = useRef(null);
  const [engine, setEngine] = useState(null);
  const [error, setError] = useState(false);
  const points = useMemo(() => visits.filter(visit => visit.point), [visits]);
  const coordinates = useMemo(() => [...points.map(visit => visit.point), ...paths.flat()], [points, paths]);

  useEffect(() => {
    if (!key) return;
    let active = true;
    const onError = () => { if (active) setError(true); };
    window.addEventListener('unque-map-auth-error', onError);
    loadGoogleMaps().then(async () => {
      const [maps, markers] = await Promise.all([
        window.google.maps.importLibrary('maps'),
        window.google.maps.importLibrary('marker'),
      ]);
      if (active) setEngine({
        map: new maps.Map(container.current, {
          mapId, center: { lat: 18.52, lng: 73.86 }, zoom: 12,
          streetViewControl: false, mapTypeControl: false, fullscreenControl: false,
        }),
        maps,
        markers,
      });
    }).catch(onError);
    return () => {
      active = false;
      window.removeEventListener('unque-map-auth-error', onError);
    };
  }, []);

  useEffect(() => {
    if (!engine || error || !coordinates.length) return;
    const { map, maps, markers } = engine;
    let visitNumber = 0;
    const pins = points.map(visit => {
      const badge = new markers.PinElement({
        glyphText: visit.planned ? '+' : String(++visitNumber), background: visit.planned ? '#087562' : '#153d39',
        borderColor: '#064d40', glyphColor: '#fff',
      });
      const pin = new markers.AdvancedMarkerElement({
        map, position: visit.point, title: visit.name, gmpClickable: true,
      });
      pin.append(badge);
      const select = () => onSelect(visit.id);
      pin.addEventListener('gmp-click', select);
      return { pin, select };
    });
    const lines = paths.filter(path => path.length > 1).map(path =>
      new maps.Polyline({ map, path, strokeColor: '#087562', strokeOpacity: 0.85, strokeWeight: 3 }));
    const latest = paths.at(-1)?.at(-1);
    const lastPin = latest && new markers.AdvancedMarkerElement({
      map, position: latest, title: 'Last recorded GPS fix',
    });
    if (coordinates.length === 1) {
      map.setCenter(coordinates[0]);
      map.setZoom(15);
    } else {
      const bounds = new window.google.maps.LatLngBounds();
      coordinates.forEach(point => bounds.extend(point));
      if (bounds.getNorthEast().equals(bounds.getSouthWest())) {
        map.setCenter(coordinates[0]);
        map.setZoom(15);
      } else {
        map.fitBounds(bounds, 48);
      }
    }
    return () => {
      lines.forEach(line => line.setMap(null));
      if (lastPin) lastPin.map = null;
      pins.forEach(({ pin, select }) => {
        pin.removeEventListener('gmp-click', select);
        pin.map = null;
      });
    };
  }, [engine, error, points, paths, coordinates, onSelect]);

  return <div className="field-map">
    {key && <div ref={container} className="field-map-canvas" aria-label="Map of recorded salon check-ins" />}
    {(!key || error || !coordinates.length || !engine) && <div className="field-map-message" role="status">
      {!key ? 'Google Maps key required' : error ? 'Google Maps unavailable' : !engine ? 'Loading map…' : 'No locations recorded yet'}
      <small>{!key || error ? 'Google Maps links are still available.' : 'Pins appear after a location is recorded.'}</small>
    </div>}
  </div>;
}
