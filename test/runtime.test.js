import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Runtime } from "../lib/runtime.js";
import { launchArgs, validateProfile } from "../lib/profiles.js";
import { gguf } from "./fixture.js";

async function setup(t, vision = false) {
  const dir = await mkdtemp(join(tmpdir(), "lfm-runtime-"));
  const runtime = new Runtime({ dataDir: dir });
  t.after(async () => {
    await runtime.dispose();
    await rm(dir, { recursive: true, force: true });
  });
  await runtime.init();
  const path = join(dir, "model.gguf");
  await gguf(path, { vision });
  return { runtime, dir, path };
}
test("model name/settings survive restart; changing performance settings invalidates the old measurement", async (t) => {
  const { runtime, dir, path } = await setup(t);
  const p = await runtime.addModel(path);
  p.name = "My small coder";
  p.context = 65536;
  p.kvK = "q8_0";
  p.kvV = "q4_0";
  p.benchmark = { decode: 100 };
  await runtime.save(p);
  assert.equal(runtime.find(p.id).benchmark, undefined);
  runtime.find(p.id).benchmark = { decode: 100 };
  await runtime.persist();
  const renamed = structuredClone(runtime.find(p.id));
  renamed.name = "Renamed";
  await runtime.save(renamed);
  assert.equal(runtime.find(p.id).benchmark.decode, 100);
  const restarted = new Runtime({ dataDir: dir });
  await restarted.init();
  assert.equal(restarted.find(p.id).name, "Renamed");
  assert.equal(restarted.find(p.id).context, 65536);
  assert.equal(restarted.find(p.id).kvV, "q4_0");
  await restarted.dispose();
  assert.equal(
    JSON.parse(await readFile(join(dir, "profiles.json"))).version,
    1,
  );
});
test("native fit preserves context/KV and uses no manually forced GPU layers", async (t) => {
  const { runtime, path } = await setup(t);
  const p = await runtime.addModel(path);
  const args = launchArgs(p);
  assert.ok(args.includes("--fit"));
  assert.ok(!args.includes("--n-gpu-layers"));
  assert.equal(args[args.indexOf("--ctx-size") + 1], "262144");
  p.autoFit = false;
  p.gpuLayers = 0;
  const manual = launchArgs(p);
  assert.equal(manual[manual.indexOf("--n-gpu-layers") + 1], "0");
  assert.throws(() => validateProfile({ ...p, context: 262145 }), /context/);
  assert.throws(() => validateProfile({ ...p, kvV: "nvfp4" }), /KV/);
  assert.equal(
    validateProfile({ ...p, options: { "--host": "0.0.0.0" } }).options,
    undefined,
  );
});
test("VL requires a valid matching projector, preserves native 128000 context, and rejects foreign GGUFs", async (t) => {
  const { runtime, dir, path } = await setup(t, true);
  const p = await runtime.addModel(path);
  assert.equal(p.context, 128000);
  assert.throws(() => launchArgs(p), /projector/);
  p.projectorPath = path;
  await assert.rejects(runtime.save(p), /projector/);
  p.projectorPath = join(dir, "mmproj.gguf");
  await gguf(p.projectorPath, { projector: true });
  await runtime.save(p);
  assert.equal(
    launchArgs(p)[launchArgs(p).indexOf("--mmproj") + 1],
    p.projectorPath,
  );
  await gguf(path, { architecture: "qwen35" });
  await assert.rejects(runtime.save(p), /Other models/);
});
test("busy profiles cannot be edited or unloaded, and browser follows model directory links", async (t) => {
  const { runtime, path } = await setup(t);
  const p = await runtime.addModel(path);
  runtime.running.set(p.id, { active: 1 });
  await assert.rejects(runtime.save(p), /active/);
  await assert.rejects(runtime.unload(p.id), /answering/);
  runtime.running.delete(p.id);
  const listing = await runtime.action("browse", { path: runtime.root });
  assert.ok(listing.entries.some((row) => row.path === path));
  await runtime.action("remove", { id: p.id });
  assert.equal(runtime.profiles.length, 0);
});

