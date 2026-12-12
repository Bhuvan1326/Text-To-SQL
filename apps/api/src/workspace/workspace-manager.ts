import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { generateStorageFilename, isPathWithinRoot } from "@text-to-sql/security";

export class WorkspaceManager {
  constructor(private readonly root: string) {}

  private sessionDir(sessionId: string): string {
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

  async listSessionDirs(): Promise<Array<{ sessionId: string; mtimeMs: number }>> {
    let names: string[];
    try {
      names = await readdir(this.root);
    } catch {
      return [];
    }
    const result: Array<{ sessionId: string; mtimeMs: number }> = [];
    for (const name of names) {
      try {
        const info = await stat(path.join(this.root, name));
        if (info.isDirectory()) result.push({ sessionId: name, mtimeMs: info.mtimeMs });
      } catch {}
    }
    return result;
  }
}
