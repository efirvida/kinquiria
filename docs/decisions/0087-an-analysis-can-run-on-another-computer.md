# ADR-0087 — An analysis can run on another computer

**Date:** 2026-12-25
**Status:** Accepted (2026-12-28). Proposed on 2026-12-25, when the maintainer asked for it and left it for later; on 2026-12-28 the maintainer gave a cluster to build it against and asked for pages to manage these computers and to see the state of the jobs. The amendment of that day, below, comes before what it contradicts.
**Implementation:** built for a cluster with Slurm, a computer by SSH with no queue, and Google Colab; see *State of 2026-12-28*.
**Supersedes:** the closing of M5 "for lack of demand" (the milestone of extensions and remote compute, 2026-10-23): the maintainer's request is the demand.
**Related:** [ADR-0003](0003-incremental-validation-roadmap.md); [ADR-0042](0042-execution-environment-and-isolation-provenance.md); [ADR-0043](0043-notebook-provenance-jobs-and-environment-state-not-built.md) (Jobs); [ADR-0046](0046-a-confirmation-shows-the-change-it-asks-for.md); [ADR-0061](0061-environments-are-made-with-pixi-and-notebooks-run-in-them.md); [ADR-0077](0077-an-analysis-role-instead-of-a-programming-agent.md); issue #35 (Slurm)

## Context

Scripts and notebooks run on the person's computer. Some analyses need more: days of time, more memory, a GPU, or data that already is on the cluster. Today the person leaves the application, copies files by hand, and brings back results that nothing ties to the code that made them. That tie is what the application is for.

What carries the weight:

1. **The run outlives the connection.** The laptop is closed, the network falls. A job must go on, and the application must find it again.
2. **The person's access is theirs.** Keys, passwords and second factors are not the application's to read or keep.
3. **Data leaves the computer.** Some may not (patients, agreements). What goes, and where, is seen before it goes.
4. **A cluster has rules**: no work on the login node, queues, accounts, often no internet on the nodes.
5. **A remote result is worth what a local one is** only if code, data, environment and machine are recorded.

