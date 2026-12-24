# Get started

Kinquiria has no installer yet: it is started from its source code. You type a few commands once, and after that it is an application like any other. It has been used on Linux only.

## 1. Install it

You need [Git](https://git-scm.com/), [Node.js](https://nodejs.org/) 22.19 or newer and [pnpm](https://pnpm.io/installation) 11.

```text
git clone https://github.com/efirvida/kinquiria.git
cd kinquiria
pnpm install
pnpm ui
```

The first start takes longer, because it builds the application and downloads what it needs. After that, `pnpm ui` opens it.

## 2. Make a project

Choose **New project** and a folder. That folder is your investigation, and everything stays in it. Kinquiria keeps its own records in a hidden folder inside, `.kinquiria`, and leaves the rest to you.

## 3. Bring your literature

In **Library**, import a `.bib` file, which most reference managers can export, or a folder of PDFs. No references yet? Use **Search literature** and start with a question.

Open a PDF and select some text to highlight it or to write a note on it.

## 4. Go on from there

You do not have to use everything, and there is no order to follow.

| You want to | Go to |
|---|---|
| Sort your ideas | **Notes**, and make a map |
| Work with data | **Analysis**, with a notebook or a script. Kinquiria can make the Python environment for you |
| Take the data out of a published chart | Mark the figure in the PDF, then **Extract data…** |
| State a result and what it rests on | **Claims** |
| Write the paper | **Files**, and open or make a `.tex` file |

To make the PDF of a paper you need LaTeX. If you do not have it, **Settings › LaTeX** offers to get a small one.

## 5. The agent, if you want it

In **Settings**, connect a model provider with your own account or key. The use you make of it is charged by that provider, and the text the agent works with is sent to it. Kinquiria asks before the agent changes your work.

## If something goes wrong

**Settings says that commands cannot run isolated, and bubblewrap is installed.** Ubuntu 24.04 and later forbid what it needs. `sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0` allows it until the computer restarts. It relaxes a protection of your system for every program, so it is your choice: without it Kinquiria works, and the agent does not run commands that need isolation.

[Tell us](https://github.com/efirvida/kinquiria/issues/new/choose) what you did, what you expected and what happened. **Issues can be read by others: do not include unpublished data or text.**
