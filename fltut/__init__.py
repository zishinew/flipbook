"""fltut, the engine behind Flipbook: FL Studio projects to 'how to make beats like' tutorial videos."""
import os as _os
import sys as _sys

# numpy's maths library on a Mac (Apple Accelerate) hangs in forked processes once it has started
# threads of its own. The video is drawn by forked worker processes (render._render_parallel), so
# it stays on one thread; the speed comes from the processes. FORK_SAFE: this took effect in time.
_was = _os.environ.get("VECLIB_MAXIMUM_THREADS")
_os.environ.setdefault("VECLIB_MAXIMUM_THREADS", "1")
FORK_SAFE = _os.environ["VECLIB_MAXIMUM_THREADS"] == "1" and ("numpy" not in _sys.modules or _was == "1")
