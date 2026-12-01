export function createApi({ fetcher = globalThis.fetch, onExpired = () => {} } = {}) {
  let token = '';
  return {
    setToken(value) { token = value; },
    async request(path, method = 'GET', body) {
      const response = await fetcher('/api' + path, {
        method, cache: 'no-store', headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(15000),
      });
      const result = await response.json().catch(() => ({ error: 'Unexpected server response' }));
      if (!response.ok) {
        if (response.status === 401) { token = ''; onExpired(); }
        throw new Error(result.error || 'Request failed');
      }
      return result;
    },
  };
}
