"""Opens the address in a bare window of WebKitGTK, the engine Tauri uses on Linux, and prints what bench.js measured."""

import os
import sys

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import GLib, Gtk, WebKit2  # noqa: E402

here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, here)
import memory  # noqa: E402

script = open(os.path.join(here, "bench.js")).read()
window = Gtk.Window()
window.set_default_size(1440, 900)
view = WebKit2.WebView.new_with_context(WebKit2.WebContext.new_ephemeral())
window.add(view)


def loaded(_view, event):
    if event == WebKit2.LoadEvent.COMMITTED:
        view.evaluate_javascript(script, -1, None, None, None, None)


def finish():
    memory.show(os.getpid())
    Gtk.main_quit()


def titled(*_):
    title = view.get_title() or ""
    if title.startswith("BENCH"):
        print(title[5:])
        GLib.timeout_add(2000, finish)


view.connect("load-changed", loaded)
view.connect("notify::title", titled)
window.show_all()
view.load_uri(sys.argv[1])
GLib.timeout_add_seconds(110, Gtk.main_quit)
Gtk.main()
