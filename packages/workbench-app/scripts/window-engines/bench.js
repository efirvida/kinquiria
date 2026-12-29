// Runs inside the page: how long each view takes to be still, and the frames while the editor scrolls. Tells it in the title.
(async () => {
  const quiet = (still, most) =>
    new Promise((done) => {
      const start = performance.now();
      let last = start;
      const seen = new MutationObserver(() => {
        last = performance.now();
      });
      const all = { subtree: true, childList: true, attributes: true, characterData: true };
      seen.observe(document, all);
      const timer = setInterval(() => {
        const now = performance.now();
        if (now - last <= still && now - start <= most) return;
        clearInterval(timer);
        seen.disconnect();
        done(Math.round(last - start));
      }, 20);
    });
  const result = {};
  await quiet(800, 20_000);
  result.ready = Math.round(performance.now() - 800);
  for (const view of ["library", "notebook", "ledger", "map", "manuscript"]) {
    location.hash = `#/${view}`;
    result[view] = await quiet(600, 15_000);
  }
  const editor = document.querySelector(".monaco-scrollable-element");
  const frames = [];
  let before = performance.now();
  for (let step = 0; editor && step < 180; step++) {
    const deltaY = step < 90 ? 60 : -60;
    editor.dispatchEvent(new WheelEvent("wheel", { deltaY, bubbles: true, cancelable: true }));
    await new Promise(requestAnimationFrame);
    const now = performance.now();
    frames.push(now - before);
    before = now;
  }
  result.longestFrame = Math.round(Math.max(...frames));
  document.title = `BENCH${JSON.stringify(result)}`;
})();
