# ADR-0108 — An environment is where and with what, and after it is set up nothing else changes

**Date:** 2026-12-29
**Status:** Accepted (2026-12-29). The maintainer asked for it: an analysis is created *in* a place, with a whole environment there, and the use of it is as transparent as possible once it is set up.
**Implementation (2026-12-29):** a machine of Google Colab is the folder of an analysis (decision 21, `colab-machine.ts`), tried with a real one: ready in 8 s, with its files, a run, a notebook and a terminal; files of the project go to any folder of there with *Copy from the project*. the remote services are plugins (decision 13), a kernel lives through a connection that is cut, and the person signs in to Google from the interface (`colab-sign-in.ts`), tried with a stand-in of its program and not yet with an account. Of decision 14 the files are built: a folder of a computer reached by `ssh` is chosen in Analysis (`analysis-folder.html`), and its files are opened, changed, made, renamed and deleted there, through the SFTP that the application speaks (`places/`, `far-folders.ts`). A text of more than 2 MB shows its end and is only read, and what is not a text is not opened. Decision 15 is built for those computers (`far-runs.ts`, `places/run-lines.ts`): *Run* runs a line in the folder, `sbatch` with a batch script, `bash` or `python3` with a program; the person can change that line with variables and options, and it is remembered for the file. It goes on when the connection is cut. Each job that a line gives to the queue is followed by its number, and is ended only while that number still has the name and the time it was sent with. The queue is a part of its own (`places/slurm-queue.ts`). Of decision 19, the jobs of the account, what is done with them, their last seven days, the queues and the space are built on the page of the computer (`places/place-queue.ts`, `places/slurm-desk.ts`, computers.html): each action names one job by its number, and is done only while it still has the name and the time it was sent with. The agent has no way to it. The modules of there are listed once and kept with their date, because a centre can take many seconds to list them; the ones chosen for a folder are loaded in their order before each run in it, with lines of the person after them, and can be tried before they are saved (`places/place-modules.ts`, `far/Modules.tsx`). If one does not load, nothing is run after it. A batch script gets them because `sbatch` hands its surroundings to the job, unless the script says `--export=NONE`. While a script is written, the editor offers what its queue takes and what that computer has (`places/slurm-words.ts` in the *Queue* part, `far/batch-help.ts`), marks what would be refused or would wait for ever, and the lines that the queue does not read because a command comes first; *New* begins a batch script. What the queue has is asked again after an hour and the modules after a day; with no answer the last ones stay, and each mark says from when they are. A module is only said to be missing when no other one could have brought it. The scripts of the project have this help too (2026-12-29), when one computer of its folders has a queue: with two, a script does not say for which one it is. It is what was learnt in those folders, and opening a file of the project asks nothing of another computer (`folders.known`). The terminal (`places/place-terminal.ts` in the *Shell* part, `far-terminals.ts`, `far/FarTerminal.tsx`) is one for each folder, under the file, with a tab for it and another for what was run. It is a shell of the person there, with the modules and the lines of the folder loaded. The application keeps it while it is open, with the last 256 KB that it printed, so another view or a page drawn again goes on with the same one; it ends when the application is closed. While the keys are in it they are of the shell, except Ctrl+`, which opens it and goes back. The agent has no method that reads it or writes in it. The screen is xterm.js, and the local console is `@lydell/node-pty`, the package of node-pty whose parts for each system are already built (both MIT). Of decision 20 the copy is built (`far-copies.ts`, `came-from.ts`, `far/CopyToProject.tsx`): *Copy to the project…* takes a file or a whole folder. Nothing of the project is written over: what is the same is left, a copy that nobody changed here takes what is there now, and any other file is named and refused. A file that changes there while it is copied is refused too, because half of one text and half of the next is not a result. A copy that is stopped or cut keeps the files that came whole, and the next one goes on from them. `.kinquiria/came-from.json` says of each file its computer, its path there, its date, its SHA-256, and what was run in that folder before it was written: the job that its path names, the only one that could be going on then, or the last one when all had ended; when several could, nothing is said. That is what was run before it, not a proof that it made it, and *Details* says it in those words. A figure or a table that is kept from the file takes this with it; a package to deposit does not, because the path has the account of the person. The agent's part of decision 20 is built too (`folder-tools.ts` in the harness, `folders-port.ts`): `folders_read` lists a folder of there and reads its texts in parts, the runs and what they printed, with no question, but not what begins with a dot nor a link that leaves the folder; `folders_run` proposes a line and `folders_copy` a copy, and each one waits for the person, who sees the line, the folder, the modules and the script, or what is copied and how much it is. That answer is for one time and is never remembered. The agent does not write in the folder of there and does not see the terminal. It has these tools only in a project with a folder of another computer in its list. A notebook of the folder is opened in cells as those of the project (`far-notebooks.ts`, `far/FarKernel.tsx`, notebook.html#far), with one kernel for each notebook, in its folder of there and with the modules and the lines of the folder. Where there is a queue, the first run asks once for the queue, the time and what it needs, and that is kept for the folder. While it waits, it says why, and the wait can be given up. When the computer does not answer the kernel goes on, and what it printed comes later. *Stop* gives its place back to the queue, and what was left there by an application that was closed at once is given back at the next start. A Python with no `ipykernel` says the line that adds it. What needs the project is not offered in such a notebook yet: keeping an output, notes and references, jobs, JupyterLab and the agent. A script of Python of there also runs by its blocks (2026-12-29, `consoles.ts`, `far/FarScript.tsx`, analysis.html#far): the same session of Python for every script of the folder, because each one takes a place of the queue, with its console under the text and what it holds in the dock. The whole file is still run as a program (decision 15), which needs no session. The console of the project and that of a folder are one piece, and so is what runs a script. A figure or a table of a notebook of there, and a plot of its console, are kept in the project and noted as those of the project (2026-12-29, `console-plots.ts`): the record says the computer, the folder, the file, the cell and the modules, and never a path as if it were one of the project. The number of the job of that session is not written, because it says nothing of what was run in it.
**Amends:** [ADR-0061](0061-environments-are-made-with-pixi-and-notebooks-run-in-them.md) decisions 1 and 2 (an environment is on this computer, and one for the project); [ADR-0087](0087-an-analysis-can-run-on-another-computer.md) decisions 1, 5, 6 and 9 (where it runs is a choice of the run; the remote kernel comes last) and points 6 and 7 of its amendment of 2026-12-28.
**Related:** [ADR-0053](0053-kernel-lifecycle-and-long-runs-are-configurable.md); [ADR-0064](0064-the-notebook-keeps-everything-a-jupyter-user-relies-on.md); [ADR-0073](0073-analysis-scripts-beside-notebooks.md); [ADR-0094](0094-a-kept-result-says-when-its-data-changed.md)

## Context

There are two ways of working today and they do not look alike. On this computer there is an environment: cells run one by one, there are variables, completions and figures. On another computer there is only a job: a file is sent whole, with a window of its own, and its results are fetched by hand. The maintainer added a computer and found no way to use it.

A button that runs a script there does not answer it. On a cluster nothing runs before its modules are loaded, the packages have to exist there, the work happens in a node that the queue gives, and the data may already be there. That is an environment, and it is set up once, not at each run.

## Decision

1. **An environment is where and with what.**
   - *Where*: this computer, a computer by SSH, a cluster, or Google Colab.
   - *With what*: packages that the application puts in it, with their lock; the modules that the cluster has; or a Python that is there.
   - On a cluster it also has the queue, the time, the cores and the memory of its session.

   All are in one list, made in one form and chosen in one menu. *Computers* stays for the connections, the queues and the jobs.

2. **Every script and every notebook has its environment.** A new one takes the project's; *New* also offers the others. Changing it is choosing another in the same menu. Which one each file uses is kept in the project, by name.

3. **After it is set up, everything is used in the same way.** Running a cell, a block or a file, stopping, variables, completions, help, figures, questions of the code, and keeping a result have the same controls in the same places. The control that says where the code runs adds the computer, and says what is only true there: that it waits in a queue, until when it has the node, or that it does not answer.

4. **The kernel there outlives the connection.** A small program of ours, sent as a file and started by the session, keeps the kernel and what it prints. The application only attaches to it, over `ssh` and, on a cluster, `srun` inside its own job. If the network falls or the laptop sleeps, the code goes on, and what it printed arrives when the application attaches again. Nothing listens on the network, nothing stays installed, and nothing works on the login node.

5. *(Replaced, with 6 and 7, by decision 14 of the amendment below.)* **The project is the truth, and it is in step by itself.** The environment says which folders of the project go there; the form proposes those of the analysis and its data, with their size. Before a run what changed here is sent; after it, what the run made comes back.
   - A file over 50 MB stays there until it is asked for, and is seen as such.
   - A file that changed on both sides is not replaced: the person is asked.
   - Nothing is deleted in the project because it was deleted there.
   - The library, its PDFs, the manuscripts and the application's own records never go.

6. **The files of the environment are seen in Analysis.** The panel shows the folders of the project and, when the environment is elsewhere, also those of that computer: size, date, and where each file is. From there a file is opened, brought, sent, renamed or deleted, and a folder of there can be used by the code without copying it: a large data set stays where it is.

7. **A long run is the same work left alone.** *Run in the background* uses the environment of the file, wherever it is, and becomes a job there. It is not a way to choose another place.

8. **It is tried when it is made.** The form connects, loads the modules, starts the Python and says its version, and says what is missing. A Python that cannot run cells for lack of `ipykernel` is offered a small environment beside it, in the folder of the application there. An environment that did not start is not saved as good. *(Built in another way, since the amendment below: the Python is the one that the modules of the folder give, so when `ipykernel` is missing its page says so and gives the line that adds it, for the person's own terminal there. An environment made beside it would belong to one version of that Python and stop working when the modules change, and the application installs nothing in an account that is not on this computer.)*

9. **A session gives back what it takes.** It stops after the same time without use as here, and when the person stops it. It ends only by its own number, after asking the queue that it is ours.

10. **What was not known is still said** (ADR-0087 decision 7), and a run is recorded with its environment, the computer, and the lock or the modules. Modules are *not pinned*.

11. **The agent works in the environment of the file**, under the same permissions as on this computer. It never has a shell there. A job is still asked about each time.

12. **A project that stays on this computer** cannot use an environment elsewhere, and the list says why. *(Built 2026-12-30 for all that goes: opening a folder, saving, copying, running, the Python and the terminal of there, by a person or by the agent. What is there already can still be read, copied here, stopped and deleted: a person who turns this on has to be able to bring their results. Until that day only jobs were refused.)*

13. **Each kind of remote service is a plugin.** Slurm, a computer with no queue and Google Colab are the first three, and have no privilege: what the application does with them, it does through the contract below. Adding PBS, SGE, Kubernetes, Modal or a cloud is adding a folder with its plugin and its tests, and one line in the registry. Nothing else in the server, in the interface or in the agent changes.

    A plugin has two halves:

    - **What it says of itself**, which is data and goes to the interface: its name; the fields that its form asks for; what it needs on this computer, as steps with the line to run; and its *traits*. The traits say whether there are queues, which resources are chosen and which come with the machine, whether it takes a packed environment, whether it can hold a kernel, how much can be sent, to whom the files go, and whether each run has a machine that ends with it.
    - **What it does**: recognise the computer, check it, ask how everything is, deliver, stop, bring, delete, and hold and join a session. What a plugin cannot do is absent, and what depends on it is not offered.

    Three rules keep it so:

    - No code outside of a plugin compares the kind of a computer with a name. A trait is asked instead.
    - Plugins can share a way to connect. Slurm and a computer with no queue are two *backends* of the service *SSH*: the person adds a computer by SSH, and the backend that recognises it is the one that is used. PBS would be a third, with no form of its own.
    - One set of tests of the contract runs against every plugin.

    The first plugins ship with the application. One of somebody else would come as the providers of models do, in a package that the person installs: it runs with the person's rights and with their keys within reach, so it needs the same explicit consent. The contract is ready for it, and it is not offered until one exists.

## Order

0. The registry of services, with the three that there are.

1. The kernel on a computer by SSH and on a cluster, with its program, tried by cutting the connection.
2. The environment of there: the form, the modules, the check.
3. The files in step.
4. Analysis in one: the menu, the environment of each file, the background run.
5. The browser of files.
6. Colab, through what its program allows.

Each goes after its mockup.

## Options considered

### Option A — A button that runs something there

- **Rejected because:** it is what there is with another door. There is still nothing to load, install or keep there.

### Option B — The whole project lives on the other computer (as VS Code Remote)

- **Pros:** no copies to keep in step.
- **Cons:** without a connection there is no project; the library, the claims and the manuscript would be split from their results.
- **Rejected because:** the project has to open on a train.

### Option C — Mount the other folder (sshfs)

- **Cons:** another program to install, not on every system, and a cut connection blocks whatever touches it.

### Option E — Go on with a condition for each kind

- **Pros:** nothing to change now.
- **Cons:** on 2026-12-29 the server asked for the kind in eight places and the interface in more than twenty. Each new service would touch all of them.
- **Rejected because:** the maintainer asked for other services to be added without that.

### Option D — A Jupyter server there, through a tunnel

- **Pros:** it exists, and it is known.
- **Cons:** it has to be installed there; it opens a port that other users of the same node can reach; many centres forbid it; the application would speak to two different things.
- **Rejected because:** the kernel is already spoken to in lines over a pipe, and `ssh` carries a pipe.

## Consequences

### Positive

- One thing to learn. Moving an analysis from the laptop to the cluster is choosing another environment.
- The first cells of a study and its longest run happen in the same place, with the same packages.

### Negative

- Files in step are copies: this needs care with what changed on both sides, and with the space there.
- A session on a cluster waits in the queue, and takes one of the places of the account. Both are said before it starts.
- The program that keeps the kernel is one more piece, and it has to work with old Pythons.

### Neutral

- What was built for jobs stays: the connection, the packed environment, the queues and the record.

## Amendment of 2026-12-29: a folder of another computer, and what is run is run there

The maintainer gave a real case, a study with programs of Python, tasks of a solver and batch scripts of a cluster in one folder, and said what is wanted: *the development environment is mounted on a remote folder, and the actions that run something are done there. Only that.*

The decision above is larger than that. These decisions prevail where they differ:

14. **An analysis can be in a folder of another computer.** The person chooses the computer and the folder, once, and writes the lines to run before, if any (`module load …`, `source …/bashrc`). From then on Analysis is the same as on this computer: the browser of files shows that folder, a file is opened, changed and saved there, and what is run is run there. **There are no copies and nothing to keep in step.** This takes the place of decisions 5, 6 and 7.

15. **Run does with a file what a person would do there.** A batch script is sent to its queue as it is, with its own lines; a shell script and a program of Python are run in that folder, after the lines to run before. The application changes nothing in the file and asks nothing that the file already says.

16. **The project stays here,** with its library, claims, notes and manuscripts. Only what the person keeps as a result is copied to it, with where it came from, so the manuscript never needs the connection. When the computer does not answer, the analysis says so and the rest of the project works.

17. **What is not saved is not lost, and what changed there is not replaced without asking.**

18. **The person manages all the jobs of their account, the agent only those it sent.** What changes a job names it, is asked first when it cannot be undone, and is done by its number, never by a name, a state or "all".

19. **To know the cluster is of the person; to see it and manage it is of the application.** It does not teach Slurm nor write the scripts. It gives:
    - *The jobs of the account:* state, why one waits and when it is expected to start, what it prints, and its history.
    - *What anybody does with them:* cancel, hold and let go, move to another queue, change the time it asks for, and send again.
    - *The queues:* which there are, their longest time, how many cores and nodes are free, and how many jobs wait.
    - *The space:* what is free and what the account may still use where the folder is.
    - *The modules* that there are (`module avail`), to choose the ones that are loaded.
    - *A terminal* in the folder, with those modules. It is of the person: the agent does not write in it.

    - *Help in the editor while a batch script is written.* After `#SBATCH` it offers the options with what each one is for, and as values what that cluster really has: its queues with their longest time, its accounts, its kinds of GPU; after `module load`, its modules. It marks what the cluster would refuse, as more time than the queue gives. *New* offers a batch script begun with the queue, the time and the modules of the analysis, and lines to complete. The *Queue* part gives the words, so a script of PBS has those of PBS. With no connection, the last that was known is offered, and it says from when it is.

