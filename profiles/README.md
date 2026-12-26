# Portable LFM3 Model Profiles

Portable `dsh-local-model` v1 manifests for DeepSeek Harness (`dsh-lfm`), exported with verified GGUF byte sizes and MD5 hashes (no weights or credentials).

| Profile | Artifact | Context | KV | Reasoning Modes | File |
| :--- | :--- | ---: | :---: | :--- | :--- |
| **LFM3-1.7B-BF16** | `LFM3-1.7B-BF16.gguf` | 262,144 | `f16/f16` | Math/Sci - Creative, Code/Tools - Rigid | [`lfm3-1.7b-bf16.json`](lfm3-1.7b-bf16.json) |
| **LFM3-1.7B-NVFP4** | `LFM3-1.7B-NVFP4.gguf` | 262,144 | `f16/f16` | Math/Sci - Creative, Code/Tools - Rigid | [`lfm3-1.7b-nvfp4.json`](lfm3-1.7b-nvfp4.json) |

## Quick Import

In **DSH → Settings → Models → LFM → Import config**, select a `.json` file from this folder and point it at the directory containing your LFM3 `.gguf` file(s).
