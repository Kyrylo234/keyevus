"""Hold an OS lock for the foreground worker and its renderer."""
import fcntl
import os
from pathlib import Path
import sys

root = Path(__file__).resolve().parent.parent
directory = root / "output" / "queue"
directory.mkdir(parents=True, exist_ok=True)
fd = os.open(directory / "worker.lock", os.O_CREAT | os.O_RDWR, 0o600)
try:
    fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
except BlockingIOError:
    raise SystemExit("A keyevus worker or renderer already holds the local queue lock.")

if fd != 3:
    os.dup2(fd, 3)
    os.close(fd)
os.set_inheritable(3, True)
os.execvp("node", ["node", str(root / "scripts" / "worker.mjs"), *sys.argv[1:]])
