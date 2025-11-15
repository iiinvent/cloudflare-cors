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

function debugResponse(route, target, searchParams) {
  const query = {};
  for (const [k, v] of searchParams.entries()) {
    query[k] = v;
  }
  return new Response(
    JSON.stringify({
      route,
      target,
      query,
    }),
    {
      status: 200,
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
    const debugMode = url.searchParams.get("debug") === "1";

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

      if (debugMode) {
        return debugResponse("google.com/search", googleUrl.toString(), searchParams);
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

    // /v1/{social}.com/... -> proxy to https://www.{social}.com/<rest-of-path> with same querystring
    if (["facebook.com", "instagram.com", "threads.com", "tiktok.com"].includes(parts[1])) {
      const domain = parts[1];
      const restPath = parts.slice(2).join("/");
      const base = `https://www.${domain}`;
      const targetUrl = restPath ? `${base}/${restPath}` : `${base}/`;

      const socialUrl = new URL(targetUrl);
      const searchParams = url.searchParams;
      for (const [key, value] of searchParams.entries()) {
        socialUrl.searchParams.append(key, value);
      }

      if (debugMode) {
        return debugResponse(`${domain}${restPath ? '/' + restPath : ''}`, socialUrl.toString(), searchParams);
      }

      let upstream;
      try {
        upstream = await fetch(socialUrl.toString(), { method: "GET" });
      } catch (e) {
        const msg = `${socialUrl.toString()} is not a valid resource`;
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

    // /v1/{domain}/... -> generic naked-domain proxy to http://{domain}/<rest-of-path> with same querystring
    // Example: /v1/example.com/?q=123 -> http://example.com/?q=123
    // More specific handlers (google.com, pinterest.com, etc.) are checked earlier and will match first.
    if (parts[1].includes(".")) {
      const domain = parts[1];
      const restPath = parts.slice(2).join("/");
      const base = `http://${domain}`;
      const targetUrl = restPath ? `${base}/${restPath}` : base;

      const genericUrl = new URL(targetUrl);
      const searchParams = url.searchParams;
      for (const [key, value] of searchParams.entries()) {
        genericUrl.searchParams.append(key, value);
      }

      if (debugMode) {
        return debugResponse(domain + (restPath ? '/' + restPath : ''), genericUrl.toString(), searchParams);
      }

      let upstream;
      try {
        upstream = await fetch(genericUrl.toString(), { method: "GET" });
      } catch (e) {
        const msg = `${genericUrl.toString()} is not a valid resource`;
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

    // /v1/pinterest.com/search/pins/ -> proxy to https://www.pinterest.com/search/pins with same querystring
    if (parts[1] === "pinterest.com" && parts[2] === "search" && parts[3] === "pins") {
      const searchParams = url.searchParams;
      const pinUrl = new URL("https://www.pinterest.com/search/pins");
      for (const [key, value] of searchParams.entries()) {
        pinUrl.searchParams.append(key, value);
      }

      if (debugMode) {
        return debugResponse("pinterest.com/search/pins", pinUrl.toString(), searchParams);
      }

      let upstream;
      try {
        upstream = await fetch(pinUrl.toString(), { method: "GET" });
      } catch (e) {
        const msg = `${pinUrl.toString()} is not a valid resource`;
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

    if (debugMode) {
      return debugResponse("proxy", target, url.searchParams);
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