test("reasoning modes migrate, persist, and reuse a resident engine until launch settings change", async (t) => {
  const { runtime, dir, path } = await setup(t);
  const p = await runtime.addModel(path);
  const { reasoningModes, ...legacy } = p;
  assert.deepEqual(validateProfile(legacy).reasoningModes, reasoningModes);
  assert.deepEqual(
    reasoningModes.map((m) => m.name),
    ["Math/Sci - Creative", "Code/Tools - Rigid"],
  );
  const fingerprint = runtime.driver(p).fingerprint;
  let unloads = 0;
  runtime.unload = async () => {
    unloads++;
  };
  const updated = await runtime.save({
    ...p,
    defaultMode: reasoningModes[0].id,
    reasoningModes: reasoningModes.map((m) => ({
      ...m,
      name: m.name + " edited",
      thinking: false,
    })),
  });
  assert.equal(runtime.driver(updated).fingerprint, fingerprint);
  assert.equal(unloads, 0);
  const restarted = new Runtime({ dataDir: dir });
  await restarted.init();
  assert.deepEqual(restarted.find(p.id), updated);
  await restarted.dispose();
  assert.throws(
    () => validateProfile({ ...updated, reasoningModes: [] }),
    /default/,
  );
  assert.throws(
    () =>
      validateProfile({
        ...updated,
        reasoningModes: [reasoningModes[0], reasoningModes[0]],
      }),
    /duplicate/,
  );
  const changed = await runtime.save({ ...updated, kvV: "q8_0" });
  assert.equal(unloads, 1);
  assert.notEqual(runtime.driver(changed).fingerprint, fingerprint);
});

test("DFlash 2 drafter flags, legacy migration, block-size guard, and unload on change", async (t) => {
  const { runtime, dir, path } = await setup(t);
  const p = await runtime.addModel(path);
  // Legacy profile without drafterPath/draftMax migrates cleanly.
  const { drafterPath: _d, draftMax: _m, ...legacy } = p;
  const migrated = validateProfile(legacy);
  assert.equal(migrated.drafterPath, "");
  assert.equal(migrated.draftMax, 7);
  assert.ok(!launchArgs(migrated).includes("--spec-type"));
  // Attach matching DFlash 2 drafter.
  const drafter = join(dir, "LFM3-1.7B-DFlash2-Q8_0.gguf");
  await gguf(drafter, { drafter: true, blockSize: 16 });
  let unloads = 0;
  runtime.unload = async () => {
    unloads++;
  };
  const fp0 = runtime.driver(p).fingerprint;
  p.benchmark = { decode: 200 };
  await runtime.persist();
  const withDrafter = await runtime.save({ ...p, drafterPath: drafter, draftMax: 15 });
  assert.equal(unloads, 1);
  assert.equal(withDrafter.benchmark, undefined);
  assert.notEqual(runtime.driver(withDrafter).fingerprint, fp0);
  const fitArgs = launchArgs(withDrafter);
  assert.equal(fitArgs[fitArgs.indexOf("--spec-type") + 1], "draft-dflash2");
  assert.equal(fitArgs[fitArgs.indexOf("--spec-draft-model") + 1], drafter);
  assert.equal(fitArgs[fitArgs.indexOf("--spec-draft-n-max") + 1], "15");
  assert.ok(!fitArgs.includes("--spec-draft-ngl"));
  const manualArgs = launchArgs({ ...withDrafter, autoFit: false, gpuLayers: 999 });
  assert.equal(manualArgs[manualArgs.indexOf("--spec-draft-ngl") + 1], "999");
  // Reject draftMax > blockSize - 1, DSpark drafter, and VL drafter on text model.
  await assert.rejects(
    runtime.save({ ...withDrafter, draftMax: 16 }),
    /block size \(15\)/,
  );
  const vlDrafter = join(dir, "LFM3-VL-2B-DFlash2.gguf");
  await gguf(vlDrafter, { drafter: true, vision: true });
  await assert.rejects(
    runtime.save({ ...withDrafter, drafterPath: vlDrafter }),
    /matching LFM3-1\.7B/,
  );
  // Persists across restart.
  const restarted = new Runtime({ dataDir: dir });
  await restarted.init();
  assert.equal(restarted.find(p.id).drafterPath, drafter);
  assert.equal(restarted.find(p.id).draftMax, 15);
  await restarted.dispose();
});
