#ifndef EMU_OPTS_H
#define EMU_OPTS_H

#include <gtk/gtk.h>

/* Page that shows every option the esp-emu executable accepts, read from `esp-emu --help`.
 * The page has no list of its own: a new esp-emu version shows its new options here.
 * `store` is the entry that holds the extra arguments (profile emu_runtime.extra_args). The page
 * writes the options it controls into it and reads them back when the entry changes, so the entry,
 * the page and the saved profile always say the same thing.
 * Options other tabs already control (chip, firmware, psram, sd, uart, cosim port, gdb, trace, elf)
 * are not repeated here. */
GtkWidget *emu_opts_build(GtkWidget *store, const char *emu_path);

#endif
