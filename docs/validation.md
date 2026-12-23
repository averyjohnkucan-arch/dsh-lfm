# Validation

## DFlash 2 speculative decoding on llama.cpp b13642

On an RTX PRO 5000 Blackwell Laptop GPU (24 GiB, SM120) with the official CUDA 12.8 build of `llama.cpp b13642` and `LiquidAI/LFM3-1.7B-DFlash2-GGUF` (`LFM3-1.7B-DFlash2-Q8_0.gguf`, `dflash.block_size=16`), the standard LFM benchmark (792 uncached prompt tokens, 256 generated tokens, Thinking enabled, temperature 0, 262,144-token context, FP16 KV, batch 512, microbatch 128, `--fit on`) measured:

| Weights | Drafter (`draftMax`) | Prefill tok/s | Decode tok/s | Draft accepted / total |
| --- | --- | ---: | ---: | ---: |
| NVFP4 | DFlash 2 Q8_0 (`n=7`, default) | 6,041 | 389.8 | 182 / 494 (36.8%) |
| BF16 | DFlash 2 Q8_0 (`n=7`, default) | 3,757 | 300.0 | 180 / 506 (35.6%) |
| BF16 | DFlash 2 Q8_0 (`n=15`) | 3,857 | 285.7 | 189 / 946 (20.0%) |

Live DSH `LfmAdapter.stream()` with Thinking enabled and DFlash 2 (`n=7`) on NVFP4 also completed cleanly. All 19 automated tests pass (`npm test` + `npm run check`), covering DFlash 2 metadata validation, DSpark/foreign/family-mismatch rejection, `launchArgs` flag emission (`--spec-type draft-dflash2`, `--spec-draft-model`, `--spec-draft-n-max`, `--spec-draft-ngl`), block-size guard, legacy profile migration, portable config export/import with optional drafter, and settings UI selection/clear.

## LFM3-1.7B NVFP4 on Harness RC4

On an RTX PRO 5000 Blackwell Laptop GPU, the official CUDA 12.8 build of llama.cpp b12088 answered a geography question and an arithmetic question correctly with both NVFP4 and BF16 weights. The previous b11960 build returned repeated punctuation for the NVFP4 geography prompt. [LiquidAI’s model card](https://huggingface.co/LiquidAI/LFM3-1.7B-GGUF#nvfp4-gguf) specifies b12088 or newer for this file.

The LFM benchmark used 792 uncached prompt tokens, 256 generated tokens, Thinking enabled, temperature zero, a 262,144-token context allocation, FP16 KV, batch 512 and microbatch 128. Rates below are medians. They exclude model loading.

| Weights | Runs | Prompt tokens/s | Generated tokens/s |
| --- | ---: | ---: | ---: |
| NVFP4 | 4 | 9,414 | 266.1 |
| BF16 | 3 | 4,898 | 136.0 |

## Earlier runtime checks

Validated on Linux x64 with an NVIDIA RTX PRO 5000 Blackwell Laptop GPU (24 GiB, SM120), using the unmodified official llama.cpp b11960 CUDA 12.8 release.

- All 13 automated tests passed: model identification, GGUF quantization metadata, complete/missing shards, projector discovery and ambiguity, saved settings, real React file selection, DSH request conversion, endpoint authentication, installer reuse/corruption/cancellation, and plugin lifecycle.
- A fresh isolated package installation imported both official BF16 models, discovered the VL projector, and saved settings. No other inference plugin is a dependency.
- Real BF16 text and image generations passed through the DSH/PiAi adapter. VL identified intentionally overlapping panels in a layout fixture.
- All nine exposed same-K/V formats loaded and generated: FP16, BF16, FP32, Q8_0, Q5_0, Q5_1, Q4_0, Q4_1, IQ4_NL. Mixed Q8_0/Q4_0 also generated. Other mixed combinations and other backends were not exhaustively tested.
- Ordinary Q4_0 test conversions of both models loaded and passed arithmetic/layout checks in the default Thinking mode. Direct mode gave incorrect answers in those Q4_0 checks. Official QAD quantizations were not tested. Quantization and thinking mode can affect answer quality; a successful load is not a quality guarantee.
- A native tool call reached DSH as `inspect_layout({})`. Unauthenticated engine requests returned HTTP 401. Cancellation released the active request lease, and owned engines stopped cleanly.
- The installer downloaded and verified the official server/CUDA archives and installed their private library closure. No inference engine was patched or compiled.

## BF16 throughput sample

792 uncached input tokens and 256 generated tokens; temperature 0, Thinking enabled, FP16/FP16 KV, eight CPU threads, batch 512, microbatch 128, native GPU memory fitting.

| Model      | Allocated context | Prefill tok/s | Decode tok/s |
| ---------- | ----------------: | ------------: | -----------: |
| LFM3-1.7B  |           262,144 |         4,998 |        130.0 |
| LFM3-VL-2B |           128,000 |         5,206 |        125.9 |

These are short text samples at the listed context allocation. They do not measure a filled full-context conversation, vision-encoder throughput, or general model quality.

Linux CUDA is qualified here. CPU and Apple Silicon installation paths are implemented but have not been qualified with real inference. Other platforms can supply a compatible server executable.
