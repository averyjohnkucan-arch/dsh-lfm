import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { gguf } from "./fixture.js";
import {
  inspectModel,
  inspectProjector,
  inspectDrafter,
  modelParts,
  findProjector,
  findDrafter,
} from "../lib/models.js";

async function root(t) {
  const d = await mkdtemp(join(tmpdir(), "lfm-model-"));
  t.after(() => rm(d, { recursive: true, force: true }));
  return d;
}
test("recognizes text/VL from metadata after arbitrary filename changes and accepts GGUF quantizations", async (t) => {
  const d = await root(t);
  for (const fileType of [0, 1, 2, 7, 8, 12, 15, 32, 36, 39]) {
    const p = join(d, "arbitrary-" + fileType + ".gguf");
    await gguf(p, { fileType });
    assert.equal((await inspectModel(p)).model, "LFM3-1.7B");
  }
  const p = join(d, "vision.gguf");
  await gguf(p, { vision: true });
  const value = await inspectModel(p);
  assert.equal(value.vision, true);
  assert.equal(value.nativeContext, 128000);
  await gguf(p, { architecture: "qwen35" });
  await assert.rejects(inspectModel(p), /Other models/);
  await writeFile(p, "invalid");
  await assert.rejects(inspectModel(p), /GGUF|Truncated/);
});
test("any selected shard resolves the first shard, and missing/mismatched shards cannot load", async (t) => {
  const d = await root(t),
    first = join(d, "text-00001-of-00002.gguf"),
    second = join(d, "text-00002-of-00002.gguf");
  await gguf(first, { index: 0, count: 2 });
  await assert.rejects(modelParts(first), /Missing/);
  await gguf(second, { index: 1, count: 2 });
  assert.equal((await modelParts(second))[0].path, first);
  await gguf(second, { index: 1, count: 2, vision: true });
  await assert.rejects(modelParts(first), /inconsistent/);
});
test("finds an adjacent or nested LFM projector but requires choice when ambiguous", async (t) => {
  const d = await root(t),
    model = join(d, "model.gguf");
  await gguf(model, { vision: true });
  assert.equal(await findProjector(model), "");
  await mkdir(join(d, "vision"));
  const projector = join(d, "vision", "mmproj-BF16.gguf");
  await gguf(projector, { projector: true });
  assert.equal(await findProjector(model), projector);
  await gguf(join(d, "mmproj-F16.gguf"), { projector: true });
  assert.equal(await findProjector(model), "");
  await assert.rejects(inspectProjector(model), /projector/);
  await rename(projector, join(d, "vision", "renamed.gguf"));
  assert.equal(
    (await inspectProjector(join(d, "vision", "renamed.gguf"))).architecture,
    "clip",
  );
});
test("validates LFM3 DFlash 2 drafters from metadata, rejects DSpark/foreign/mismatched files, and discovers unambiguous drafters", async (t) => {
  const d = await root(t),
    model = join(d, "LFM3-1.7B.gguf"),
    vlModel = join(d, "LFM3-VL-2B.gguf");
  await gguf(model);
  await gguf(vlModel, { vision: true });
  assert.equal(await findDrafter(model, "LFM3-1.7B"), "");
  await mkdir(join(d, "drafter"));
  const textDrafter = join(d, "drafter", "LFM3-1.7B-DFlash2-Q8_0.gguf");
  await gguf(textDrafter, { drafter: true });
  assert.equal(await findDrafter(model, "LFM3-1.7B"), textDrafter);
  assert.equal(await findDrafter(vlModel, "LFM3-VL-2B"), "");
  const info = await inspectDrafter(textDrafter, "LFM3-1.7B");
  assert.equal(info.targetModel, "LFM3-1.7B");
  assert.equal(info.blockSize, 16);
  assert.equal(info.maxDraftTokens, 15);
  assert.equal(info.variant, "dflash2");
  await assert.rejects(
    inspectDrafter(textDrafter, "LFM3-VL-2B"),
    /matching LFM3-VL-2B/,
  );
  const vlDrafter = join(d, "LFM3-VL-2B-DFlash2-Q4_K_M.gguf");
  await gguf(vlDrafter, { drafter: true, vision: true });
  assert.equal(await findDrafter(vlModel, "LFM3-VL-2B"), vlDrafter);
  assert.equal((await inspectDrafter(vlDrafter, "LFM3-VL-2B")).vision, true);
  // Ambiguous when two matching text drafters exist in search scope.
  await gguf(join(d, "LFM3-1.7B-DFlash2-Q4_0.gguf"), { drafter: true });
  assert.equal(await findDrafter(model, "LFM3-1.7B"), "");
  // Reject DSpark, foreign DFlash2, sharded drafter, and main model as drafter.
  const dsparkFile = join(d, "LFM3-1.7B-DSpark.gguf");
  await gguf(dsparkFile, { dspark: true, blockSize: 9 });
  await assert.rejects(inspectDrafter(dsparkFile, "LFM3-1.7B"), /DSpark/);
  const foreignFile = join(d, "Qwen4-DFlash2.gguf");
  await gguf(foreignFile, { drafter: true, foreign: true });
  await assert.rejects(inspectDrafter(foreignFile, "LFM3-1.7B"), /LFM3-1\.7B/);
  const sharded = join(d, "split-00001-of-00002.gguf");
  await gguf(sharded, { drafter: true, count: 2 });
  await assert.rejects(inspectDrafter(sharded, "LFM3-1.7B"), /single GGUF/);
  await assert.rejects(inspectDrafter(model, "LFM3-1.7B"), /DFlash 2/);
  // Survives arbitrary filename rename.
  const renamed = join(d, "drafter", "renamed-draft.gguf");
  await rename(textDrafter, renamed);
  assert.equal((await inspectDrafter(renamed, "LFM3-1.7B")).targetModel, "LFM3-1.7B");
});