Checked on 2026-12-25: Google publishes a [Colab CLI](https://github.com/googlecolab/google-colab-cli) (Apache-2.0, Linux and macOS, not Windows) that opens a runtime, runs a script or a notebook, moves files and stops it. Colab's [FAQ](https://research.google.com/colaboratory/faq.html) restricts SSH and remote control on runtimes of accounts with no compute units, and says runtimes can end without notice. Slurm gives the id of a job with [`sbatch --parsable`](https://slurm.schedmd.com/sbatch.html) and its state as JSON with [`sacct --json`](https://slurm.schedmd.com/sacct.html). None of it has been tried here.

## Decision

1. **Where it runs is a choice of the run**, beside the environment: *This computer* (the default) or a computer the person added. Scripts and notebooks have the same button and the same record wherever they run. Nothing else in the application changes with the place.

2. **Three kinds of computer, one contract** (`ComputeBackend`: submit, poll, cancel, and now send and bring files):
   - **A computer by SSH.** The job is started detached, writes its state and its output to its own folder, and is found again after a disconnection.
   - **A cluster by SSH.** The same connection, with the job sent to Slurm: time, memory, cores, GPU, partition and account. Nothing but sending, asking and copying is done on the login node. The state is asked for at most once a minute.
   - **Google Colab**, through Google's own CLI, which the person installs and signs in to. The runtime is stopped when the run ends, fails or is cancelled. No tunnel or other way around its terms.

   Another queue (PBS, SGE) or a cloud is another backend and not another design.

3. **The access is the system's.** The application calls the `ssh` of the computer with the person's own configuration. It never reads a private key and never keeps a password. A second factor or a new host key is asked in a window, with what `ssh` says. A computer is added by the person, by name; the application does not look for computers.

4. **What goes is shown first**: the code, the declared input files, and the environment, with their sizes and the destination. Never the whole project, the library or its PDFs. A project can be marked *stays on this computer*, and then no run leaves it. Colab says that the files go to Google.

5. **The environment travels as its lock** ([ADR-0061](0061-environments-are-made-with-pixi-and-notebooks-run-in-them.md)), solved also for the platform of the other computer. Where the nodes have no internet it goes packed. If the person prefers what the cluster has (`module load …`), they write those lines and the run is recorded as *not pinned*.

6. **What comes back** is the output, the log and the files the run declares, each with its hash. A large file can stay there: the record keeps its path, size and hash, and *Bring* copies it. The run record has what a local one has, plus the name the person gave to the computer, its processor, memory and GPU, the id of the job, and the times in the queue and running. A value of a remote run enters the manuscript as any other.

7. **What is not known is said.** A computer that does not answer leaves the run as *not known since 14:20*, never as finished or failed. A job that ran out of time or memory says so.

8. **With the agent, the person approves.** The agent can propose a remote run (the place, the resources, what is sent, the longest time and the cost when it can be known) and it is a card the person accepts, as any change ([ADR-0046](0046-a-confirmation-shows-the-change-it-asks-for.md)). The approval is for that run, or for a number of runs, on one computer, until a date (`Grant`). The agent has no shell on the other computer and never sees a credential. Without a model everything of this record works the same.

9. **An interactive notebook on another computer comes last.** The kernel is one more process at the end of an `ssh`, but a session that depends on the connection is another problem than a job: variables are lost when it falls. Runs of a whole notebook come first.

**Order:** SSH; Slurm; Colab; the remote kernel. Each is useful alone. The *Jobs* card of ADR-0043 is where they are seen. Mockups before building.

## Amendment, 2026-12-28: a cluster with Slurm first

A look at a real national centre, which only read, settled what was open.

1. **The order is Slurm, Colab, a computer by SSH, the remote kernel.** The first is what the maintainer has and needs.
2. **Only what was sent from here can be stopped from here.** The person has real jobs on the same account. They are shown, in a list apart, and have no control. To stop one of ours the application uses its number, after asking the queue that this number still has the name that we gave it: a centre uses its numbers again. No command that chooses jobs by person, name or state is ever sent.
3. **The limits are of the account, and the page says so.** A queue can let a person have three jobs running, or only one. A job sent from here takes one of those places from the person's others, so the queue shows how many are taken before one is sent.
4. **The folder of the work is chosen, and tried.** The home folder is often not seen by the nodes. The application proposes the scratch folder when there is one, makes in it a folder of its own, and works nowhere else.
5. **The first version takes the environment of the cluster**: the lines that the person writes (`module load …`), kept with the computer and with each run, which is recorded as *not pinned* (decision 5). Sending the packed lock comes after.
6. **What is sent is known from the last run here**: the script, and the files of the project that it read. The person adds or takes away. Nothing else goes.
7. **Bringing the results is a press.** The application says which files are new or changed, and their size. One that would replace a file that the person has changed since is asked about.
8. **A job is written down before it is sent**, with a name that no other has. If the connection falls in between, it is looked for by that name and not sent twice. It is never sent again by the queue on its own (`--no-requeue`).
9. **Why it failed is said in words**: it ran out of memory, or of time; the node failed; the lines before the script failed; the script ended with an error; somebody cancelled it.
10. **One question for all.** While a job waits or runs and the project is open, the queue is asked once a minute, in one connection, for everything at once.
11. **The pages.** *Computers*, reached from *Where this runs* and from Settings, as *Environments* is: the jobs sent, the others of the account, the queues and the details. The job itself also stays beside its script, with those that run here. Mockup: `computers.html`.

## Options considered

### Option A — Only document how to do it by hand

- **Pros:** Nothing to build.
- **Cons:** The results return with no tie to the code, data and environment.
- **Rejected because:** it is today's gap.

### Option B — A terminal inside the application

- **Pros:** Anything can be done with it.
- **Cons:** Nothing of what is done is recorded, and an agent with it would have the person's whole access.
- **Rejected because:** of points 2 and 5 of the context. The person already has a terminal.

### Option C — A server of ours on the other computer (as VS Code's or JupyterHub)

- **Pros:** Good for interactive work.
- **Cons:** Something to install, update and keep safe on computers that are not the person's; many clusters forbid it on the login node.
- **Rejected because:** `ssh` and the queue are already there.

### Option D — Slurm's REST API instead of SSH

- **Pros:** Structured answers.
- **Cons:** The centre must run it and give tokens. Files still need another way.
- **Rejected as the first way**, not for good: it would be another backend.

### Option E — One cloud of ours

- **Rejected because:** it would make the application a service, with accounts, costs and other people's data.

## Consequences

### Positive

- A result of a cluster has the same provenance as one of the laptop.
- The laptop can be closed.
- The same record serves for a workstation in the next room and for a national centre.

### Negative

- Every centre is different. Some will not work, or only with lines the person writes.
- Solving an environment for another platform can fail where the local one works.
- Colab can change its CLI, its limits or its terms, and it is not offered on Windows.
- Copies of data remain on the other computer until the person deletes them: the record says where, and *Delete there* is offered and never automatic.
- It cannot be tested only with simulations: it needs a computer by SSH and a small Slurm in a container, and one real centre before it is called done.

### Neutral

- ADR-0003 asks for demonstrated demand and for the reuse test (#58) before remote execution. The demand is this request; #58 is still open, and accepting this record sets that condition aside for this case.

## Compliance

- **ADR-0042:** the record says what isolated the run. On another computer it is the account of the person, and it says so.
- **ADR-0046:** the confirmation shows what goes, where, and for how long.
- **ADR-0077:** no code sessions come back with this: the agent proposes a run, and does not work on the other computer.

## When it is taken up

It needs a real job, and a computer the maintainer gives permission to use, to try the first part on.

## State of 2026-12-28

The first part is built: a cluster with Slurm, its page, and scripts and notebooks sent to it, followed, stopped and brought back. It was tried on one real centre, with two jobs of a few seconds: one ended and brought its result, and one was stopped by its number.

**How the agent does it (decision 8).** It has two tools: one reads the computers, their queues and the jobs of the project, and one proposes a job. The card shows what it asks for, the code and the files, and it is asked again when a file changed meanwhile. Each job is asked about on its own: the answer is never remembered, because what runs there has the person's whole account. The agent cannot stop a job, change one or bring its files. It is told how many other jobs the person has, and not what they are.

**What is left:**

- Nothing of the decision. **An approval for several runs until a date is withdrawn** (decision 8, 2026-12-30): what a job runs there has the whole account of the person, and the card with its code is the only thing between the two. A series of runs can be one script that goes through them, which is asked about once.
- **The kernel on the other computer** is of [ADR-0108](0108-an-environment-is-where-and-with-what.md), where the whole analysis lives there.

**Google Colab** was built the same day, as decision 2 says, and tried with a free account: a job on a CPU, one on a T4 and one that was stopped. Each job has a machine of its own.

- **How it goes on alone.** Google's program starts the job and is then ended; the machine goes on, and its files can be read while it works. When the job ends, what it made is copied to this computer, and only then is the machine given back. It is not in the project until the person brings it.
- **What can be lost.** With the application closed for long after the end, Google ends the idle machine, and the files with it. The window says it before the job is sent.
- **Which machines are touched.** The application has its own list of machines, apart from the person's, and ends only those in it, by their exact name.
- **What is chosen.** A machine, and not its cores. Those that need a paid plan are offered, and Google's refusal is shown in its words.
- **Limits.** 200 MB can be sent, in pieces, because the program gives up on one large file; 1 GB of what a job made is brought. An address in an error is never shown, since it carries the key of the machine.
- **Not on Windows**, where Google's program does not run: there it is not offered.

**A computer by SSH with no queue** (decision 2) was built the same day, and tried with a real SSH server and with the agent. The person adds it as a cluster; the application sees that it has no Slurm. It has to have Linux.

- **A job starts at once** and goes on with nobody connected. Its folder says its process, when it began and with what it ended, so nothing has to stay running to watch it.
- **Whose process it is.** The numbers of processes are used again, so ours is the one that also began at the instant written down, since the same start of the computer. Only then is it stopped, with all that it started.
- **What is asked for** is a number of cores, which the job is told to use; nothing there makes it. The window and the agent see how many are in use, by anybody. The memory is not chosen.
- **Its time** ends it here too, since there is no queue to do it.
- **Why it failed**: also that the computer was restarted. Only a job that the system ended for lack of memory is said to have run out of it.

**Delete there.** To take a job out of the list asks first, and can delete its folder on the other computer. It says how many of its files are in the project.

**A notebook that was sent is not written in the record of runs**, and will not be: neither is one that runs here as a job. That record is of the scripts, and a notebook keeps its own in its cells, which a job does not touch. The job itself keeps what was sent, what it printed and what it made.

**A project that stays here** (decision 4): *Settings, Notebooks and environments, Do not send jobs to other computers*, for one project or for all. With it on no job is sent, neither by the person nor by the agent, and the pages say why. It is about jobs: what the agent reads still goes to its model, and the setting says so.

**The environment of the project goes with a job** (decision 5; 2026-12-28), when the person or the agent chooses it in place of the Python of the other computer:

- **It is packed here** from its lock with `pixi-pack`, for the processor of the other computer, so its nodes need no internet and no pixi. A lock that was not solved for that system is solved in a copy; the one of the project does not change.
- **It is sent once.** Every later job with the same lock uses the copy that is there. Two jobs that need it at the same time wait for one pack. It goes compressed, and the job says how much of it has gone, because it can take minutes.
- **It is unpacked where the job runs**, by the first job that needs it. The job is written down with the name and the lock of the environment, and is no longer *not pinned*.
- **What it takes there is seen**, in the details of the computer, and is deleted there when no job uses it.
- **Not on Colab**, whose machine ends with each job and would need it every time.

Tried on a real cluster with Slurm whose own Python is 3.6: a job ran with Python 3.12 and the numpy of the lock. The pack was 114 MB and took eight minutes over a slow line, before it was compressed (82 MB now); unpacking took 83 s, and the job after it began at once.

## Amendment, 2026-12-29: a connection has its fields, and Colab its steps

The maintainer rejected the one field that asked for *what you write after ssh*. It replaces "by name" in decision 3.

- **A computer has a server, a port, a user, a key file and, when it is only reached from inside its network, a server to go through.** Only the server is needed: what is left empty is what the `ssh` settings of the person say, so a name of those settings is still a server. Each field goes to `ssh` as its own option, and one that could be read as another option is refused.
- **The key is a path.** It is not read or copied. The application still keeps no password.
- **What was copied from a terminal is spread in its fields**: `ssh -p 2222 me@server` is understood where the server goes.
- **When it does not connect**, the window gives the exact line to try in a terminal.
- **A change that does not connect is not kept**, and the computer goes on being reached as before.
- **Colab says what it needs, step by step**: Google's program, and the account. It looks as soon as Colab is chosen, and again when the person comes back from the terminal. The application shows the lines and does not run them. The program is also looked for where `uv` puts it, which the path of a program opened from the desktop often does not have.

## Review of 2026-12-25 (past)

Not built, by the maintainer's word (written and thought, outside the first version). It needs a computer of the maintainer's to run on, which nobody has allowed.
