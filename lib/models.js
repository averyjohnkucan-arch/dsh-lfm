import { readdir, stat, realpath } from "node:fs/promises";
import { dirname, join } from "node:path";
import { inspectGguf } from "./gguf.js";

/** Identify the two checkpoints from GGUF metadata, independent of the filename/quant. */
export async function inspectModel(path, signal) {
  const file = await inspectGguf(path, signal);
  const m = file.metadata;
  const family = String(
    m["general.basename"] || m["general.name"] || "",
  ).toLowerCase();
  const size = String(m["general.size_label"] || "").toLowerCase();
  const vision = /lfm3[\s_-]*vl/.test(family);
  const text = /^lfm3(?:[\s_-]|$)/.test(family) && !vision;
  if (
    file.architecture !== "lfm3" ||
    !(vision ? size === "2b" : text && size === "1.7b") ||
    /\bbase\b/i.test(String(m["general.name"] || ""))
  ) {
    throw Error(
      "Choose an LFM3-1.7B or LFM3-VL-2B GGUF. Other models are not supported.",
    );
  }
  const nativeContext = m["lfm3.context_length"];
  if (
    !Number.isSafeInteger(nativeContext) ||
    nativeContext < 256 ||
    nativeContext > 262144
  )
    throw Error("The GGUF has no valid native context length.");
  return {
    ...file,
    vision,
    nativeContext,
    model: vision ? "LFM3-VL-2B" : "LFM3-1.7B",
  };
}

export async function inspectProjector(path, signal) {
  const file = await inspectGguf(path, signal);
  const m = file.metadata;
  const family = String(
    m["general.basename"] || m["general.name"] || "",
  ).toLowerCase();
  if (file.architecture !== "clip" || !/lfm3[\s_-]*vl/.test(family))
    throw Error("Choose the LFM3-VL-2B vision projector (mmproj GGUF).");
  if (file.count !== 1)
    throw Error("The vision projector must be a single GGUF.");
  return file;
}