20. **What comes out there gets into the project.** A result is read there and kept with one action: it is copied to the project with its origin (computer, folder, file, job and modules), and from then on it is a result as any other, for the manuscript, the claims and the agent. The agent can also read the files of the analysis there, as it reads those of the project. What it runs there is asked about each time. It works in the notebooks and the texts of there with the same tools as in the project, which take the folder (2026-12-29): it reads them, proposes to change a cell or some lines, and runs a cell or a block in the session of Python that the person has open there. Each change and each run is asked about, and no answer is kept, because all is done with the account of the person. It does not start a session where there is a queue: that takes a place that the person decides. It can also copy a file of the project there, asked about each time and with nothing of there written over (2026-12-29: with no way to take a script there, an agent wrote a whole analysis in one line of the shell, that nobody can read or run again).

21. **Google Colab is one more computer.** Its program runs commands in a session (`colab ssh -- …`), so it fits. It has no queue, and its folder ends with the machine unless it is in Google Drive: the form says so. It needs a real try first. **The person signs in from the application, not in a terminal:** a button opens the page of Google in their browser, and the code that it shows is pasted in the form. The application gives that code to Google's own program, which waits for it, and does not keep it; the credential is of that program, in the keyring of the system. The contract of a plugin has this as one more part, *Sign in* (a page to open, what is pasted, how it ended), and the form is the one that signs in the providers of models. It takes the place of the lines to copy of that step.

    *After the real try (2026-12-29).* Google's program is also a bridge for a real `ssh` (`colab ssh --proxy-mode`): a machine was made in 5 s and reached in 3 s, with a server of SFTP and `ipykernel` in it. So files, Run, terminal and notebooks there are the code of a computer by SSH, and only how it is reached is of the plugin:
    - *The machine is made when its folder is opened,* with the kind that the person chooses, and not by a run. A folder has one machine, with a name that no other has, and only that one is ever ended.
    - *One connection is shared by all,* because Google allows few at once. Its key is made for this, in the folder of the configuration; those of the person are not used or read.
    - *The folder is `/content`,* and its files end with the machine. The form says so before it is made, *Give the machine back* says it before it is done, and a machine that Google ended is told as ended, never as a folder that is empty.
    - *A machine begins empty,* so *Copy from the project* takes files there. It never writes over a file that is different. It is for every computer, and not only for this one.
    - *Google Drive is not mounted by the application:* it asks for another permission of the account. The person can do it in the terminal.

