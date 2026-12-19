const endpoint = `${import.meta.env.BASE_URL}api/workspace`;
const keepaliveLimit = 60 * 1024;
const timeout = 10_000;

export async function loadWorkspace() {
  const response = await fetch(endpoint, { signal: AbortSignal.timeout(timeout) });
  if (!response.ok) throw new Error('Could not load the saved workspace.');
  return response.json();
}

export function autosaveWorkspace(generation, { onError, onSaved }) {
  let pending;
  let active = false;
  let conflict = false;
  let revision = 0;

  async function save() {
    if (active || conflict || !pending) return;
    active = true;
    try {
      while (pending) {
        const snapshot = pending;
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: snapshot,
          keepalive: new Blob([snapshot]).size <= keepaliveLimit,
          signal: AbortSignal.timeout(timeout),
        });
        if (response.status === 409) {
          conflict = true;
          onError({ conflict: true });
          return;
        }
        if (response.status === 413) {
          onError({ tooLarge: true });
          return;
        }
        if (!response.ok) throw new Error('Could not save the workspace.');
        if (pending === snapshot) pending = undefined;
        onSaved({ pending: Boolean(pending) });
      }
    } catch {
      onError({ conflict: false });
    } finally {
      active = false;
    }
  }

  window.addEventListener('pagehide', () => {
    if (conflict || !pending) return;
    const body = new Blob([pending], { type: 'application/json' });
    if (body.size <= keepaliveLimit) navigator.sendBeacon(endpoint, body);
  });

  return {
    queue(modules, removed) {
      if (conflict) {
        onError({ conflict: true });
        return;
      }
      pending = JSON.stringify({ generation, revision: ++revision, modules, removed });
      save();
    },
    retry: save,
  };
}
