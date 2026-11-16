let modules;

self.onmessage = async ({data}) => {
  try {
    modules ??= Promise.all([
      import('./game.mjs'),
      import('./cycles.mjs')
    ]);

    const [{solve}, {cycles}] = await modules;

    if (data.type === 'init') {
      cycles(data.board);
      self.postMessage({
        type: 'ready',
        protocol: 2
      });
      return;
    }

    self.postMessage({
      type: 'result',
      id: data.id,
      ...solve(data.request, data.limits)
    });
  } catch (error) {
    self.postMessage({
      type: 'result',
      id: data.id,
      status: 'error',
      epoch: data.request?.epoch,
      tick: data.request?.tick,
      key: data.request?.key,
      reason: `${error.name}: ${error.message}`
    });
  }
};
