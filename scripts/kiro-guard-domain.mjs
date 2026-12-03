// Kiro PreToolUse hook (.kiro/hooks/guard-domain.json). Reads the hook's JSON from stdin; what it prints goes to
// the agent's context. It only ever reminds: it always exits 0, so it never blocks a write.
const REMINDER =
  "RepoRealm rule 8: Familiars and MCP never change enemies. Reducers in packages/shared/src/domain are pure, set state " +
  "from real events, never read the clock or randomness, and are never imported by familiar or MCP modules. Update their tests too.";

/** Whether any string anywhere in a tool's input is a path in the domain folder. */
const inDomain = (v) => (typeof v === "string" ? v.length < 1000 && /(^|[\\/])packages[\\/]shared[\\/]src[\\/]domain([\\/]|$)/.test(v) : !!v && typeof v === "object" && Object.values(v).some(inDomain));

let text = "";
process.stdin.setEncoding("utf8");
for await (const chunk of process.stdin) text += chunk;
try {
  if (inDomain(JSON.parse(text).tool_input)) console.log(REMINDER);
} catch {
  // Not the JSON we know: say nothing.
}
