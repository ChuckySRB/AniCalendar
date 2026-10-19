import { readFile, rename, writeFile } from "node:fs/promises";
import { emptyState, validateState } from "./manga-model.js";

export function mangaStore(file) {
  let pending = Promise.resolve();
  async function read() {
    try {
      return validateState(JSON.parse(await readFile(file, "utf8")));
    } catch (error) {
      if (error.code === "ENOENT") return emptyState();
      throw error; // Never silently overwrite unreadable personal progress.
    }
  }
  function update(data) {
    const task = pending.then(async () => {
      validateState(data);
      const current = await read();
      if (current.revision !== data.revision) {
        const error = new Error(
          "The reading list changed on another device. Reload to get the latest progress, then try again.",
        );
        error.status = 409;
        throw error;
      }
      const next = { ...data, revision: current.revision + 1 };
      await writeFile(
        `${file}.tmp`,
        JSON.stringify(next, null, 2) + "\n",
        "utf8",
      );
      await rename(`${file}.tmp`, file);
      return next;
    });
    pending = task.catch(() => {});
    return task;
  }
  return { read, update };
}
