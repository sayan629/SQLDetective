import type { GameSession } from "../../types/game";

export type SessionMode = "guest" | "loading" | "authenticated" | "error";
export interface SessionSnapshot {
  userId: string | null;
  mode: SessionMode;
  state: GameSession;
  syncError: string;
}
interface Dependencies {
  empty: () => GameSession;
  verify: (userId: string) => Promise<void>;
  load: (userId: string) => Promise<GameSession>;
  publish: (snapshot: SessionSnapshot) => void;
}

// The generation changes synchronously on identity changes. All asynchronous
// writes must still belong to that generation when they finish.
export class SessionRestorer {
  private generation = 0;
  private flight: { generation: number; promise: Promise<void> } | null = null;
  private trailing: { generation: number; promise: Promise<void> } | null =
    null;
  private current: SessionSnapshot;
  private readonly dependencies: Dependencies;

  constructor(initial: SessionSnapshot, dependencies: Dependencies) {
    this.current = initial;
    this.dependencies = dependencies;
  }

  get snapshot(): SessionSnapshot {
    return this.current;
  }
  ticket(): number {
    return this.generation;
  }
  isCurrent(ticket: number): boolean {
    return ticket === this.generation;
  }

  private publish(next: SessionSnapshot): void {
    this.current = next;
    this.dependencies.publish(next);
  }

  stop(): void {
    this.generation++;
    this.flight = null;
    this.trailing = null;
  }

  unavailable(error: unknown): void {
    const message =
      error instanceof Error
        ? error.message
        : "Saved progress is temporarily unavailable.";
    this.publish({
      ...this.current,
      mode: this.current.mode === "authenticated" ? "authenticated" : "error",
      syncError: message,
    });
  }

  update(change: (state: GameSession) => GameSession): void {
    const state = change(this.current.state);
    if (state !== this.current.state) this.publish({ ...this.current, state });
  }

  observe(userId: string | null): Promise<void> {
    if (
      userId !== this.current.userId ||
      (userId === null && this.current.mode !== "guest")
    ) {
      this.generation++;
      this.flight = null;
      this.trailing = null;
      this.publish({
        userId,
        mode: userId ? "loading" : "guest",
        state: this.dependencies.empty(),
        syncError: "",
      });
    }
    if (!userId || this.current.mode === "authenticated")
      return Promise.resolve();
    if (this.flight?.generation === this.generation) return this.flight.promise;
    return this.start(userId, true);
  }

  // A mutation may have committed after an in-flight read began. Queue one
  // trailing read so its callers receive a post-mutation snapshot.
  refresh(): Promise<void> {
    const userId = this.current.userId;
    if (!userId)
      return Promise.reject(new Error("Sign in to refresh saved progress."));
    const generation = this.generation;
    if (this.trailing?.generation === generation) return this.trailing.promise;
    if (this.flight?.generation !== generation)
      return this.start(userId, false);
    const previous = this.flight.promise;
    const promise = previous
      .then(() => {
        if (!this.isCurrent(generation))
          throw new Error("The session changed.");
        this.trailing = null;
        return this.start(userId, false);
      })
      .finally(() => {
        if (this.trailing?.promise === promise) this.trailing = null;
      });
    this.trailing = { generation, promise };
    return promise;
  }

  private start(userId: string, verify: boolean): Promise<void> {
    const generation = this.generation;
    const promise = (async () => {
      try {
        await Promise.resolve();
        if (!this.isCurrent(generation))
          throw new Error("The session changed.");
        if (verify) await this.dependencies.verify(userId);
        if (!this.isCurrent(generation))
          throw new Error("The session changed.");
        const state = await this.dependencies.load(userId);
        if (!this.isCurrent(generation))
          throw new Error("The session changed.");
        this.publish({ userId, mode: "authenticated", state, syncError: "" });
      } catch (error) {
        if (this.isCurrent(generation)) this.unavailable(error);
        throw error;
      } finally {
        if (this.flight?.generation === generation) this.flight = null;
      }
    })();
    this.flight = { generation, promise };
    return promise;
  }
}
