#ifndef BOARD_GEN_H
#define BOARD_GEN_H

#include "board_catalog.h"

/* Writes the esp-emu --cosim-board file for a board: one `regfile` I2C device for the touch controller and one
 * for the audio codec, from the board catalog entry (controller name, I2C address). `touch_controller` is the
 * profile's touch.controller; "" or NULL = the catalog's. A touch controller with known idle registers gets them
 * (FT6336 family); others get an empty register file. The firmware picks the I2C port, so each device is
 * placed on port 0 and on port 1.
 * Returns 0 = file written, 1 = board has no I2C device to place (nothing written), -1 = error. */
int board_gen_write(const sim_board_t *b, const char *touch_controller, const char *out_path);

#endif
