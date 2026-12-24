# ToolHive developer guide

This is the front-end for ToolHive, an Electron application built with React,
TypeScript, and Vite.

## Getting started

This project uses [pnpm](https://pnpm.io/) as the package manager.

It is recommended to use a Node.js version manager like `nvm` or `fnm`. The
required Node.js version is specified in the `.nvmrc` file (which points to the
latest LTS version).

> [!IMPORTANT] Make sure the Docker daemon is running before you start, as it is
> required by ToolHive.

To get started, follow these steps:

1. **Install dependencies**:

   ```bash
   pnpm install
   ```

2. **Make sure thv is downloaded and runs properly**:

   ```bash
   pnpm thv
   ```

   This command needs to be run once to build the application before starting
   the development server.

3. **Start the development server**:

   ```bash
   pnpm run start
   ```

   This will start the Electron application with hot reload for the renderer
   process.

## Available scripts

Here are the most common scripts you will use during development:

- `pnpm run start`: Starts the development server with hot reload.
- `pnpm run lint`: Lints the code using ESLint.
- `pnpm run format`: Formats the code with Prettier.
- `pnpm run type-check`: Runs TypeScript type checking.
- `pnpm run test`: Runs tests using Vitest.
- `pnpm run test:coverage`: Runs tests with coverage.
- `pnpm run thv`: Run the same `thv` binary that the dev server uses

### End-to-end tests

E2E tests use Playwright to test the packaged Electron application.

- `pnpm run e2e`: Packages the app and runs e2e tests. Use this for a full test
  run from scratch.
- `pnpm run e2e:prebuilt`: Runs e2e tests against an already packaged app in
  `out/`. Use this when iterating on tests without rebuilding.
- Detailed E2E guide: `docs/e2e-testing.md`

### Testing deep links

See the
[deep link design document](https://docs.google.com/document/d/1Y-tYsIl98DPHKdCNsbuvtZeb0VUq41cTxQfGQElbS9c)
for background and rationale.

The app registers the `toolhive-gui://` protocol for deep linking. Deep links
follow the format:

```
toolhive-gui://<version>/<intent>?<params>
```

Example deep links:

```
toolhive-gui://v1/open-registry-server-detail?serverName=fetch
toolhive-gui://v1/open-registry-server-detail?serverName=time
```

#### Linux

Register the protocol handler (builds a `.deb`, extracts and installs the
`.desktop` file system-wide):

```bash
pnpm run deeplink:registerTestLinuxProtocolHandler
```

Once registered, you can open deep links from the browser or with `xdg-open`:

```bash
xdg-open "toolhive-gui://v1/open-registry-server-detail?serverName=fetch"
```

You can check whether the protocol handler is registered with:

```bash
xdg-mime query default x-scheme-handler/toolhive-gui
```

### Building and packaging

- `pnpm run package`: Packages the application for the current platform.
- `pnpm run make`: Creates distributable packages for the application.

### API client generation

- `pnpm run generate-client`: Fetches the latest OpenAPI specification and
  generates the API client.
- `pnpm run generate-client:nofetch`: Generates the API client from the existing
  local OpenAPI specification.

## Project structure

The project is structured as a typical Electron application:

- `main/`: Contains the code for the Electron main process.
- `preload/`: Contains the preload scripts for the Electron renderer process.
- `renderer/`: Contains the React application for the renderer process. This is
  where the UI components live.

## Environment variables

> [!IMPORTANT]  
> Electron applications can be decompiled, so do not store sensitive information
> in runtime environment variables. Use secure methods to handle sensitive data.

The project uses environment variables for configuration.

You can set these in a `.env` file in the root directory when developing
locally. The `.env.example` file provides a template for the required variables.

For building and deploying the application, these should be configured in Github
actions secrets/variables (as appropriate).

To expose environment variables at _**run time**_, you need to prefix them with
`VITE_`. This will make them available on `import.meta.env` (**not**
`process.env`))

For example, if you want to expose a variable named `API_URL`, you should define
it as `VITE_API_URL` in the `.env` file (locally) or in the CI environment.

| Variable                    | Required | Build-time | Run-time | Description                                                                                           |
| --------------------------- | -------- | ---------- | -------- | ----------------------------------------------------------------------------------------------------- |
| `VITE_SENTRY_DSN`           | `false`  | `true`     | `true`   | Sentry DSN. The URL that events are posted to.                                                        |
| `VITE_ENABLE_AUTO_DEVTOOLS` | `false`  | `false`    | `true`   | Enable automatic opening of DevTools in development mode. Set to `true` to enable.                    |
| `SENTRY_AUTH_TOKEN`         | `false`  | `true`     | `false`  | Sentry authentication token. Used for sourcemap uploads at build-time to enable readable stacktraces. |
| `SENTRY_ORG`                | `false`  | `true`     | `false`  | Sentry organization. Used for sourcemap uploads at build-time to enable readable stacktraces.         |
| `SENTRY_PROJECT`            | `false`  | `true`     | `false`  | Sentry project name. Used for sourcemap uploads at build-time to enable readable stacktraces.         |

## Developer notes: Simulating OS design variants

The app renders different window chrome depending on the platform — macOS uses
the system traffic-light buttons and extra left padding, while Windows/Linux
renders custom min/max/close controls.

To test either layout without switching machines, use the `OsDesign` helper
exposed on `window` in the renderer DevTools console:

```js
OsDesign.setMac() // macOS layout (traffic-light padding, no custom controls)
OsDesign.setWindows() // Windows/Linux layout (custom min/max/close buttons)
OsDesign.reset() // restore the real platform detection
OsDesign.current() // log the currently active variant
```

Each `set*` call writes to `sessionStorage` and reloads the page. The override
is scoped to the current session and does not affect any behavioural logic (file
paths, networking flags, etc.) — only the visual layout.

> **Tip:** Open DevTools with `Ctrl+Shift+I` (or `Cmd+Option+I` on macOS), then
> run the commands in the Console tab.

## Developer notes: Using a custom thv binary (dev only)

The studio talks to its managed `thv` over a UNIX domain socket on macOS/Linux
and a Windows named pipe on Windows. To test the UI with a custom `thv` binary,
run it manually with the same `--socket` flag the studio uses internally and
point the studio at it via `THV_SOCKET`:

1. Start your custom `thv` binary with the serve command:

   **macOS / Linux**

   ```bash
   thv serve \
     --openapi \
     --socket=/tmp/thv-dev.sock
   ```

   **Windows (PowerShell)**

   ```powershell
   thv.exe serve `
     --openapi `
     --socket='\\.\pipe\thv-dev'
   ```

2. Set `THV_SOCKET` and start the dev server:

   ```bash
   THV_SOCKET=/tmp/thv-dev.sock pnpm start
   ```

   On Windows:

   ```powershell
   $env:THV_SOCKET = '\\.\pipe\thv-dev'; pnpm start
   ```

The UI displays a banner with the socket / pipe path when `THV_SOCKET` is set.
This works in development mode only; packaged builds use the embedded binary and
an auto-generated per-process socket path.

## Code signing

Supports macOS, Windows, and Linux Flatpak code signing. macOS uses Apple
certificates. Windows uses Azure Trusted Signing (preferred) with a DigiCert
KeyLocker fallback during the migration. Linux Flatpak publishing uses GPG
signing via AetherPak.

### Local development

#### macOS

Optional: Set `MAC_DEVELOPER_IDENTITY` in `.env` to use a specific certificate:

```text
MAC_DEVELOPER_IDENTITY="Developer ID Application: Your Name (TEAM123)"
```

Local signing is not required for development.

### CI/CD

All release signing and publishing runs exclusively in
[`on-release.yml`](../.github/workflows/on-release.yml) inside the protected
`release` GitHub environment (Settings → Environments → `release`), which
enforces required reviewer approvals (with self-review and admin bypass
disabled) and restricts deployments to `v*` tags on commits merged into `main`.
All signing secrets, AWS/CloudFront variables, and OIDC trust policies are
scoped to the `release` environment rather than repository scope.

#### macOS Signing

Requires these environment secrets on `release`:

- `APPLE_CERTIFICATE` - Base64 encoded .p12 certificate
- `APPLE_CERTIFICATE_PASSWORD` - Certificate password
- `KEYCHAIN_PASSWORD` - Temporary keychain password
- `APPLE_API_KEY` - Base64 encoded .p8 API key
- `APPLE_ISSUER_ID` - Apple API Issuer ID
- `APPLE_KEY_ID` - Apple API Key ID

#### Windows Signing (Azure Trusted Signing)

Authentication uses OIDC workload identity federation — no client secret is
stored in the repo. The release job runs in the `release` GitHub environment
(its federated credential subject is
`repo:stacklok/toolhive-studio:environment:release`), and the six values below
must be stored as **environment secrets** on `release` (Settings → Environments
→ `release`):

- `AZURE_ARTIFACT_SIGNING_CLIENT_ID` - Service principal client ID
- `AZURE_ARTIFACT_SIGNING_TENANT_ID` - Azure AD tenant ID
- `AZURE_ARTIFACT_SIGNING_SUBSCRIPTION_ID` - Azure subscription ID
- `AZURE_ARTIFACT_SIGNING_ENDPOINT` - Trusted Signing account endpoint URL
- `AZURE_ARTIFACT_SIGNING_ACCOUNT_NAME` - Trusted Signing account name
- `AZURE_ARTIFACT_SIGNING_CERTIFICATE_PROFILE_NAME` - Certificate profile name

The
[`setup-azure-trusted-signing`](../.github/actions/setup-azure-trusted-signing/action.yml)
composite action handles Azure login (OIDC), installs the Azure Code Signing
DLib, and writes the `metadata.json` consumed by `signtool.exe`. Electron Forge
picks this up through
[`utils/windows-sign-azure.ts`](../utils/windows-sign-azure.ts) and signs the
app + installer during `pnpm run make` / `pnpm run publish`.

Where it's wired up today:

- [`on-release.yml`](../.github/workflows/on-release.yml) — **prerelease** tags
  only (`*-alpha`, `*-beta`, `*-rc`). Stable releases still sign via DigiCert
  until the Azure flow is validated end-to-end on prereleases.

#### Windows Signing (DigiCert KeyLocker — legacy fallback)

Kept for stable releases while Azure Trusted Signing is validated on
prereleases. Used by [`on-release.yml`](../.github/workflows/on-release.yml)
when `github.event.release.prerelease != true`. Remove the step and the
[`setup-windows-codesign`](../.github/actions/setup-windows-codesign/action.yml)
action once stable releases are also migrated. Requires these environment
secrets on `release`:

- `SM_HOST` - DigiCert KeyLocker host URL
- `SM_API_KEY` - DigiCert KeyLocker API key
- `SM_CLIENT_CERT_FILE_B64` - Base64 encoded client certificate (.p12)
- `SM_CLIENT_CERT_PASSWORD` - Client certificate password
- `SM_CODE_SIGNING_CERT_SHA1_HASH` - SHA1 fingerprint of the code signing
  certificate

`forge.config.ts` prefers Azure Trusted Signing when its env vars are present,
and falls back to DigiCert when `SM_HOST` + `SM_API_KEY` are set. If neither is
configured the build produces unsigned artifacts.

#### Linux Flatpak Signing (GPG)

The Linux rows of `build-and-release` in
[`on-release.yml`](../.github/workflows/on-release.yml) push and GPG-sign the
Flatpak OCI images (`publish-oci` with `signing: gpg`) inside the protected
`release` environment, then pass the signed `_records` and exported public key
to `publish-flatpak` (`publish-site` with `signing: gpg`). This enforces GPG
signing (failing fast if the key is missing) while requiring only a single
`release` environment approval per workflow run. Requires these environment
secrets on `release`:

- `AETHERPAK_GPG_PRIVATE_KEY` - ASCII-armored GPG private key used to sign
  Flatpak OCI images and export the public key (`sigs/key.asc` and
  `.flatpakrepo`)
- `AETHERPAK_GPG_PRIVATE_KEY_PASSPHRASE` - Passphrase for the GPG private key
  (if passphrase-protected)

## ESLint configuration

The project uses ESLint with `typescript-eslint` for linting TypeScript code.
The configuration is in the `eslint.config.mjs` file. It includes rules for
React hooks and React Refresh.

## Code of conduct

This project adheres to the [Contributor Covenant](../CODE_OF_CONDUCT.md) code
of conduct. By participating, you are expected to uphold this code. Please
report unacceptable behavior to
[code-of-conduct@stacklok.dev](mailto:code-of-conduct@stacklok.dev).

---

## Contributing

We welcome contributions and feedback from the community!

- 🐛 [Report issues](https://github.com/stacklok/toolhive-studio/issues)
- 💬 [Join our Discord](https://discord.gg/stacklok)
- 🤝 [Contributing guide](../CONTRIBUTING.md)

If you have ideas, suggestions, or want to get involved, check out our
contributing guide or open an issue. Join us in making ToolHive even better!

---

## License

This project is licensed under the [Apache 2.0 License](./LICENSE).
