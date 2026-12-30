import assert from "node:assert/strict";
import { test } from "node:test";
import {
  installBiber,
  installBubblewrap,
  installLatex,
  installTexFiles,
  systemFrom,
} from "./system-install.js";

const FEDORA = 'NAME="Fedora Linux"\nVERSION_ID=44\nID=fedora\n';
const MINT = 'NAME="Linux Mint"\nVERSION_ID="22"\nID=linuxmint\nID_LIKE="ubuntu debian"\n';

test("a system is known by its own name or by the one it is made from; another one is not guessed", () => {
  assert.deepEqual(systemFrom("linux", FEDORA), { family: "fedora", name: "Fedora Linux 44" });
  assert.deepEqual(systemFrom("linux", MINT), { family: "debian", name: "Linux Mint 22" });
  assert.deepEqual(systemFrom("linux", "NAME=NixOS\nID=nixos\n"), {
    family: "linux",
    name: "NixOS",
  });
  assert.deepEqual(systemFrom("linux"), { family: "linux", name: "Linux" });
  assert.equal(systemFrom("darwin").family, "macos");
  assert.equal(systemFrom("win32").family, "windows");
});

test("each system gets the command of its own installer, and one that is not known gets none", () => {
  const of = (platform: string, text = "") => installLatex(systemFrom(platform, text));
  assert.match(of("linux", FEDORA) ?? "", /^sudo dnf install .*\bbiber\b/);
  assert.match(of("linux", MINT) ?? "", /^sudo apt install .*\blatexmk biber$/);
  assert.match(of("darwin") ?? "", /^brew install --cask /);
  assert.equal(of("win32"), "winget install MiKTeX.MiKTeX");
  assert.equal(of("linux"), undefined);
  assert.equal(installBubblewrap(systemFrom("darwin")), undefined);
  // Nothing runs isolated with one of the three missing.
  assert.equal(
    installBubblewrap(systemFrom("linux", MINT)),
    "sudo apt install bubblewrap socat ripgrep",
  );
});

test("what a LaTeX lacks is installed by who keeps that LaTeX: the system, or TeX Live's own manager", () => {
  const fedora = systemFrom("linux", FEDORA);
  const files = ["biblatex.sty", "IEEEtran.cls"];
  assert.equal(
    installTexFiles(fedora, { path: "/usr/bin/pdflatex" }, files),
    "sudo dnf install --setopt=strict=0 'tex(biblatex.sty)' 'tex(IEEEtran.cls)'",
  );
  const own = { path: "/usr/local/texlive/2026/bin/x86_64-linux/pdflatex" };
  assert.match(installTexFiles(fedora, own, files) ?? "", /^sudo tlmgr install collection-/);
  assert.equal(installBiber(fedora, own), "sudo tlmgr install biber");
  assert.equal(installBiber(fedora, { path: "/usr/bin/pdflatex" }), "sudo dnf install biber");
  const windows = systemFrom("win32");
  assert.equal(
    installBiber(windows, { path: "C:\\texlive\\pdflatex.exe", distribution: "TeX Live" }),
    "tlmgr install biber",
  );
  assert.equal(installTexFiles(windows, { path: "C:\\miktex\\pdflatex.exe" }, files), undefined);
  // A language is in a collection of its own, and a font in none of those that a paper usually needs.
  const debian = { family: "debian", name: "Ubuntu 26.04" } as const;
  const tex = { path: "/usr/bin/pdflatex" };
  assert.equal(
    installTexFiles(debian, tex, ["spanish.ldf", "brazil.ldf", "polish.ldf"]),
    "sudo apt install texlive-lang-spanish texlive-lang-portuguese texlive-lang-polish",
  );
  assert.equal(
    installTexFiles(debian, tex, ["danish.ldf", "russian.ldf"]),
    "sudo apt install texlive-lang-european texlive-lang-cyrillic",
  );
  assert.equal(installTexFiles(debian, tex, ["espanol.ldf"]), undefined, "a name written wrong");
  assert.match(installTexFiles(debian, tex, ["x.tfm"]) ?? "", / texlive-fonts-extra$/);
});

test("a file name from a document never writes the command", () => {
  const fedora = systemFrom("linux", FEDORA);
  const tex = { path: "/usr/bin/pdflatex" };
  assert.equal(installTexFiles(fedora, tex, ["x');rm -rf ~;('.sty", "$(id).sty"]), undefined);
});
