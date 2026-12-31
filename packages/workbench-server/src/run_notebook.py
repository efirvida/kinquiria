"""Runs a notebook again, cell after cell, from the folder where this is called:

    python environment/run_notebook.py analysis/fit.ipynb

What it shows is written beside it, as analysis/fit.run.ipynb: the notebook itself is not changed. It stops at the
first cell with an error, and then ends with one. It needs only ipykernel, which the environment of a notebook has.
"""

import json
import os
import sys

from jupyter_client.manager import start_new_kernel


def run(path):
    with open(path, encoding="utf-8") as file:
        notebook = json.load(file)
    manager, client = start_new_kernel(kernel_name="python3", cwd=os.getcwd())
    failed = None
    try:
        code = [cell for cell in notebook["cells"] if cell["cell_type"] == "code"]
        for number, cell in enumerate(code, 1):
            shown = []

            def show(message, shown=shown):
                kind, content = message["msg_type"], dict(message["content"])
                if kind in ("stream", "display_data", "execute_result", "error"):
                    content.pop("transient", None)
                    shown.append({"output_type": kind, **content})
                elif kind == "clear_output":
                    shown.clear()

            source = cell["source"]
            text = source if isinstance(source, str) else "".join(source)
            reply = client.execute_interactive(text, allow_stdin=False, output_hook=show)["content"]
            cell["outputs"], cell["execution_count"] = shown, reply.get("execution_count")
            print(f"cell {number} of {len(code)}: {reply['status']}", flush=True)
            if reply["status"] != "ok":
                failed = f"{reply.get('ename', 'Error')}: {reply.get('evalue', '')}"
                break
    finally:
        client.stop_channels()
        manager.shutdown_kernel(now=True)
    made = f"{os.path.splitext(path)[0]}.run.ipynb"
    with open(made, "w", encoding="utf-8") as file:
        json.dump(notebook, file, ensure_ascii=False, indent=1)
        file.write("\n")
    print(made)
    return failed


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    sys.exit(run(sys.argv[1]))
