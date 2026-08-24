# Fixed release toolchain

| Tool | Version | Purpose |
|---|---:|---|
| Blender | 5.2.0 LTS | Source `.blend` generation and GLB export/import smoke test |
| glTF Transform CLI | 4.4.2 | Meshopt optimization and inspection |
| Khronos glTF Validator | 2.0.0-dev.3.10 | GLB conformance gate |
| Meshoptimizer | 1.2.0 | Meshopt codec used by glTF Transform and GLTFLoader |
| Khronos KTX-Software | 4.4.2 | KTX2/UASTC texture pipeline |

The KTX macOS arm64 package is stored outside the repository and installed at
`/Users/oliviacarter/.local/opt/ktx-4.4.2`. Its verified package SHA-256 is:

```text
500bd8f9d63358c3f3a0d83b724c8574436a72c37dc0e4bad90ec1ca38032c3c
```

The project never mutates `public/assets/3d/source/*.glb`. Deployable files are
written to `public/assets/3d/optimized/` and recorded with their own SHA-256
entries in `public/assets/3d/3d-asset-manifest.json`.
