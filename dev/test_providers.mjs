// Node test of module/ai/providers.mjs against mock_ai.mjs, with Foundry's settings stubbed.
const store = { aiProvider: "grok", aiApiKey: "mock-test-key", aiBaseUrl: "http://localhost:30111/v1", aiModel: "grok-4.7", aiEffort: "low", aiModelCache: {}, aiUsageTotals: {} };
globalThis.game = { settings: { get: (_, k) => store[k], set: async (_, k, v) => { store[k] = v; } } };
globalThis.foundry = { utils: { deepClone: o => structuredClone(o) } };
globalThis.ui = { notifications: { warn() {}, info() {} } };
const P = await import(new URL(`file:///${process.argv[2].replace(/\\/g, "/")}/module/ai/providers.mjs`));
const schema = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false };
const out = {};
// 1. Grok: usage, xAI-billed cost, reasoning effort sent
let r = await P.generateStructured({ system: ["s"], prompt: "p", schema, name: "ping" });
out.grok = { info: P.usageInfo(r), cost: r.cost, exact: r.exact };
// 2. Anthropic usage + estimated cost
Object.assign(store, { aiProvider: "anthropic", aiBaseUrl: "http://localhost:30111", aiModel: "claude-opus-5-5" });
r = await P.generateStructured({ system: ["s"], prompt: "p", schema, name: "ping" });
out.anthropic = { info: P.usageInfo(r), cost: r.cost };
out.totals = store.aiUsageTotals;
// 3. Cancel a slow Grok call
Object.assign(store, { aiProvider: "grok", aiBaseUrl: "http://localhost:30112/v1", aiModel: "grok-4.7" });
const ctrl = new AbortController(); setTimeout(() => ctrl.abort(), 300);
try { await P.generateStructured({ system: ["s"], prompt: "p", schema, name: "ping", signal: ctrl.signal }); out.cancel = "NOT cancelled"; }
catch (e) { out.cancel = `${e.kind}: ${e.message}`; }
console.log(JSON.stringify(out, null, 1));