export async function inspectDrafter(path, expectedModel, signal) {
  const file = await inspectGguf(path, signal);
  const m = file.metadata;
  if (file.architecture !== "dflash")
    throw Error("Choose a DFlash 2 drafter GGUF for LFM3.");
  if (file.count !== 1)
    throw Error("The DFlash 2 drafter must be a single GGUF.");
  const blockSize = m["dflash.block_size"];
  const convKernel = m["dflash.conv_kernel_size"];
  const convGroup = m["dflash.conv_group_size"];
  const selectorRank = m["dflash.selector_rank"];
  const selectorTopK = m["dflash.selector_top_k"];
  if (
    !Number.isSafeInteger(blockSize) ||
    blockSize < 2 ||
    blockSize > 64 ||
    !Number.isSafeInteger(convKernel) ||
    convKernel < 1 ||
    !Number.isSafeInteger(convGroup) ||
    convGroup < 1 ||
    !Number.isSafeInteger(selectorRank) ||
    selectorRank < 1 ||
    !Number.isSafeInteger(selectorTopK) ||
    selectorTopK < 1
  )
    throw Error(
      "Choose a DFlash 2 drafter GGUF (DSpark and other draft layouts are not supported).",
    );
  const combined = [
    m["general.basename"],
    m["general.name"],
    m["general.finetune"],
    m["general.base_model.0.name"],
    m["general.base_model.0.repo_url"],
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  const vision = /lfm3[\s_-]*vl/.test(combined);
  const text =
    /\blfm3\b/.test(combined) &&
    !vision &&
    /(?:^|[\s_-])1\.7b(?:[\s_-]|$)/.test(combined);
  if (!vision && !text)
    throw Error("Choose an LFM3-1.7B or LFM3-VL-2B DFlash 2 drafter GGUF.");
  const targetModel = vision ? "LFM3-VL-2B" : "LFM3-1.7B";
  if (expectedModel && targetModel !== expectedModel)
    throw Error(
      `Choose a DFlash 2 drafter matching ${expectedModel} (selected file targets ${targetModel}).`,
    );
  return {
    ...file,
    targetModel,
    vision,
    blockSize,
    maxDraftTokens: blockSize - 1,
    variant: "dflash2",
  };
}

/** A selected shard resolves only its own siblings; missing shards fail before launch. */
export async function modelParts(path, signal) {
  const selected = await inspectModel(path, signal);
  if (selected.count === 1) return [selected];
  const parts = [];
  for (const name of await readdir(dirname(path))) {
    if (!name.startsWith(selected.group + "-") || !/\.gguf$/i.test(name))
      continue;
    const part = await inspectModel(join(dirname(path), name), signal);
    if (part.group === selected.group) parts.push(part);
  }
  parts.sort((a, b) => a.index - b.index);
  const missing = Array.from(
    { length: selected.count },
    (_, i) => i + 1,
  ).filter((i) => !parts.some((p) => p.index === i));
  if (
    missing.length ||
    parts.length !== selected.count ||
    parts.some(
      (p) =>
        p.count !== selected.count ||
        p.model !== selected.model ||
        p.nativeContext !== selected.nativeContext,
    ) ||
    new Set(parts.map((p) => p.index)).size !== parts.length
  )
    throw Error(
      "Missing or inconsistent model shards" +
        (missing.length ? ": " + missing.join(", ") : "."),
    );
  return parts;
}

/** Look beside the model and one directory below it. Never choose an ambiguous projector. */
export async function findProjector(modelPath, signal) {
  const candidates = [];
  const seen = new Set();
  async function visit(directory, depth) {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch (error) {
      if (["EACCES", "EPERM", "ENOENT", "ELOOP"].includes(error.code)) return;
      throw error;
    }
    for (const entry of entries) {
      signal?.throwIfAborted();
      const path = join(directory, entry.name);
      try {
        const info = entry.isSymbolicLink() ? await stat(path) : entry;
        if (info.isDirectory() && depth === 0) await visit(path, 1);
        else if (info.isFile() && /mmproj.*\.gguf$/i.test(entry.name)) {
          const canonical = await realpath(path);
          if (seen.has(canonical)) continue;
          const projector = await inspectProjector(path, signal);
          seen.add(canonical);
          candidates.push(projector);
        }
      } catch {
        signal?.throwIfAborted();
      }
    }
  }
  await visit(dirname(modelPath), 0);
  return candidates.length === 1 ? candidates[0].path : "";
}

/** Look beside the model and one directory below it. Never choose an ambiguous drafter. */
export async function findDrafter(modelPath, expectedModel, signal) {
  const candidates = [];
  const seen = new Set();
  async function visit(directory, depth) {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch (error) {
      if (["EACCES", "EPERM", "ENOENT", "ELOOP"].includes(error.code)) return;
      throw error;
    }
    for (const entry of entries) {
      signal?.throwIfAborted();
      const path = join(directory, entry.name);
      try {
        const info = entry.isSymbolicLink() ? await stat(path) : entry;
        if (info.isDirectory() && depth === 0) await visit(path, 1);
        else if (info.isFile() && /dflash2?.*\.gguf$/i.test(entry.name)) {
          const canonical = await realpath(path);
          if (seen.has(canonical)) continue;
          const drafter = await inspectDrafter(path, expectedModel, signal);
          seen.add(canonical);
          candidates.push(drafter);
        }
      } catch {
        signal?.throwIfAborted();
      }
    }
  }
  await visit(dirname(modelPath), 0);
  return candidates.length === 1 ? candidates[0].path : "";
}

export async function browse(path) {
  const rows = [];
  for (const entry of await readdir(path, { withFileTypes: true })) {
    try {
      const file = join(path, entry.name);
      const info = entry.isSymbolicLink() ? await stat(file) : null;
      const directory = entry.isDirectory() || info?.isDirectory();
      if (
        directory ||
        ((entry.isFile() || info?.isFile()) && /\.gguf$/i.test(entry.name))
      )
        rows.push({ name: entry.name, path: file, directory: !!directory });
    } catch (error) {
      if (!["ENOENT", "EACCES", "ELOOP"].includes(error.code)) throw error;
    }
  }
  rows.sort(
    (a, b) =>
      Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name),
  );
  return {
    path,
    parent: dirname(path),
    entries: rows.slice(0, 1000),
    truncated: rows.length > 1000,
  };
}
