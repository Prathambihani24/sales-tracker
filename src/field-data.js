export const fieldStorageKey = 'unque-field-work-v1';
export const visitOutcomes = [
  'Salon closed', 'Too busy to approach', 'Decision-maker unavailable',
  'Spoke to decision-maker', 'Demo booked', 'Needs time', 'Not interested',
];

export function fieldDate(value = Date.now()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(value));
}

export function fieldTime(value) {
  return value ? new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit',
  }).format(new Date(value)) : '—';
}

export function icpCategory(profile) {
  if (!profile || ['chairs', 'rating', 'reviews'].some(key => profile[key] == null || profile[key] === '')) {
    return 'Needs profiling';
  }
  return profile.chairs >= 3 && profile.rating >= 3.5 && profile.reviews >= 100
    ? 'Qualified ICP' : 'Outside criteria';
}

export function salonKey({ name, city, area }) {
  return [name, city, area].map(value =>
    (value || '').normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' '),
  ).join('|');
}

export function googleLocationUrl(point) {
  return 'https://www.google.com/maps/search/?api=1&query=' +
    encodeURIComponent(point.lat + ',' + point.lng);
}

export function googleDirectionsUrl(salon) {
  const destination = [salon.name, salon.area, salon.city].filter(Boolean).join(', ');
  return 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(destination);
}

export function captureLocation(geolocation = globalThis.navigator?.geolocation) {
  return new Promise(resolve => {
    if (!geolocation) {
      resolve(null);
      return;
    }
    geolocation.getCurrentPosition(
      ({ coords }) => resolve({ lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy }),
      () => resolve(null),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 7000 },
    );
  });
}

export function visitStats(visits) {
  return {
    stops: new Set(visits.map(visit => visit.salonId)).size,
    conversations: visits.filter(visit =>
      visit.outcome === 'Spoke to owner' || visit.outcome === 'Demo booked',
    ).length,
    demos: visits.filter(visit => visit.outcome === 'Demo booked').length,
  };
}
