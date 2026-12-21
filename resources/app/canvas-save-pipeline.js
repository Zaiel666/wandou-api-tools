(function(root) {
  async function mapLimited(items, limit, task, progress = () => {}) {
    const result = new Array(items.length);
    let next = 0, completed = 0, failure;
    const now = () => typeof performance !== 'undefined' ? performance.now() : Date.now();
    let sliceStarted = now(), pause = null;
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length && !failure) {
        // Cached media resolves immediately. Yield between short work slices so
        // a large save cannot monopolize the renderer's microtask queue.
        if (pause || now() - sliceStarted >= 8) {
          if (!pause) pause = new Promise(resolve => setTimeout(() => {
            sliceStarted = now(); pause = null; resolve();
          }, 0));
          await pause;
          if (failure || next >= items.length) break;
        }
        const index = next++;
        try { result[index] = await task(items[index], index); progress(++completed, items.length); }
        catch (error) { failure = error; }
      }
    }));
    if (failure) throw failure;
    return result;
  }
  function createQueue() {
    const pending = new Map();
    let running = false;
    async function drain() {
      if (running) return;
      running = true;
      try {
        while (pending.size) {
          const [key, entry] = pending.entries().next().value;
          pending.delete(key);
          try { const result = await entry.task(entry.context); entry.waiters.forEach(w => w.resolve(result)); }
          catch (error) { entry.waiters.forEach(w => w.reject(error)); }
        }
      } finally { running = false; }
    }
    return { enqueue(key, context, task) {
      return new Promise((resolve, reject) => {
        const entry = pending.get(key) || { waiters: [] };
        entry.context = context; entry.task = task; entry.waiters.push({resolve,reject});
        pending.set(key, entry); void drain();
      });
    } };
  }
  const intervalKey = 'wandou-project-autosave-minutes-v1';
  const minutes = value => [1, 3, 5].includes(Number(value)) ? Number(value) : 1;
  function getMinutes() {
    try { return minutes(root.localStorage.getItem(intervalKey)); } catch { return 1; }
  }
  function setMinutes(value) {
    root.localStorage.setItem(intervalKey, String(minutes(value)));
    root.dispatchEvent(new Event('wandou-autosave-changed'));
    return getMinutes();
  }
  // One deadline per dirty editor, independent of its shorter trailing debounce.
  // A late success or failure from an older snapshot must not cancel newer edits.
  function createCheckpoint(save) {
    let since = null, timer = null, revision = 0;
    function arm() {
      if (since === null) return;
      clearTimeout(timer);
      const wait = Math.max(0, since + getMinutes() * 60000 - performance.now());
      timer = setTimeout(async () => {
        begin();
        let job;
        try { job = save(); } catch { job = false; }
        const version = revision;
        try { if (await job === false) failed(version); }
        catch { failed(version); }
      }, wait);
    }
    function mark() {
      revision++;
      if (since !== null) return;
      since = performance.now();
      arm();
    }
    function begin() {
      clearTimeout(timer);
      since = timer = null;
      return ++revision;
    }
    function failed(version) { if (version === revision) mark(); }
    function changed(event) { if (!event.key || event.key === intervalKey) arm(); }
    root.addEventListener('storage', changed);
    root.addEventListener('wandou-autosave-changed', changed);
    function dispose() {
      begin();
      root.removeEventListener('storage', changed);
      root.removeEventListener('wandou-autosave-changed', changed);
    }
    return { mark, begin, failed, dispose, get dirty() { return since !== null; }, get revision() { return revision; } };
  }
  const api = { mapLimited, createQueue, createCheckpoint, getMinutes, setMinutes };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WandouSavePipeline = api;
})(typeof window !== 'undefined' ? window : globalThis);
