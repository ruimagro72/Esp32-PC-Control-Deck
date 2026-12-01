# Launcher Console tab

Status: compiled, not run at runtime (no launcher session with a live emulator recorded for this tab). Code: `simulator/launcher/sim_launcher.c`, function `build_console_page` and the `console_*` helpers (search "Console tab").

## What it does

The Console tab (bottom dock, next to the esp-emu log, host/cosim log and Info) shows the UART0 output of the running emulator instance and sends typed lines to it.

| Part | Behaviour |
|---|---|
| Connection | TCP to `127.0.0.1` at the UART port of the current instance. Non-blocking connect, status shown in the row above the view |
| Connect button | Starts a connection now. Disabled while connected |
| Auto-connect | A 1 s timer connects while disconnected and the emulator runs; this also reconnects after an emulator restart |
| View | Read-only text, newest 2000 lines kept. Follows the end while scrolled to the bottom (same rule as the log views) |
| Text filter | Only printable ASCII, LF and TAB are kept; CR is dropped; other bytes show as `.` |
| Entry line | Enter sends the line plus CRLF (UART line ending). No local echo: the firmware shows what it does |
| History | Last 100 sent lines (no immediate repeats). Up and Down step through them; past the newest line the entry is empty |
| Errors | Refused connect, closed socket, read error and send failure only change the status text; nothing is raised. Sending while disconnected prints a note in the view |

## Port rule

UART port = **5555 + 10 × N**, where N is the instance (0 to 99). Source: `sim_ports_for_instance` in `simulator/launcher/config.c`. The other ports of the same instance are cosim 5591 + 10N, control 5556 + 10N and GDB 3333 + 10N. Instance 0 gives UART 5555.

## One-socket caveat

The esp-emu help (1.1.0) names one socket for `--uart-tcp <HOST:PORT>`, and QEMU's `-serial tcp,server,nowait` model accepts one client at a time. No option for several clients was found. The tab keeps one socket; a second client (for example `emu console` in a terminal) may be refused or may take the port, and this was not tested. Close one of them before using the other.

## Not verified

- Runtime: connect, output display, send, history keys, reconnect after emulator restart, filter of non-ASCII bytes.
- Two clients at the same time (see caveat).
- Behaviour with more than one emulator instance (the tab follows the instance selected in the launcher).

Related: [LAUNCHER-HELP.md](./LAUNCHER-HELP.md), [README.md](./README.md).