22. **A file there is seen as in Files (2026-12-29).** A table opens as a table, with its text and its chart; a picture, a Markdown page and an HDF5 file in their viewers. A cell or a line that is changed is saved there. To be seen, the file is brought to a copy in the folder of the project that the application keeps for itself. The copy is only to look at: it is not a file of the project, and it goes when the project closes. So there is one reader of each format, and nothing is installed there.
    - *A file that takes long says so,* there and in Files: what is being opened and, when it comes from another computer, how much of it is here.
    - *A file over 50 MB stays there until the person asks for it.* The page says its size, and the opening can be stopped. The copies take 1 GB at most: the first ones that were seen go.
    - *A PDF, a video and a sound are not opened there yet:* they are copied to the project. The reader of PDF keeps its notes with the work in the library, and a file of there has none.
    - *The agent still reads the text,* not what a viewer draws of it.

**In the code:** what a computer gives is in four parts, each behind its own interface, and a plugin (decision 13) puts together the ones it has. The browser of files, the editor, the Run button and the page of the queue do not know which one they have.

| Part | What it does | Now | Later, with no change in the others |
|---|---|---|---|
| *Files* | list, read, write, move, delete, space | this computer; SFTP | what another service gives |
| *Shell* | run a line in a folder, open a terminal, quote, start something that goes on alone | this computer; `sh` | PowerShell |
| *Queue* | the jobs, the queues and the actions above; each says **which actions it has**, and only those are drawn; the words of its scripts for the editor, and a script to begin from | Slurm | PBS, SGE, LSF |
| *Modules* | which there are, and the lines that load them | Lmod and Environment Modules | none, where there are none |

