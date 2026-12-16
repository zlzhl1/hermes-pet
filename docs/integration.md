# Integrating Hermes Pet into Hermes Desktop

Hermes Pet v0.1 is a source integration for a compatible Windows Electron host. The upstream Desktop plugin SDK alone does not provide the full native window host used here. Pin a reviewed revision. Do not run an automatic patcher against an installed client.

## Source boundaries

- `desktop/electron/video-pet-library.ts` owns profile-scoped imports, settings and media lookup. The role parser accepts JSONC and named WebM files.
- `desktop/electron/video-pet-windows.ts` provides the native host. Supply the primary window, scoped encryption, renderer URL, preload path, strings, logging and tray refresh callbacks.
- `desktop/electron/video-pet-bridge.ts` exports the typed renderer bridge. Load it in the Electron preload only. Keep isolation and sandboxing enabled.
- `desktop/src/` mirrors the host's React source layout. It depends on the host's router, UI, stores, gateway and profile services. Renderer tests here belong in the host test runner.
- `desktop/scripts/video-pet-standalone/` contains a smaller offline player. The player can open an authorized loopback viewer from a compatible host with `--connect`. Treat the temporary URL as a secret. Do not publish it or paste it in issue reports.

## Host wiring

1. Import the reviewed modules at their matching paths in a separate host checkout. Compare shared helpers (`pet-window.ts`, `media-range.ts`, `notification-registry.ts`) with the host version before touching them. Keep the host's own entry points.
2. Bundle the browser entry `video-pet-browser.ts` as an IIFE. Supply its text and the upstream MIT notice as `__VIDEO_PET_PLAYER__` and `__VIDEO_PET_LICENSE__` to the main-process build, as in `tools/build.mjs`. Bundle Cordis with the host.
3. Register `VIDEO_PET_SCHEME` as a privileged scheme before Electron becomes ready. Create the window manager with `createVideoPetWindows` and call its `install()` once the app is ready. Retain sender-frame validation. Dispose resources during shutdown.
4. Add `videoPets: videoPetBridge` to the existing isolated `hermesDesktop` bridge and declare the matching `VideoPetBridge` type. Avoid exposing generic IPC.
5. Route the video, bubble and panel window kinds through `mountNativePet`. Mount the pet surface, settings, profile activation and session hooks in the primary renderer. Keep calls scoped to the active connection and profile. Connect chat and speech through the host services.
6. Connect the tray menu, recall, main-window restore and `createVideoPetStartup` callbacks. `--pet-only` hides the primary window when the tray and a visible desktop pet are available. The process remains running.
7. An optional, separately authorized role may be placed at `resources/video-pet-default/config.jsonc` with its media. Only a new local default profile without a saved pet list is seeded. Reopening a saved empty list must not reinstall a deleted role.

## Versioned role plugins

Supply an ordered `bundledRoles()` array of `{ key, version, config, primary? }` and a
`roleProgram(key, version)` resolver on the window manager. Return only the exact
installed version as `{ api: 1, key, version, source }`. The optional first primary
role adopts a matching legacy default instance. A saved removal is respected.
After staging and validating an update, switch the resolver and call
`syncRole(role, false)`. Pass true only on explicit restore. The host owns
distribution, integrity checks, previous versions and rollback.

Bundle the pinned QuickJS dependencies in the renderer. Each instance runs a
synchronous script in a separate QuickJS context. No DOM, Node, network or host
IPC is provided to the guest. Inputs and outputs are JSON. A minimal program is

```js
globalThis.createPetPlugin = (pet, saved) => {
  let count = Number(saved) || 0
  return (event, value) => {
    if (event === 'menu') return { menu: [{ label: 'Count', command: 'count' }] }
    if (event === 'command' && value === 'count') return { message: String(count) }
    if (event === 'next') return { clip: pet.cues.idle[0], storage: String(++count) }
    return {}
  }
}
```

Input fields are id, clips (names), cues, groups, events and weights. Handle
`mount`, `tick`, `started(name)`, `next({ended, facing, fixed})`, `select(names)`,
`map(name)`, `menu` and `command(string)`. Return an empty object to delegate.
Use `names` for cue subsets and `clip` for installed media. Menu items have a label
and either a command or children. The optional panel is host-rendered text,
buttons and local clip previews (see video-pet-plugin-panel.ts). Storage is an
opaque string per instance, shared across versions. Keep its format backward
compatible. A failed handler disables the instance plugin until remount.

## Release checks

Validate fresh start, hidden-window fallback, removal, restart, profile isolation, two-screen drag and recall against the host build. Exercise model features with an isolated account. Keep the HTTP compatibility service opt-in and on loopback. Treat third-party extensions as executable code.

Distribute the project license, NOTICE, both upstream MIT notices and any required dependency notices with your build. If bundling Electron, FFmpeg or role assets, review their licenses separately.
