#include "emu_opts.h"
#include <stdio.h>
#include <unistd.h>
#include <stdlib.h>
#include <string.h>

#define MAX_OPTS 96
#define MAX_CHOICES 24

typedef struct {
    char flag[48];          /* "--timeout" */
    char meta[64];          /* "<TIMEOUT>", empty for a switch */
    char group[40];
    GString *desc;
    char *choices[MAX_CHOICES];
    int nchoices;
    gboolean repeat;        /* the option may be given several times */
    GtkWidget *check, *value;
} Opt;

typedef struct {
    Opt opts[MAX_OPTS];
    int n;
    GtkWidget *store;
    gboolean syncing;
    GString *unknown;       /* arguments in the store that no option here owns, kept as typed */
} Page;

/* Options another tab of the launcher already drives. Showing them twice would give two owners. */
static const char *const k_elsewhere[] = {
    "--chip", "--firmware", "--psram-size", "--sd", "--uart-tcp", "--cosim-tcp", "--cosim-board",
    "--gdb", "--gdb-halt", "--trace", "--elf", "--help", "--version", NULL
};

static gboolean is_elsewhere(const char *flag) {
    for (int i = 0; k_elsewhere[i]; i++) if (strcmp(k_elsewhere[i], flag) == 0) return TRUE;
    return FALSE;
}

static Opt *find_opt(Page *pg, const char *flag) {
    for (int i = 0; i < pg->n; i++) if (strcmp(pg->opts[i].flag, flag) == 0) return &pg->opts[i];
    return NULL;
}

static void fill_choices(Opt *o) {
    const char *p = strstr(o->desc->str, "possible values:");
    if (!p) return;
    p += strlen("possible values:");
    const char *end = strchr(p, ']');
    if (!end) return;
    char *list = g_strndup(p, (gsize)(end - p));
    char **parts = g_strsplit(list, ",", -1);
    for (int i = 0; parts[i] && o->nchoices < MAX_CHOICES; i++) {
        char *s = g_strstrip(parts[i]);
        if (*s) o->choices[o->nchoices++] = g_strdup(s);
    }
    g_strfreev(parts);
    g_free(list);
}

/* Reads the option list out of the `--help` text. Option lines start with a dash at an indent of 2 to 6,
 * their description lines are indented further, group names are unindented and end with a colon. */
static void parse_help(Page *pg, const char *text) {
    char group[40] = "Options";
    Opt *cur = NULL;
    char **lines = g_strsplit(text, "\n", -1);
    for (int i = 0; lines[i]; i++) {
        char *ln = lines[i];
        size_t len = strlen(ln);
        while (len && (ln[len - 1] == '\r' || ln[len - 1] == ' ')) ln[--len] = '\0';
        if (strncmp(ln, "Subcommands:", 12) == 0) break;
        int ind = 0;
        while (ln[ind] == ' ') ind++;
        if (!len) { if (cur) g_string_append_c(cur->desc, '\n'); continue; }
        if (ind == 0) {
            if (ln[len - 1] == ':' && g_ascii_isupper(ln[0]) && !strchr(ln, ' ')) {
                snprintf(group, sizeof(group), "%.*s", (int)len - 1, ln);
                cur = NULL;
            } else if (ln[len - 1] == ':' && g_ascii_isupper(ln[0]) && strncmp(ln, "Usage", 5) != 0) {
                snprintf(group, sizeof(group), "%.*s", (int)len - 1, ln);
                cur = NULL;
            }
            continue;
        }
        if (ind <= 6 && ln[ind] == '-') {
            cur = NULL;
            const char *dd = strstr(ln, "--");
            if (!dd || pg->n >= MAX_OPTS) continue;
            Opt *o = &pg->opts[pg->n];
            memset(o, 0, sizeof(*o));
            size_t k = 0;
            while (dd[k] && dd[k] != ' ' && dd[k] != ',' && k < sizeof(o->flag) - 1) { o->flag[k] = dd[k]; k++; }
            o->flag[k] = '\0';
            const char *lt = strchr(dd, '<');
            if (lt) snprintf(o->meta, sizeof(o->meta), "%s", lt);
            else if (strchr(dd, '[')) { const char *br = strchr(dd, '['); snprintf(o->meta, sizeof(o->meta), "%s", br); }
            o->repeat = strstr(ln, "...") != NULL;
            snprintf(o->group, sizeof(o->group), "%s", group);
            o->desc = g_string_new("");
            if (is_elsewhere(o->flag)) { g_string_free(o->desc, TRUE); continue; }
            pg->n++;
            cur = o;
            continue;
        }
        if (cur && ind >= 8) {
            if (cur->desc->len && cur->desc->str[cur->desc->len - 1] != '\n') g_string_append_c(cur->desc, ' ');
            g_string_append(cur->desc, ln + ind);
        }
    }
    g_strfreev(lines);
    for (int i = 0; i < pg->n; i++) {
        Opt *o = &pg->opts[i];
        char *low = g_ascii_strdown(o->desc->str, -1);
        if (strstr(low, "repeat") || strstr(low, "several paths")) o->repeat = TRUE;
        g_free(low);
        if (o->meta[0]) fill_choices(o);
    }
}

