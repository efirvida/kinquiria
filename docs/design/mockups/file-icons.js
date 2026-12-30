/* The icon of a file by its kind, one table for every page that lists files. The drawings are of Material Icon Theme (MIT, file-icons/LICENSE).
   The kinds of file that only this application has keep its own icons: maps, the data of a chart and figures of several panels. */
(() => {
  const KINDS = [
    [/\.(csv|tsv|xlsx?|ods)$/i, 'table'], [/\.svg$/i, 'svg'], [/\.(png|jpe?g|gif|webp|tiff?|bmp)$/i, 'image'], [/\.pdf$/i, 'pdf'],
    [/\.(mp4|webm|ogv|mov)$/i, 'video'], [/\.(mp3|wav|ogg|oga|m4a|flac)$/i, 'audio'], [/\.ipynb$/i, 'jupyter'], [/\.bib$/i, 'bibliography'],
    [/\.(tex|sty|cls|bst)$/i, 'tex'], [/\.py$/i, 'python'], [/\.(r|rmd)$/i, 'r'], [/\.jl$/i, 'julia'], [/\.lean$/i, 'lean'], [/\.m$/i, 'matlab'],
    [/\.(f|f90|f95|for)$/i, 'fortran'], [/\.(c|h)$/i, 'c'], [/\.(cpp|cc|cxx|hpp)$/i, 'cpp'], [/\.(js|mjs|cjs|jsx)$/i, 'javascript'], [/\.tsx?$/i, 'typescript'],
    [/\.html?$/i, 'html'], [/\.css$/i, 'css'], [/\.xml$/i, 'xml'], [/\.jsonl?$/i, 'json'], [/\.ya?ml$/i, 'yaml'], [/\.(toml|ini|cfg|conf)$/i, 'settings'],
    [/\.(sh|bash|zsh|slurm|sbatch|pbs)$/i, 'console'], [/\.md$/i, 'markdown'], [/\.(txt|rst)$/i, 'document'], [/\.log$/i, 'log'], [/\.(docx?|odt)$/i, 'word'],
    [/\.(fits?|fts|fz|fits\.gz)$/i, 'image'], [/\.(stl|obj|ply|vtk|vt[upsri]|pdb|ent|pdbqt|pqr|m?cif|mmcif|sdf|mol2?|xyz|gro)$/i, '3d'],
    [/\.(zip|gz|tar|tgz|xz|7z)$/i, 'zip'], [/\.(h5|hdf5|nc|parquet|db|sqlite)$/i, 'database'],
  ];
  const FOLDERS = [[/^data$/i, 'folder-database'], [/^(figures|images|img)$/i, 'folder-images'], [/^(docs|notes)$/i, 'folder-docs'], [/^(scripts|src|analysis)$/i, 'folder-scripts'], [/^libs?$/i, 'folder-lib']];
  const OWN = /\.(canvas|chart\.json|kqfigure)$/i;
  const find = (table, name, other) => (table.find(([names]) => names.test(name)) || [, other])[1];
  const img = (name) => `<img class="i file-ico" src="file-icons/${name}.svg" alt="">`;
  window.FileIcons = {
    file: (name, own = '') => (OWN.test(name) ? own : img(find(KINDS, name, 'file'))),
    folder: (name, open) => img(find(FOLDERS, name, 'folder') + (open ? '-open' : '')),
    /** A tab that shows another file. */
    retab: (tab, name, own = '') => { tab.firstElementChild.outerHTML = window.FileIcons.file(name, own); },
    /** The tabs of a page are written in it with a plain icon. */
    tabs: (list) => list.querySelectorAll('.tab > svg.i:first-child').forEach((svg) => {
      const tab = svg.closest('.tab'), name = tab.dataset.name || (/[\w.-]+\.\w+/.exec(tab.textContent) || [''])[0];
      if (name && !OWN.test(name) && !svg.innerHTML.includes('i-list-checks')) svg.outerHTML = img(find(KINDS, name, 'file'));
    }),
  };
})();
