// Cloudflare Worker implementation of the codetabs CORS proxy,
// mirroring the behaviour of the Go Router and doProxyRequest.

function corsHeaders(extra = {}) {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "*",
    ...extra,
  };
}

function removeProtocolFromURL(url) {
  if (url.startsWith("https://")) return url.slice(8);
  if (url.startsWith("https:/")) return url.slice(7);
  if (url.startsWith("http://")) return url.slice(7);
  if (url.startsWith("http:/")) return url.slice(6);
  return url;
}

function badRequestResponse() {
  const validFormat =
    "Bad request, valid format is 'api.codetabs.com/v1/{service}?{param}=value' .Please read our docs at https://codetabs.com";
  return new Response(
    JSON.stringify({ Error: validFormat }),
    {
      status: 400,
      headers: corsHeaders({ "Content-Type": "application/json" }),
    },
  );
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders(),
      });
    }

    const url = new URL(request.url);
    const path = url.pathname.toLowerCase();

    // Root info endpoint
    if (path === "/" || path === "") {
      return new Response(
        JSON.stringify({
          service: "codetabs-cors",
          docs: "https://codetabs.com",
        }),
        {
          status: 200,
          headers: corsHeaders({ "Content-Type": "application/json" }),
        },
      );
    }

    // Global health endpoint
    if (path === "/health") {
      return new Response(JSON.stringify({ status: "ok" }), {
        status: 200,
        headers: corsHeaders({ "Content-Type": "application/json" }),
      });
    }

    const parts = path.split("/").slice(1); // drop leading ""
    if (parts.length > 0 && parts[parts.length - 1] === "") {
      parts.pop();
    }

    if (parts.length < 2 || parts[0] !== "v1") {
      return badRequestResponse();
    }

    if (request.method !== "GET") {
      return badRequestResponse();
    }

    // /v1/health service
    if (parts[1] === "health") {
      return new Response(JSON.stringify({ status: "ok" }), {
        status: 200,
        headers: corsHeaders({ "Content-Type": "application/json" }),
      });
    }

    // /v1/google.com/search/ -> proxy to https://www.google.com/search with same querystring
    if (parts[1] === "google.com" && (parts[2] === "search" || parts[2] === "search" && parts.length >= 3)) {
      const searchParams = url.searchParams;
      const googleUrl = new URL("https://www.google.com/search");
      for (const [key, value] of searchParams.entries()) {
        googleUrl.searchParams.append(key, value);
      }

      let upstream;
      try {
        upstream = await fetch(googleUrl.toString(), { method: "GET" });
      } catch (e) {
        const msg = `${googleUrl.toString()} is not a valid resource`;
        return new Response(JSON.stringify({ Error: msg }), {
          status: 400,
          headers: corsHeaders({ "Content-Type": "application/json" }),
        });
      }

      const contentType = upstream.headers.get("Content-Type") || "";

      if (contentType.includes("application/json")) {
        const data = await upstream.json().catch(() => null);
        if (data !== null) {
          return new Response(JSON.stringify(data), {
            status: 200,
            headers: corsHeaders({ "Content-Type": "application/json" }),
          });
        }
      }

      if (contentType.includes("application/xml")) {
        const body = await upstream.text();
        return new Response(body, {
          status: 200,
          headers: corsHeaders({ "Content-Type": "application/xml" }),
        });
      }

      const headers = corsHeaders();
      if (contentType) {
        headers["Content-Type"] = contentType;
        if (contentType.startsWith("text/")) {
          headers["Content-Type"] = "text/plain";
        }
      }

      return new Response(upstream.body, {
        status: upstream.status,
        headers,
      });
    }

    // /v1/youtube.com/results -> proxy to https://www.youtube.com/results with same querystring
    if (parts[1] === "youtube.com" && parts[2] === "results") {
      const searchParams = url.searchParams;
      const ytUrl = new URL("https://www.youtube.com/results");
      for (const [key, value] of searchParams.entries()) {
        ytUrl.searchParams.append(key, value);
      }

      let upstream;
      try {
        upstream = await fetch(ytUrl.toString(), { method: "GET" });
      } catch (e) {
        const msg = `${ytUrl.toString()} is not a valid resource`;
        return new Response(JSON.stringify({ Error: msg }), {
          status: 400,
          headers: corsHeaders({ "Content-Type": "application/json" }),
        });
      }

      const contentType = upstream.headers.get("Content-Type") || "";

      if (contentType.includes("application/json")) {
        const data = await upstream.json().catch(() => null);
        if (data !== null) {
          return new Response(JSON.stringify(data), {
            status: 200,
            headers: corsHeaders({ "Content-Type": "application/json" }),
          });
        }
      }

      if (contentType.includes("application/xml")) {
        const body = await upstream.text();
        return new Response(body, {
          status: 200,
          headers: corsHeaders({ "Content-Type": "application/xml" }),
        });
      }

      const headers = corsHeaders();
      if (contentType) {
        headers["Content-Type"] = contentType;
        if (contentType.startsWith("text/")) {
          headers["Content-Type"] = "text/plain";
        }
      }

      return new Response(upstream.body, {
        status: upstream.status,
        headers,
      });
    }

    const quest = url.searchParams.get("quest") || "";
    if (!quest || parts.length !== 2 || parts[1] !== "proxy") {
      return badRequestResponse();
    }

    const target = "http://" + removeProtocolFromURL(quest);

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

    // Mirror original behaviour: JSON/XML detection, else pass-through with text/plain for text/*.
    if (contentType.includes("application/json")) {
      const data = await upstream.json().catch(() => null);
      if (data !== null) {
        return new Response(JSON.stringify(data), {
          status: 200,
          headers: corsHeaders({ "Content-Type": "application/json" }),
        });
      }
    }

    if (contentType.includes("application/xml")) {
      const body = await upstream.text();
      return new Response(body, {
        status: 200,
        headers: corsHeaders({ "Content-Type": "application/xml" }),
      });
    }

    const headers = corsHeaders();
    if (contentType) {
      headers["Content-Type"] = contentType;
      if (contentType.startsWith("text/")) {
        headers["Content-Type"] = "text/plain";
      }
    }

    return new Response(upstream.body, {
      status: upstream.status,
      headers,
    });
  },
};
