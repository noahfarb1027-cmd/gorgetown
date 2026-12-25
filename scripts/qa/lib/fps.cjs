// Frames per second the page draws right now (requestAnimationFrame callbacks over `ms`): QA logs print it next to
// timing-sensitive checks, since a software-GL box can run anywhere from ~1 to ~60 fps.
module.exports = (p, ms = 2000) => p.evaluate((ms) => new Promise((r) => {
  let n = 0; const t0 = performance.now();
  const k = () => { n++; const t = performance.now() - t0; if (t < ms) requestAnimationFrame(k); else r(+(n / (t / 1000)).toFixed(1)); };
  requestAnimationFrame(k);
}), ms).catch(() => -1);
