# ADR-0108 — An environment is where and with what, and after it is set up nothing else changes

**Date:** 2026-12-29
**Status:** Accepted (2026-12-29). The maintainer asked for it: an analysis is created *in* a place, with a whole environment there, and the use of it is as transparent as possible once it is set up.
**Implementation:** none yet.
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

5. **The project is the truth, and it is in step by itself.** The environment says which folders of the project go there; the form proposes those of the analysis and its data, with their size. Before a run what changed here is sent; after it, what the run made comes back.
   - A file over 50 MB stays there until it is asked for, and is seen as such.
   - A file that changed on both sides is not replaced: the person is asked.
   - Nothing is deleted in the project because it was deleted there.
   - The library, its PDFs, the manuscripts and the application's own records never go.

6. **The files of the environment are seen in Analysis.** The panel shows the folders of the project and, when the environment is elsewhere, also those of that computer: size, date, and where each file is. From there a file is opened, brought, sent, renamed or deleted, and a folder of there can be used by the code without copying it: a large data set stays where it is.

7. **A long run is the same work left alone.** *Run in the background* uses the environment of the file, wherever it is, and becomes a job there. It is not a way to choose another place.

8. **It is tried when it is made.** The form connects, loads the modules, starts the Python and says its version, and says what is missing. A Python that cannot run cells for lack of `ipykernel` is offered a small environment beside it, in the folder of the application there. An environment that did not start is not saved as good.

9. **A session gives back what it takes.** It stops after the same time without use as here, and when the person stops it. It ends only by its own number, after asking the queue that it is ours.

10. **What was not known is still said** (ADR-0087 decision 7), and a run is recorded with its environment, the computer, and the lock or the modules. Modules are *not pinned*.

11. **The agent works in the environment of the file**, under the same permissions as on this computer. It never has a shell there. A job is still asked about each time.

12. **A project that stays on this computer** cannot use an environment elsewhere, and the list says why.

## Order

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
