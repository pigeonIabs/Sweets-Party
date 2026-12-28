import { parseSnapshot, stringifySnapshot } from "../development/web/src/game/snapshotJson";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { RoomState } from "../development/web/src/game/types";
import { restoreSavedRoom } from "../development/web/src/game/logic";

type PersistedRooms = {
  rooms: Record<string, RoomState>;
  version: 1;
};

export class RoomRepository {
  readonly #filePath: string;
  readonly #rooms = new Map<string, RoomState>();
  #saveLoop: Promise<void> | null = null;
  #revision = 0;
  #persistedRevision = 0;

  constructor(filePath: string) {
    this.#filePath = filePath;
  }

  async load(): Promise<void> {
    try {
      const raw = await readFile(this.#filePath, "utf8");
      const stored = parseSnapshot<Partial<PersistedRooms>>(raw);
      for (const [code, room] of Object.entries(stored.rooms ?? {})) {
        this.#rooms.set(code, restoreSavedRoom(room));
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
    }
  }

  get(code: string): RoomState | null {
    return this.#rooms.get(code) ?? null;
  }

  has(code: string): boolean {
    return this.#rooms.has(code);
  }

  entries(): IterableIterator<[string, RoomState]> {
    return this.#rooms.entries();
  }

  async deleteWhere(predicate: (room: RoomState) => boolean): Promise<number> {
    const matchingCodes = [...this.#rooms.entries()]
      .filter(([, room]) => predicate(room))
      .map(([code]) => code);
    if (!matchingCodes.length) {
      return 0;
    }

    matchingCodes.forEach((code) => this.#rooms.delete(code));
    await this.#scheduleSave();
    return matchingCodes.length;
  }

  async set(code: string, room: RoomState | null, persist = true): Promise<void> {
    if (room) {
      this.#rooms.set(code, room);
    } else {
      this.#rooms.delete(code);
    }
    if (persist) await this.#scheduleSave();
  }

  async #scheduleSave(): Promise<void> {
    const requestedRevision = ++this.#revision;
    while (this.#persistedRevision < requestedRevision) {
      this.#ensureSaveLoop();
      await this.#saveLoop;
    }
  }

  #ensureSaveLoop(): void {
    if (this.#saveLoop) {
      return;
    }
    const loop = this.#flushSaves();
    this.#saveLoop = loop;
    void loop.finally(() => {
      if (this.#saveLoop === loop) {
        this.#saveLoop = null;
      }
    }).catch(() => undefined);
  }

  async #flushSaves(): Promise<void> {
    while (this.#persistedRevision < this.#revision) {
      const targetRevision = this.#revision;
      await this.#save(Object.fromEntries(this.#rooms));
      this.#persistedRevision = targetRevision;
    }
  }

  async #save(rooms: Record<string, RoomState>): Promise<void> {
    await mkdir(dirname(this.#filePath), { recursive: true });
    const payload: PersistedRooms = {
      version: 1,
      rooms,
    };
    const temporaryPath = `${this.#filePath}.tmp`;
    await writeFile(temporaryPath, `${stringifySnapshot(payload)}\n`, "utf8");
    await rename(temporaryPath, this.#filePath);
  }
}
