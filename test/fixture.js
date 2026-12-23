import { writeFile } from "node:fs/promises";
const u32 = (n) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
};
const u64 = (n) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(n));
  return b;
};
const string = (s) =>
  Buffer.concat([u64(Buffer.byteLength(s)), Buffer.from(s)]);

export async function gguf(
  path,
  {
    vision = false,
    projector = false,
    drafter = false,
    dspark = false,
    foreign = false,
    blockSize = 16,
    architecture,
    index = 0,
    count = 1,
    context,
    fileType = 32,
  } = {},
) {
  let values;
  if (drafter || dspark) {
    const basename = foreign ? "Qwen4" : vision ? "LFM3-VL" : "LFM3";
    const name = foreign
      ? "Qwen4 35B DFlash2"
      : vision
        ? `LFM3 VL 2B ${dspark ? "DSpark" : "DFlash2 5L B16 Draft15"}`
        : `LFM3 1.7B ${dspark ? "DSpark" : "DFlash2 5L B16 Draft15"}`;
    const baseName = foreign ? "Qwen4 35B" : vision ? "LFM3 VL 2B" : "LFM3 1.7B";
    values = [
      ["general.architecture", architecture || "dflash"],
      ["general.basename", basename],
      ["general.name", name],
      ["general.size_label", dspark ? "328M" : "339M"],
      ["general.base_model.0.name", baseName],
      ["general.file_type", fileType],
      ["dflash.block_size", blockSize],
      ...(dspark
        ? [
            ["dflash.sample_from_anchor", 1],
            ["dflash.has_confidence_head", 1],
          ]
        : [
            ["dflash.conv_kernel_size", 2],
            ["dflash.conv_group_size", 16],
            ["dflash.selector_rank", 256],
            ["dflash.selector_top_k", 16],
          ]),
      ["split.no", index],
      ["split.count", count],
    ];
  } else {
    values = [
      ["general.architecture", architecture || (projector ? "clip" : "lfm3")],
      ["general.basename", vision || projector ? "LFM3-VL" : "LFM3"],
      ["general.name", vision || projector ? "LFM3 VL 2B" : "LFM3 1.7B"],
      ["general.size_label", vision || projector ? "2B" : "1.7B"],
      ["general.file_type", fileType],
      ["lfm3.context_length", context || (vision ? 128000 : 262144)],
      ["split.no", index],
      ["split.count", count],
    ];
  }
  await writeFile(
    path,
    Buffer.concat([
      Buffer.from("GGUF"),
      u32(3),
      u64(0),
      u64(values.length),
      ...values.map(([key, value]) =>
        Buffer.concat([
          string(key),
          u32(typeof value === "string" ? 8 : 4),
          typeof value === "string" ? string(value) : u32(value),
        ]),
      ),
    ]),
  );
}