static char *quote_arg(const char *s) {
    if (*s && strspn(s, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_./:=,@%+-") == strlen(s))
        return g_strdup(s);
    return g_shell_quote(s);
}

static const char *value_text(Opt *o, char **tmp) {
    *tmp = NULL;
    if (GTK_IS_COMBO_BOX_TEXT(o->value)) { *tmp = gtk_combo_box_text_get_active_text(GTK_COMBO_BOX_TEXT(o->value)); return *tmp ? *tmp : ""; }
    return gtk_entry_get_text(GTK_ENTRY(o->value));
}

static void write_store(Page *pg) {
    GString *out = g_string_new("");
    for (int i = 0; i < pg->n; i++) {
        Opt *o = &pg->opts[i];
        if (!gtk_toggle_button_get_active(GTK_TOGGLE_BUTTON(o->check))) continue;
        if (!o->meta[0]) { g_string_append_printf(out, "%s%s", out->len ? " " : "", o->flag); continue; }
        char *tmp; const char *v = value_text(o, &tmp);
        char **vals = g_strsplit(v, o->repeat ? "|" : "\x01", -1);   /* one flag per value for repeatable options */
        for (int k = 0; vals[k]; k++) {
            char *s = g_strstrip(vals[k]);
            if (!*s) continue;
            char *q = quote_arg(s);
            g_string_append_printf(out, "%s%s %s", out->len ? " " : "", o->flag, q);
            g_free(q);
        }
        g_strfreev(vals);
        g_free(tmp);
    }
    if (pg->unknown->len) g_string_append_printf(out, "%s%s", out->len ? " " : "", pg->unknown->str);
    if (strcmp(gtk_entry_get_text(GTK_ENTRY(pg->store)), out->str) != 0) gtk_entry_set_text(GTK_ENTRY(pg->store), out->str);
    g_string_free(out, TRUE);
}

static void set_value(Opt *o, const char *v) {
    if (GTK_IS_COMBO_BOX_TEXT(o->value)) {
        for (int i = 0; i < o->nchoices; i++)
            if (strcmp(o->choices[i], v) == 0) { gtk_combo_box_set_active(GTK_COMBO_BOX(o->value), i + 1); return; }
        gtk_combo_box_set_active(GTK_COMBO_BOX(o->value), 0);
    } else gtk_entry_set_text(GTK_ENTRY(o->value), v);
}

static void read_store(Page *pg) {
    gchar **argv = NULL; gint argc = 0;
    const char *text = gtk_entry_get_text(GTK_ENTRY(pg->store));
    if (!g_shell_parse_argv(text, &argc, &argv, NULL)) return;   /* half-typed quote: leave the page as it is */
    gboolean seen[MAX_OPTS] = { FALSE };
    for (int i = 0; i < pg->n; i++) gtk_toggle_button_set_active(GTK_TOGGLE_BUTTON(pg->opts[i].check), FALSE);
    g_string_truncate(pg->unknown, 0);
    for (int a = 0; a < argc; a++) {
        Opt *o = find_opt(pg, argv[a]);
        if (!o) {
            char *q = quote_arg(argv[a]);
            g_string_append_printf(pg->unknown, "%s%s", pg->unknown->len ? " " : "", q);
            g_free(q);
            continue;
        }
        int idx = (int)(o - pg->opts);
        gtk_toggle_button_set_active(GTK_TOGGLE_BUTTON(o->check), TRUE);
        if (!o->meta[0]) continue;
        if (a + 1 >= argc || strncmp(argv[a + 1], "--", 2) == 0) {   /* valued flag with no value: keep it as typed */
            gtk_toggle_button_set_active(GTK_TOGGLE_BUTTON(o->check), FALSE);
            g_string_append_printf(pg->unknown, "%s%s", pg->unknown->len ? " " : "", argv[a]);
            continue;
        }
        const char *v = argv[++a];
        if (o->repeat && seen[idx]) {
            char *tmp; const char *old = value_text(o, &tmp);
            char *joined = g_strdup_printf("%s|%s", old, v);
            gtk_entry_set_text(GTK_ENTRY(o->value), joined);
            g_free(joined); g_free(tmp);
        } else set_value(o, v);
        seen[idx] = TRUE;
    }
    g_strfreev(argv);
}

static void on_widget_changed(GtkWidget *w, gpointer data) {
    (void)w; Page *pg = data;
    if (pg->syncing) return;
    pg->syncing = TRUE; write_store(pg); pg->syncing = FALSE;
}

static void on_store_changed(GtkEditable *e, gpointer data) {
    (void)e; Page *pg = data;
    if (pg->syncing) return;
    pg->syncing = TRUE; read_store(pg); pg->syncing = FALSE;
}

static char *run_help(const char *emu_path) {
    if (!emu_path || !emu_path[0] || access(emu_path, X_OK) != 0) return NULL;
    char *cmd = g_strdup_printf("%s --help 2>&1", g_shell_quote(emu_path));
    FILE *f = popen(cmd, "r");
    g_free(cmd);
    if (!f) return NULL;
    GString *s = g_string_new("");
    char buf[4096]; size_t n;
    while ((n = fread(buf, 1, sizeof(buf), f)) > 0) g_string_append_len(s, buf, (gssize)n);
    pclose(f);
    return g_string_free(s, FALSE);
}

GtkWidget *emu_opts_build(GtkWidget *store, const char *emu_path) {
    GtkWidget *sc = gtk_scrolled_window_new(NULL, NULL);
    gtk_scrolled_window_set_policy(GTK_SCROLLED_WINDOW(sc), GTK_POLICY_NEVER, GTK_POLICY_AUTOMATIC);
    GtkWidget *box = gtk_box_new(GTK_ORIENTATION_VERTICAL, 8);
    gtk_container_set_border_width(GTK_CONTAINER(box), 8);
    gtk_container_add(GTK_CONTAINER(sc), box);

    char *help = run_help(emu_path);
    if (!help) {
        char *msg = g_strdup_printf("Cannot run %s --help: the esp-emu options cannot be listed.", emu_path ? emu_path : "esp-emu");
        gtk_box_pack_start(GTK_BOX(box), gtk_label_new(msg), FALSE, FALSE, 0);
        g_free(msg);
        return sc;
    }
    Page *pg = g_new0(Page, 1);
    pg->store = store;
    pg->unknown = g_string_new("");
    parse_help(pg, help);
    g_free(help);

    GtkWidget *intro = gtk_label_new("Every option of the esp-emu executable, read from its --help. They fill the Extra args field.");
    gtk_label_set_xalign(GTK_LABEL(intro), 0);
    gtk_label_set_line_wrap(GTK_LABEL(intro), TRUE);
    gtk_box_pack_start(GTK_BOX(box), intro, FALSE, FALSE, 0);

    char cur_group[40] = "";
    GtkWidget *grid = NULL; int row = 0;
    for (int i = 0; i < pg->n; i++) {
        Opt *o = &pg->opts[i];
        if (strcmp(cur_group, o->group) != 0) {
            snprintf(cur_group, sizeof(cur_group), "%s", o->group);
            GtkWidget *fr = gtk_frame_new(cur_group);
            grid = gtk_grid_new();
            gtk_grid_set_row_spacing(GTK_GRID(grid), 4); gtk_grid_set_column_spacing(GTK_GRID(grid), 8);
            gtk_container_set_border_width(GTK_CONTAINER(grid), 6);
            gtk_container_add(GTK_CONTAINER(fr), grid);
            gtk_box_pack_start(GTK_BOX(box), fr, FALSE, FALSE, 0);
            row = 0;
        }
        o->check = gtk_check_button_new_with_label(o->flag);
        gtk_grid_attach(GTK_GRID(grid), o->check, 0, row, 1, 1);
        char *tip = g_strstrip(g_strdup(o->desc->str));
        if (o->meta[0]) {
            if (o->nchoices) {
                o->value = gtk_combo_box_text_new();
                gtk_combo_box_text_append_text(GTK_COMBO_BOX_TEXT(o->value), "");
                for (int k = 0; k < o->nchoices; k++) gtk_combo_box_text_append_text(GTK_COMBO_BOX_TEXT(o->value), o->choices[k]);
                gtk_combo_box_set_active(GTK_COMBO_BOX(o->value), 0);
                g_signal_connect(o->value, "changed", G_CALLBACK(on_widget_changed), pg);
            } else {
                o->value = gtk_entry_new();
                gtk_entry_set_placeholder_text(GTK_ENTRY(o->value), o->meta);
                g_signal_connect(o->value, "changed", G_CALLBACK(on_widget_changed), pg);
            }
            gtk_widget_set_hexpand(o->value, TRUE);
            gtk_grid_attach(GTK_GRID(grid), o->value, 1, row, 1, 1);
            if (*tip) gtk_widget_set_tooltip_text(o->value, tip);
        }
        if (*tip) gtk_widget_set_tooltip_text(o->check, tip);
        g_signal_connect(o->check, "toggled", G_CALLBACK(on_widget_changed), pg);
        g_free(tip);
        row++;
    }
    g_signal_connect(store, "changed", G_CALLBACK(on_store_changed), pg);
    pg->syncing = TRUE; read_store(pg); pg->syncing = FALSE;
    return sc;
}
