// Where QA screenshots go. docs/screens (committed) only with GT_QA_DOCS=1 (set and not "0"); otherwise $GT_QA_OUT,
// else a temp dir — so a CI or local run never rewrites the committed screenshots.
const fs = require("fs"), os = require("os"), path = require("path");
const DOCS_DIR = path.join(__dirname, "../../../docs/screens");
const docsOn = () => !!process.env.GT_QA_DOCS && process.env.GT_QA_DOCS !== "0";
/** The screenshot folder (created): docs/screens when GT_QA_DOCS=1, else $GT_QA_OUT or <tmp>/gt-qa/<sub>. */
function shotsDir(sub = "") {
  const d = docsOn() ? DOCS_DIR : process.env.GT_QA_OUT || path.join(os.tmpdir(), "gt-qa", sub);
  fs.mkdirSync(d, { recursive: true });
  return d;
}
module.exports = { DOCS_DIR, docsOn, shotsDir };
