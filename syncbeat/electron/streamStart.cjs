'use strict';

// A server can send successful headers and then stall. Keep the first bytes
// for the consumer and let a different source win until they actually arrive.
async function prime(response, signal) {
  if (!response?.ok || !response.body || signal.aborted) {
    response?.body?.cancel().catch(() => {});
    throw new Error('Stream unavailable');
  }
  const reader = response.body.getReader();
  const cancel = () => reader.cancel().catch(() => {});
  signal.addEventListener('abort', cancel, { once: true });
  try {
    let first;
    do {
      first = await reader.read();
      if (first.done || signal.aborted) throw new Error('Empty stream');
    } while (!first.value.byteLength);

    return new ReadableStream({
      start(controller) {
        controller.enqueue(first.value);
      },
      async pull(controller) {
        const { done, value } = await reader.read();
        if (done) controller.close();
        else controller.enqueue(value);
      },
      cancel,
    });
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}

// Try the preferred path immediately. Stagger backups to avoid duplicating
// healthy streams, but advance immediately on a refusal. Only the winner
// owns the response body after startup. The deadline never cuts off playback.
function raceStreams(openers, { staggerMs, timeoutMs, signal }) {
  return new Promise((resolve, reject) => {
    const controllers = new Set();
    let next = 0;
    let finished = false;
    let stagger;
    const deadline = setTimeout(() => finish(null, new Error('Stream startup timed out')), timeoutMs);
    const cancelled = () => finish(null, new Error('Playback cancelled'));

    function finish(winner, error) {
      finished = true;
      clearTimeout(stagger);
      clearTimeout(deadline);
      signal?.removeEventListener('abort', cancelled);
      for (const controller of controllers) controller.abort();
      if (winner) resolve(winner);
      else reject(error);
    }

    async function launch() {
      clearTimeout(stagger);
      const open = openers[next++];
      const controller = new AbortController();
      controllers.add(controller);
      if (next < openers.length) stagger = setTimeout(launch, staggerMs);
      try {
        const candidate = await open(controller.signal);
        const body = candidate.cached || candidate.response?.status === 416 ? null : await prime(candidate.response, controller.signal);
        if (finished) {
          body?.cancel().catch(() => {});
          return;
        }
        controllers.delete(controller);
        finish({ ...candidate, body });
      } catch (error) {
        controllers.delete(controller);
        controller.abort();
        if (finished) return;
        if (next < openers.length) launch();
        else if (!controllers.size) finish(null, error);
      }
    }

    if (signal?.aborted) return cancelled();
    signal?.addEventListener('abort', cancelled, { once: true });
    launch();
  });
}

module.exports = { raceStreams };
