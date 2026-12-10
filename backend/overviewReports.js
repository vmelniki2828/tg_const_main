const REFRESH_MS = 60_000;
const MAX_AGE_MS = 10 * REFRESH_MS;
const COLLECTION = 'admin_overview_cache';

function createOverviewReports(getDb, { clock = Date.now } = {}) {
  let snapshot;
  let restoring;
  let refreshing;
  const today = () => new Date(clock()).toISOString().slice(0, 10);
  const collection = () => getDb().collection(COLLECTION);

  function restore() {
    if (!restoring) {
      restoring = Promise.resolve().then(() => collection().findOne({ _id: 'overview' }, { maxTimeMS: 1000 })).then(saved => {
        if (!snapshot && saved) snapshot = saved;
      }).catch(error => {
        restoring = undefined;
        console.warn('Overview snapshot read failed:', error.name);
      });
    }
    return restoring;
  }

  function refresh() {
    if (!refreshing) {
      const end = today();
      refreshing = (async () => {
        const { snapshotOverview } = await import('../demo/server/snapshot-summary.js');
        const db = getDb();
        const reports = await snapshotOverview(db, end);
        snapshot = { _id: 'overview', end, updatedAt: new Date(clock()), reports };
        try {
          await db.collection(COLLECTION).replaceOne({ _id: 'overview' }, snapshot, { upsert: true, maxTimeMS: 2000 });
        } catch (error) {
          console.warn('Overview snapshot write failed:', error.name);
        }
        return snapshot;
      })().finally(() => { refreshing = undefined; });
    }
    return refreshing;
  }

  async function read(query) {
    const { snapshotSummary, overviewPeriods, overviewStart } = await import('../demo/server/snapshot-summary.js');
    const end = today();
    const liveQuery = () => snapshotSummary(getDb(), new URLSearchParams({ start: query.start, end: query.end }));
    if (query.end !== end || !overviewPeriods.some(days => overviewStart(end, days) === query.start)) {
      return liveQuery();
    }
    if (!snapshot) await restore();
    if (snapshot?.end === end && snapshot.reports?.[query.start] && clock() - snapshot.updatedAt <= MAX_AGE_MS) {
      return snapshot.reports[query.start];
    }
    let updated = await refresh();
    if (updated.end !== end && today() === end) updated = await refresh();
    return updated.reports[query.start] ?? liveQuery();
  }

  function start() {
    const run = () => refresh().catch(error => console.warn('Overview refresh failed:', error.name, error.code));
    void restore().then(run);
    const timer = setInterval(run, REFRESH_MS).unref();
    return () => clearInterval(timer);
  }

  return { read, start, refresh };
}

module.exports = { createOverviewReports };
