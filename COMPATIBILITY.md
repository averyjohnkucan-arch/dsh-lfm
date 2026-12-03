# DeepSeek Harness RC4 and RC5

Version 0.1.6 supports Harness 0.2.2-rc.4 and 0.2.2-rc.5 with Node.js 24.9 or newer. The following notes describe validation of the previous release.

# DSH compatibility — 0.1.1

Reviewed on November 14, 2026 against DSH **0.2.2-rc.1**, Cordis **4.1.0** and Schemastery **3.19.0**. Dependency declarations and lockfiles target the current host instead of pulling in the older DSH/Cordis API generation.

Made the existing disabled-thinking choice consistently display as Off. Verified its current DSH adapter and HTTP controls.

DSH 0.2.2 declares Node 24.9 or newer. Compatibility checks cover the existing Node 22.22 installation as well as an isolated Node 24 runtime; the user’s system runtime was not changed. CI uses Node 24. Model servers, CUDA kernels and optional large model downloads are outside this source/API compatibility check; request serialization and scheduler tests use controlled local fixtures where appropriate.

The GitHub update does not replace an already-installed plugin automatically. Update the plugin through DSH to use this release, preserving its saved settings and model profiles.

## RC5 verification for 0.1.6

On Node 24.22.3, the package passed all 16 tests, the browser build and the syntax checks. The stock Harness 0.2.2-rc.5 CLI installed the packed archive in an empty web profile. After boot, the plugin manager reported an active LFM component and its authenticated settings action returned the profile list.
