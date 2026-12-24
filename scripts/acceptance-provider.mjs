import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";

registerHooks({
  resolve(specifier, context, resolve) {
    if (specifier === "server-only") return { url: pathToFileURL(process.cwd() + "/server-only.cjs").href, shortCircuit: true };
    return resolve(specifier, context);
  },
});

const nativeFetch = globalThis.fetch;
globalThis.fetch = async (input, options) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.origin === "https://registry.npmjs.org") return Response.json({}, { status: 503 });
  if (url.hostname === "api.higgsfield.ai" && url.pathname.startsWith("/estimate/") && options?.method === "POST") {
    console.log("[acceptance] mock estimate");
    return Response.json({ usd: 0.1, pricing_description: "fixture" });
  }
  if (["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) return nativeFetch(input, options);
  console.error("[acceptance] outbound request blocked");
  throw new Error("External requests are forbidden during acceptance");
};
