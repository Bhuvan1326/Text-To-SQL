import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { generateStorageFilename, isPathWithinRoot } from "@querypilot/security";

/**
 * Manages the isolated per-session temp workspace where uploaded/imported
 * SQLite files live (docs/THREAT_MODEL.md T4/T5/T19). Every file written
 * here uses a server-generated random filename — the client-supplied
 * filename is NEVER used as a path (see @querypilot/security's
 * filename-sanitizer). Deleting a session's workspace directory is how
 * DELETE /api/sessions/:id fulfills the "delete all session data"
 * guarantee for uploaded files.
 */
export class WorkspaceManager {
  constructor(private readonly root: string) {}

  private sessionDir(sessionId: string): string {
    // sessionId is always a server-generated UUID (validated by the route
    // schema before this is ever called), but we still defensively refuse
    // to build a path outside the workspace root.
    const dir = path.join(this.root, sessionId);
    if (!isPathWithinRoot(sessionId, this.root)) {
      throw new Error("Refusing to construct a workspace path outside the workspace root.");
    }
    return dir;
  }

  async writeFile(sessionId: string, buffer: Buffer, extension: string): Promise<string> {
    const dir = this.sessionDir(sessionId);
    await mkdir(dir, { recursive: true });
    const filename = generateStorageFilename(extension);
    const filePath = path.join(dir, filename);
    await writeFile(filePath, buffer, { mode: 0o600 });
    return filePath;
  }

  /**
   * Reserves a fresh, randomly-named path inside the session's workspace
   * directory without writing any content — used by the CSV/JSON import
   * pipeline, which needs a path to hand to `node:sqlite` so it can
   * create a brand-new database file there itself.
   */
  async allocateFilePath(sessionId: string, extension: string): Promise<string> {
    const dir = this.sessionDir(sessionId);
    await mkdir(dir, { recursive: true });
    const filename = generateStorageFilename(extension);
    return path.join(dir, filename);
  }

  async deleteSessionWorkspace(sessionId: string): Promise<void> {
    const dir = this.sessionDir(sessionId);
    await rm(dir, { recursive: true, force: true });
  }

  /**
   * Lists every per-session directory currently on disk with its last
   * modification time. Used by the session reaper to find orphaned
   * workspaces (e.g. left behind after an API restart wiped the in-memory
   * session store) and workspaces past their retention cap.
   */
  async listSessionDirs(): Promise<Array<{ sessionId: string; mtimeMs: number }>> {
    let names: string[];
    try {
      names = await readdir(this.root);
    } catch {
      return []; // workspace root doesn't exist yet: nothing to list
    }
    const result: Array<{ sessionId: string; mtimeMs: number }> = [];
    for (const name of names) {
      try {
        const info = await stat(path.join(this.root, name));
        if (info.isDirectory()) result.push({ sessionId: name, mtimeMs: info.mtimeMs });
      } catch {
        // entry vanished between readdir and stat; ignore
      }
    }
    return result;
  }
}
