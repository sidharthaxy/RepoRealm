/**
 * One serial Event_Queue per Realm (architecture rule 3): state-changing events run one at a
 * time, in arrival order. A failed job doesn't stop the queue. At most `max` jobs wait; more
 * are refused so a slow database can't exhaust memory.
 */
export class QueueFullError extends Error {
  constructor() {
    super("event queue full");
  }
}

export class EventQueue {
  private tail: Promise<unknown> = Promise.resolve();
  private waiting = 0;

  constructor(private max = 1000) {}

  get size(): number {
    return this.waiting;
  }

  run<T>(job: () => Promise<T>): Promise<T> {
    if (this.waiting >= this.max) return Promise.reject(new QueueFullError());
    this.waiting++;
    const p = this.tail.then(job);
    this.tail = p.then(
      () => undefined,
      () => undefined,
    );
    return p.finally(() => {
      this.waiting--;
    });
  }

  /** Resolves when everything queued so far has run. */
  idle(): Promise<void> {
    return this.tail.then(() => undefined);
  }
}
