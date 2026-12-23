# LFM for DeepSeek Harness

Supports DeepSeek Harness 0.2.2-rc.4 and 0.2.2-rc.5 and Node.js 24.9 or newer. In **Plugins → Add plugin**, paste `https://github.com/averyjohnkucan-arch/dsh-lfm` and enable it.

## Move or back up a saved profile

1. Save your settings, then choose **Export config** on the model. When the file check finishes, choose **Download config JSON**.
2. On the destination computer, open **Import config**, choose the JSON and enter the folder containing your model weights. Choose **Find files and import profile**.
3. Select the imported profile in chat. Import creates a separate saved profile and uses size and full-file MD5 to match existing weights. The JSON contains settings and file identities. Keep the weight files separately.

GPU device numbers, ports, runtime paths and credentials are local to the destination.

A small local provider for **LiquidAI LFM3-1.7B** and **LFM3-VL-2B**. It accepts GGUF weight quantizations supported by the included llama.cpp release, including unquantized BF16 and FP16. Other model families and raw Safetensors are not accepted.

## Use

In DSH's **Add plugin** window, paste:

```text
https://github.com/averyjohnkucan-arch/dsh-lfm
```

1. Install this package in DSH, then open **Settings → Models → LFM**.
2. Click **Select model file**. Browse the DSH computer's folders or paste a GGUF path and click **Open**.
3. The plugin checks the model and its shards, saves a profile, and loads it. Model files stay in place.

For VL, place its matching `mmproj` GGUF beside the model or in an immediate subfolder. A single matching projector is selected automatically. If none is found, or several are found, Settings asks you to choose one. A projector can also have an arbitrary filename when selected manually.

## DFlash 2 speculative decoding (optional)

Both **LFM3-1.7B** and **LFM3-VL-2B** support LiquidAI's official GGUF DFlash 2 drafters (`LiquidAI/LFM3-1.7B-DFlash2-GGUF` and `LiquidAI/LFM3-VL-2B-DFlash2-GGUF`) on the pinned `llama.cpp b13642` runtime (`--spec-type draft-dflash2 --spec-draft-model ... --spec-draft-n-max N`).

1. Open **Settings → Models → LFM → Settings** on a saved profile.
2. Under **DFlash 2 drafter**, choose **Select drafter** and pick a matching DFlash 2 GGUF (for example `LFM3-1.7B-DFlash2-Q8_0.gguf`).
3. Optionally adjust **Max draft tokens** (default **7**, range **1–15**, validated against the drafter's `dflash.block_size - 1`). Click **Save** or **Save and benchmark**.

The plugin inspects the drafter's GGUF metadata (`general.architecture=dflash`, `dflash.conv_kernel_size`, `dflash.conv_group_size`, `dflash.selector_rank`, `dflash.selector_top_k`) to verify it is a genuine DFlash 2 drafter matching the target model family; DSpark drafters, foreign GGUFs, and mismatched target families are rejected. Profile export and import include the optional drafter file identity and `draftMax`.

Each quantization can have its own profile and editable name. The text model advertises text input; VL advertises text and image input through DSH's attachment service.

## Name a reasoning mode

Open **Settings → Models → LFM → Settings → Reasoning modes**. Choose **Add reasoning mode**, enter the label you want in chat, switch **Enable thinking** on or off, and set the sampling values and maximum output tokens. Click **Save reasoning mode**. Select that label from the chat reasoning picker for your next message. To use it automatically, choose it under **Default reasoning mode** and save.

LFM3-1.7B starts with **Math/Sci - Creative** and **Code/Tools - Rigid**, both with thinking enabled. Math/Sci uses Liquid’s math settings (temperature 1, top p 0.95, top k 20), with min p 0 and a neutral repeat penalty of 1. Code/Tools uses temperature 0.1, top p 1, top k 50, min p 0 and repeat penalty 1.1. You can rename, edit, or remove either mode. Vision profiles support the same editor. Profile export and import include your modes and default choice.

For LFM3-1.7B, **Thinking** averages the five sampling values from the Creative and Rigid presets. With their original settings that gives temperature **0.55**, top p **0.975**, top k **35**, min p **0**, and repeat penalty **1.05**. Edits to either preset update the midpoint, even after renaming it. Removing a preset uses its original sampling values in the calculation. Top k rounds to the nearest integer. Thinking uses the profile’s output limit.

Switching modes or saving only request settings keeps a loaded model in memory. Changing context, cache precision or engine placement can require a reload.

## Settings

- **Context:** defaults to the GGUF's native value, with smaller choices in 32,768-token increments. The official text GGUF specifies 262,144; the official VL GGUF specifies 128,000.
- **K/V cache precision:** the pinned engine's FP16, BF16, FP32, Q8, Q5, Q4 and IQ4 formats. These change the attention cache, not the weight file's quantization. The native engine validates format combinations on the selected backend.
- **Thinking / Direct:** defaults to Thinking; each chat request can select either. Liquid notes that asking the model to disable thinking is not always reliable.
- **DFlash 2 drafter:** optional matching DFlash 2 GGUF and **Max draft tokens** (`1–15`, default `7`).
- **Advanced:** native memory fitting or manual GPU layers, GPU index, threads, batch/microbatch size, output limit, sampling, port, and a custom compatible server executable. Liquid's general sampling defaults are supplied.

**Save and benchmark** runs native memory fitting if enabled, then measures prefill and decode throughput using native timing records. Rates appear during generation when the engine reports them, and the final measurement is saved with its settings. Changing performance settings invalidates that measurement. A short benchmark does not qualify full-context speed or answer quality. llama.cpp has no Strata Thorough tuner; this plugin does not invent one.

## Runtime and storage

The plugin downloads checksum-pinned, **unmodified official llama.cpp b13642** binaries directly from GitHub. This build supports LiquidAI’s [LFM3-1.7B-NVFP4 GGUF](https://huggingface.co/LiquidAI/LFM3-1.7B-GGUF#nvfp4-gguf). Import the GGUF as a model file and use the downloaded runtime. Installation is a cancellable background job with a Retry button. Linux x64 uses CUDA 12.8 when NVIDIA is available, otherwise CPU. Apple Silicon uses the official Metal build. Other systems can supply a compatible `llama-server` executable. Linux CUDA has been tested; other platforms have not been qualified here.

Profiles and the private runtime live in `$DSH_HOME/dsh-lfm`, or `~/.dsh/dsh-lfm`. Models and projectors stay at their selected paths. Native prompt caching operates inside the running server; this plugin does not claim persistent SSD conversation checkpoints.

Only plugin-owned engines are stopped. An active model in another GPU process must be unloaded before a conflicting load. DSH's shared model scheduler handles cooperating providers. Settings actions and inference endpoints require local owner credentials; servers bind to localhost.

## Development

Node 24.9+; peer dependencies support Harness RC4 and RC5. Run `npm install`, `npm test`, and `npm run check`. The plugin has no Python or compilation requirement. Tests use synthetic GGUF headers and an isolated DOM; native integration validation is recorded separately.

Sources: [text model](https://huggingface.co/LiquidAI/LFM3-1.7B), [vision model](https://huggingface.co/LiquidAI/LFM3-VL-2B), [runtime release](https://github.com/ggml-org/llama.cpp/releases/tag/b13642). The bounded GGUF reader and process/job helpers were adapted from the MIT-licensed [dsh-dory](https://github.com/averyjohnkucan-arch/dsh-dory) plugin. Neither Strata nor NInfer is a dependency.

See [validation notes](docs/validation.md) for the tested hardware, measurements, and limitations.
