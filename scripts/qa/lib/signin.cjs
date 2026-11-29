// Signed-in QA: run scripts/qa/test_account.py and put the session where supabase-js looks for it, before the page
// loads. Usage: const { signIn } = require("./lib/signin.cjs"); await signIn(context);  (once per browser context)
const { execFileSync } = require("child_process");
const path = require("path");
const REF = "njnwdjligpigmzkamfgz";
let cached = null;
function session() {
  if (!cached) cached = JSON.parse(execFileSync("python3", [path.join(__dirname, "..", "test_account.py")], { encoding: "utf8" }));
  return cached;
}
async function signIn(context) {
  const s = session();
  await context.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch {} }, [`sb-${REF}-auth-token`, JSON.stringify(s)]);
  return s;
}
module.exports = { signIn, session, REF };
