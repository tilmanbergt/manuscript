/**
 * A queue of jobs that run one at a time and wait while held (technical-design-pen-up-record.md
 * §2): the plugin's own requests to NOTE outside a tag. No timers: a job starts when the one
 * before has settled and nothing holds the queue. Pure.
 */
type Job = {label: string; run: () => Promise<unknown>; queuedAt: number};

/** A finished job, for Write Diagnostic Data: how long it waited and ran. */
export type JobRecord = {label: string; waitedMs: number; ranMs: number; failed?: true};

/** How many finished jobs are kept. */
const LAST_JOBS = 12;

export class HostQueue {
  private jobs: Job[] = [];
  private running = false;
  private holds = 0;
  private counts = {deferredWhileHeld: 0, done: 0, failed: 0};
  private current: {label: string; startedAt: number} | null = null;
  private last: JobRecord[] = [];

  constructor(
    private readonly onFailure: (label: string, error: unknown) => void = () => undefined,
    private readonly clock: () => number = Date.now,
  ) {}

  /** Queues `run`; it starts once the jobs before it are done and nothing holds the queue. */
  queue(label: string, run: () => Promise<unknown>): void {
    if (this.holds > 0) {
      this.counts.deferredWhileHeld += 1;
    }
    this.jobs.push({label, run, queuedAt: this.clock()});
    this.pump();
  }

  /** Holds the queue: no new job starts until every hold is released. Returns the release, safe to call twice. */
  hold(): () => void {
    this.holds += 1;
    let released = false;
    return () => {
      if (released) {
        return;
      }
      released = true;
      this.holds = Math.max(0, this.holds - 1);
      this.pump();
    };
  }

  get held(): boolean {
    return this.holds > 0;
  }

  /** The job running now and how long it has run, or null. */
  runningJob(): {label: string; ms: number} | null {
    return this.current ? {label: this.current.label, ms: this.clock() - this.current.startedAt} : null;
  }

  get queued(): number {
    return this.jobs.length;
  }

  snapshot(): Record<string, unknown> {
    const now = this.runningJob();
    return {
      queued: this.jobs.length,
      running: this.running,
      held: this.holds > 0,
      ...this.counts,
      current: now?.label ?? null,
      currentMs: now?.ms ?? null,
      lastJobs: this.last.map(job => ({...job})),
    };
  }

  private pump(): void {
    if (this.running || this.holds > 0) {
      return;
    }
    const job = this.jobs.shift();
    if (!job) {
      return;
    }
    this.running = true;
    const startedAt = this.clock();
    this.current = {label: job.label, startedAt};
    let failed = false;
    let settled: Promise<unknown>;
    try {
      settled = job.run();
    } catch (error) {
      settled = Promise.reject(error);
    }
    settled
      .then(
        () => {
          this.counts.done += 1;
        },
        error => {
          failed = true;
          this.counts.failed += 1;
          this.onFailure(job.label, error);
        },
      )
      .finally(() => {
        const end = this.clock();
        this.last.push({label: job.label, waitedMs: startedAt - job.queuedAt, ranMs: end - startedAt, ...(failed ? {failed: true as const} : {})});
        if (this.last.length > LAST_JOBS) {
          this.last.splice(0, this.last.length - LAST_JOBS);
        }
        this.current = null;
        this.running = false;
        this.pump();
      });
  }
}
