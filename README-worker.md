# Cloudflare Worker (TinyGo + WASM) for cloudflare-cors

This directory contains a Cloudflare Worker that uses a TinyGo-compiled WASM module to validate and normalize requests for the CORS proxy.

## Structure

- `wasm/proxy_wasm.go` – TinyGo entrypoint compiled to `proxy.wasm`.
- `worker.js` – Cloudflare Worker that loads `proxy.wasm`, validates the request via WASM, then proxies using `fetch`.
- `wrangler.toml` – Wrangler configuration for building and deploying the Worker.

## Requirements

- TinyGo installed (https://tinygo.org/)
- Cloudflare Wrangler CLI installed (https://developers.cloudflare.com/workers/wrangler/)

## Build

From the project root:

```bash
tinygo build -o proxy.wasm -target=wasi ./wasm
```

Wrangler will also run this automatically via the `[build]` section in `wrangler.toml` when you run `wrangler dev` or `wrangler deploy`.

## Local dev (Cloudflare Worker)

From the project root:

```bash
wrangler dev
```

This will:

- Build `proxy.wasm` via TinyGo.
- Start a local Worker dev server.

Example request in dev:

```bash
curl "http://127.0.0.1:8787/v1/proxy?quest=codetabs.com"
```

## Deploy

From the project root:

```bash
wrangler deploy
```

Wrangler will:

- Build `proxy.wasm` with TinyGo using the configured build command.
- Upload `worker.js` and `proxy.wasm` as your Worker.

After deployment, your API will be available at:

```text
https://<your-worker-subdomain>.workers.dev/v1/proxy?quest=...
```

The WASM module performs the same style of validation as the original Go server (method, path, `quest` param), then the Worker performs the actual proxy and adds permissive CORS headers.