- **A computer with no queue is a normal case,** not a cluster with something missing: a more powerful computer has files and a shell, and a run is a process with its number.
- **A remote computer with Windows is not made now, and nothing may prevent it.** OpenSSH for Windows has SFTP too, so the files work in the same way. What is different is the shell and the paths. So no line of `sh` is written outside of the *Shell* part, a path of there is never joined with the rules of this computer, and the first connection finds out which shell there is; one that is not known is refused in words.

**Order:** the interface with this computer behind it; the browser of files and the editor on a computer by SSH; Run, with batch scripts; the session of Python, whose program is built; Google Colab. Results into the project and to the agent go with Run, the modules with the form, and the terminal after Run. Anything else, as variables kept with a name or checks before sending, waits until its lack is felt in use.

**How the folder is reached.** Tried on 2026-12-29 with `sshfs` 3.7.6 on Linux and no network, over a local SFTP program. The maintainer chose the second:

| | Mounted with `sshfs` | SFTP spoken by the application |
|---|---|---|
| The network stalls | Four reads that wait take all the file threads of Node: a file of *this* computer could not be read either in 4 s | Only that request waits |
| The connection dies | The folder looks empty: "no such file" | It is known, and said |
| A file changes there | Not told (0 changes of 1) | Not told: it is asked |
| To install | `sshfs`; WinFsp and SSHFS-Win on Windows; macFUSE or FUSE-T on macOS | Nothing: the `ssh` that is used already |

Option B was rejected above because the project has to open with no connection. It still does: only the folder of the analysis lives there.

**Amended 2026-12-31.** The page of a computer leads to a folder of it: **Work in a folder there…**, beside *Ask now*. Until then the
page that a person sees after they add a computer spoke only of sending jobs, and the way to a folder was a menu of another page. The
computers whose folders can be opened are read again when one is added or taken out.
