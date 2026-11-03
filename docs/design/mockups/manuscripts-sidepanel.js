/* Manuscripts side panel: ONE source for the Manuscript screens that draw the same project-files tree
   and outline (manuscript, manuscript-comment). A page writes <aside class="sidepanel"
   aria-label="Manuscripts side panel"></aside> followed by <script src="manuscripts-sidepanel.js"></script>. */
(() => {
  const aside = document.currentScript.previousElementSibling;
  if (!aside || !aside.classList.contains('sidepanel')) return;
  aside.innerHTML = `
      <div class="panel-head">
        <h2 class="panel-title">Manuscripts</h2>
        <button class="btn btn-ghost btn-icon btn-sm" type="button" aria-label="New file" title="New file"><svg class="i" aria-hidden="true"><use href="#i-plus"/></svg></button>
        <button class="btn btn-ghost btn-icon btn-sm" type="button" aria-label="Refresh file tree" title="Refresh file tree"><svg class="i" aria-hidden="true"><use href="#i-refresh"/></svg></button>
      </div>
      <div class="panel-body">
        <div class="panel-section">
          <div class="section-label">Project files</div>
          <ul class="tree" role="tree" aria-label="Project files">
            <li class="tree-row" role="treeitem" aria-level="1" aria-expanded="true" style="--lvl:0"><svg class="i twisty" aria-hidden="true"><use href="#i-chevron-down"/></svg><svg class="i" aria-hidden="true"><use href="#i-folder-open"/></svg><span class="label">blade-fatigue-paper</span></li>
            <li class="tree-row" role="treeitem" aria-level="2" aria-selected="true" style="--lvl:1"><span class="twisty-gap"></span><svg class="i" aria-hidden="true"><use href="#i-file-code"/></svg><span class="label">main.tex</span></li>
            <li class="tree-row" role="treeitem" aria-level="2" aria-expanded="true" style="--lvl:1"><svg class="i twisty" aria-hidden="true"><use href="#i-chevron-down"/></svg><svg class="i" aria-hidden="true"><use href="#i-folder-open"/></svg><span class="label">sections</span></li>
            <li class="tree-row" role="treeitem" aria-level="3" style="--lvl:2"><span class="twisty-gap"></span><svg class="i" aria-hidden="true"><use href="#i-file-code"/></svg><span class="label">methods.tex</span></li>
            <li class="tree-row" role="treeitem" aria-level="3" style="--lvl:2"><span class="twisty-gap"></span><svg class="i" aria-hidden="true"><use href="#i-file-code"/></svg><span class="label">results.tex</span><span class="trail"><span class="mod-dot" title="Unsaved changes"></span></span></li>
            <li class="tree-row" role="treeitem" aria-level="3" style="--lvl:2"><span class="twisty-gap"></span><svg class="i" aria-hidden="true"><use href="#i-file-code"/></svg><span class="label">discussion.tex</span></li>
            <li class="tree-row" role="treeitem" aria-level="3" style="--lvl:2"><span class="twisty-gap"></span><svg class="i" aria-hidden="true"><use href="#i-file-code"/></svg><span class="label">conclusions.tex</span></li>
            <li class="tree-row" role="treeitem" aria-level="2" aria-expanded="false" style="--lvl:1"><svg class="i twisty" aria-hidden="true"><use href="#i-chevron-right"/></svg><svg class="i" aria-hidden="true"><use href="#i-folder"/></svg><span class="label">figures</span><span class="trail"><span class="badge-count">6</span></span></li>
            <li class="tree-row" role="treeitem" aria-level="2" style="--lvl:1"><span class="twisty-gap"></span><svg class="i" aria-hidden="true"><use href="#i-file-text"/></svg><span class="label">refs.bib</span><span class="trail"><span class="tag" title="Written by the build from the Library">generated</span></span></li>
            <li class="tree-row" role="treeitem" aria-level="2" style="--lvl:1"><span class="twisty-gap"></span><svg class="i" aria-hidden="true"><use href="#i-file-code"/></svg><span class="label">gs-values.tex</span><span class="trail"><span class="tag" title="Written by the build from the Ledger">generated</span></span></li>
          </ul>
        </div>
        <div class="panel-section">
          <div class="section-label">Outline</div>
          <ul class="tree" aria-label="Outline of main.tex">
            <li class="tree-row" style="--lvl:0"><span class="twisty-gap"></span><span class="label">Abstract</span></li>
            <li class="tree-row" style="--lvl:0"><span class="twisty-gap"></span><span class="label">1&nbsp; Introduction</span></li>
            <li class="tree-row" style="--lvl:0"><span class="twisty-gap"></span><span class="label muted">2&nbsp; Methods</span><span class="trail"><span class="badge-count">methods.tex</span></span></li>
            <li class="tree-row" style="--lvl:0"><span class="twisty-gap"></span><span class="label muted">3&nbsp; Results</span><span class="trail"><span class="badge-count">results.tex</span></span></li>
          </ul>
        </div>
      </div>
`;
})();
