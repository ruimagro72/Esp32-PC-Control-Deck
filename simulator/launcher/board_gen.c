#include "board_gen.h"

#include <ctype.h>
#include <stdio.h>
#include <string.h>

static int starts_with_nocase(const char *s, const char *prefix) {
    for (; *prefix; s++, prefix++)
        if (tolower((unsigned char)*s) != tolower((unsigned char)*prefix)) return 0;
    return 1;
}

/* Registers a touch controller reports while idle, so the driver's probe passes. Controllers not listed here get
 * an empty register file (acknowledges, reads back what was written). */
static const char *touch_idle_regs(const char *controller) {
    if (starts_with_nocase(controller, "FT6336"))
        return ", \"regs\": { \"0xA3\": \"0x00\", \"0xA6\": \"0x11\", \"0xA8\": \"0x11\", \"0x00\": \"0x00\" }";
    return "";
}

static int add_device(FILE *f, int *n, const char *name, const char *addr, const char *regs) {
    if (!addr || !addr[0]) return 0;
    for (int port = 0; port < 2; port++) {
        fprintf(f, "%s    \"%s_i2c%d\": { \"type\": \"regfile\", \"i2c\": %d, \"addr\": \"%s\"%s }",
                (*n)++ ? ",\n" : "", name, port, port, addr, regs);
    }
    return 1;
}

int board_gen_write(const sim_board_t *b, const char *touch_controller, const char *out_path) {
    if (!b || !out_path || !out_path[0]) return -1;
    const char *tc = (touch_controller && touch_controller[0]) ? touch_controller : b->touch_input.controller;
    int has_touch = b->touch_input.i2c_addr[0] && strcmp(b->touch_input.bus, "i2c") == 0;
    int has_codec = b->audio.codec[0] && b->audio.codec_i2c_addr[0];
    if (!has_touch && !has_codec) return 1;

    FILE *f = fopen(out_path, "w");
    if (!f) return -1;
    int n = 0;
    fputs("{\n  \"devices\": {\n", f);
    if (has_touch) add_device(f, &n, "touch", b->touch_input.i2c_addr, touch_idle_regs(tc));
    if (has_codec) add_device(f, &n, "codec", b->audio.codec_i2c_addr, "");
    fputs("\n  }\n}\n", f);
    return fclose(f) == 0 ? 0 : -1;
}
