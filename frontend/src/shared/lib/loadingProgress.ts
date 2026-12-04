// What the user is waiting for right now: page chunks, skeletons on screen, the account's first data.
// The progress bar shows the share of these tasks that has settled.

export interface LoadingSnapshot {
  total: number
  done: number
}

const listeners = new Set<() => void>()
let snapshot: LoadingSnapshot = { total: 0, done: 0 }

function set(next: LoadingSnapshot) {
  // Once everything has settled the count starts over, so the next wait begins at zero
  snapshot = next.done >= next.total ? { total: 0, done: 0 } : next
  listeners.forEach((listener) => listener())
}

/** Starts one task; call the returned function when it settles (extra calls are ignored). */
export function beginLoading(): () => void {
  set({ total: snapshot.total + 1, done: snapshot.done })
  let ended = false
  return () => {
    if (ended) return
    ended = true
    set({ total: snapshot.total, done: snapshot.done + 1 })
  }
}

/** Counts a promise as a task until it settles and returns it unchanged. */
export function trackLoading<T extends PromiseLike<unknown>>(task: T): T {
  const end = beginLoading()
  task.then(end, end)
  return task
}

export function subscribeLoading(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const getLoadingSnapshot = () => snapshot
