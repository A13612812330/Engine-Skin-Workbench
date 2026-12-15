# Third-party components

The workbench preserves the license notices shipped with its bundled browser components:

- CodeMirror 5 and its modes/add-ons: MIT, `scripts/workbench/public/editor/LICENSE` (Marijn Haverbeke and contributors).
- Lucide icons: ISC, `scripts/workbench/public/editor/lucide-LICENSE`.
- fflate: MIT, `scripts/workbench/public/vendor/fflate.LICENSE` (Arjun Barrett).

Optional Python packages are installed separately, not bundled: UnityPy (MIT), pefile (MIT), py7zr (LGPL-2.1-or-later), Pillow (MIT-CMU), Requests (Apache-2.0), and msgpack (Apache-2.0). Their transitive dependencies retain their upstream licenses. See [adapter support and sources](references/adapters.md) and [Cocos format references](references/deep-collection.md).

Node.js, Python, Codex CLI, browsers and imported game assets are not distributed in this repository. The built-in demonstration is constructed by the workbench; no personal game packages, model output, account data or credentials are included.
