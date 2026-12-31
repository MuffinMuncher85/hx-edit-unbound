// A manual scheduler for deterministic live control queue tests.

import type { LiveScheduler } from '../../../src/domain/backend/live/liveSyncTypes';

interface ScheduledTask {
  callback: () => void;
  cancelled: boolean;
}

export class FakeScheduler implements LiveScheduler {
  private tasks: ScheduledTask[] = [];

  /** Returns the number of callbacks that have not been cancelled. */
  get pendingCount(): number {
    return this.tasks.filter((task) => !task.cancelled).length;
  }

  /** Stores a callback until the test advances the scheduler. */
  schedule(callback: () => void): () => void {
    const task: ScheduledTask = { callback, cancelled: false };
    this.tasks.push(task);
    return () => {
      task.cancelled = true;
    };
  }

  /** Runs one pending callback, returning false when the queue is empty. */
  runNext(): boolean {
    const index = this.tasks.findIndex((task) => !task.cancelled);
    if (index < 0) return false;
    const [task] = this.tasks.splice(index, 1);
    if (task === undefined) return false;
    task.callback();
    return true;
  }

  /** Runs every callback that becomes pending, including callbacks that reschedule themselves. */
  flush(limit = 1000): number {
    let count = 0;
    while (count < limit && this.runNext()) count += 1;
    if (count === limit && this.nextTask() !== undefined) throw new Error('scheduler did not settle');
    return count;
  }

  /** Drops every pending callback without running it. */
  clear(): void {
    this.tasks = [];
  }

  /** Returns the first callback that has not been cancelled. */
  private nextTask(): ScheduledTask | undefined {
    return this.tasks.find((task) => !task.cancelled);
  }
}
