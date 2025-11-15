// Cloudflare Worker wrapper around the TinyGo-compiled WASM module.
// The WASM module exports a function `Handle(len uint32) uint32` and uses
// a shared linear memory buffer starting at offset 0.

const encoder = new TextEncoder();
const decoder = new TextDecoder();

let wasmInstance;
let wasmMemory;
let initPromise;

async function initWasm() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    // In a Cloudflare Worker (modules syntax), new URL("proxy.wasm", import.meta.url)
    // is resolved at build time by Wrangler and bundled as a static asset.
    const wasmUrl = new URL("./proxy.wasm", import.meta.url);

    let result;
    if (WebAssembly.instantiateStreaming) {
      result = await WebAssembly.instantiateStreaming(fetch(wasmUrl), {});
    } else {
      const resp = await fetch(wasmUrl);
      const bytes = await resp.arrayBuffer();
      result = await WebAssembly.instantiate(bytes, {});
    }

    wasmInstance = result.instance || result;
    wasmMemory = wasmInstance.exports.memory;
  })();
  return initPromise;
}

async function handleThroughWasm(request) {
  await initWasm();

  const url = new URL(request.url);
  const payload = {
    method: request.method,
    path: url.pathname,
    query: url.search,
  };

  const inputBytes = encoder.encode(JSON.stringify(payload));
  const memoryView = new Uint8Array(wasmMemory.buffer);

  if (inputBytes.length > memoryView.length) {
    throw new Error("Request too large for WASM buffer");
  }

  memoryView.set(inputBytes, 0);

  const handle = wasmInstance.exports.Handle;
  const outLen = handle(inputBytes.length);

  const outBytes = memoryView.subarray(0, outLen);
  const outJSON = decoder.decode(outBytes);
  const res = JSON.parse(outJSON || "{}");

  return res;
}

function corsHeaders(extra = {}) {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "*",
    ...extra,
  };
}

export default {
  async fetch(request) {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders(),
      });
    }

    let wasmResult;
    try {
      wasmResult = await handleThroughWasm(request);
    } catch (e) {
      return new Response(JSON.stringify({ Error: "Internal error" }), {
        status: 500,
        headers: corsHeaders({ "Content-Type": "application/json" }),
      });
    }

    if (!wasmResult || !wasmResult.ok) {
      const status = wasmResult && wasmResult.status ? wasmResult.status : 400;
      const msg = wasmResult && wasmResult.error ? wasmResult.error : "Bad request";
      return new Response(JSON.stringify({ Error: msg }), {
        status,
        headers: corsHeaders({ "Content-Type": "application/json" }),
      });
    }

    const target = wasmResult.target;
    if (!target) {
      return new Response(JSON.stringify({ Error: "No target URL" }), {
        status: 400,
        headers: corsHeaders({ "Content-Type": "application/json" }),
      });
    }

    let upstream;
    try {
      upstream = await fetch(target, { method: "GET" });
    } catch (e) {
      const msg = `${target} is not a valid resource`;
      return new Response(JSON.stringify({ Error: msg }), {
        status: 400,
        headers: corsHeaders({ "Content-Type": "application/json" }),
      });
    }

    const contentType = upstream.headers.get("Content-Type") || "";

    const headers = corsHeaders();
    if (contentType) {
      headers["Content-Type"] = contentType;
    }

    return new Response(upstream.body, {
      status: upstream.status,
      headers,
    });
  },
};
