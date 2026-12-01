// CP/M: a terminal screen for the native Cpm machine (Cpm.start/stop/write/read/running).
// Output is drawn on a text grid (CR, LF, BS, FF, ESC[2J, 0x1A, ADM-3A ESC = row col).
// Input: bottom bar buttons: Type (KryonOS touch keyboard, line sent plus CR), Enter (CR), ^C, Exit.
var W = Display.width(), H = Display.height();
function rgb(r, g, b) { return ((r & 0xF8) << 8) | ((g & 0xFC) << 3) | (b >> 3); }   // RGB565, bytes swapped as KryonOS JS wants
var BG = 0, FG = rgb(220, 230, 220), DIM = rgb(120, 140, 120), ERR = rgb(240, 100, 100), BAR = rgb(30, 70, 160), BTN = rgb(20, 30, 20), WHITE = rgb(255, 255, 255);
var FONT = 1, CW = 6, LH = 10, TOP = 14, BOT = 16;
var COLS = Math.floor(W / CW), ROWS = Math.floor((H - TOP - BOT) / LH);
var grid = [], cx = 0, cy = 0, st = 0, escRow = 0, dirty = true, errMsg = "", blank = "";
var BUTTONS = ["Type", "Enter", "^C", "Exit"];

function initGrid() {
    blank = "";
    for (var i = 0; i < COLS; i++) blank += " ";
    grid = [];
    for (var r = 0; r < ROWS; r++) grid.push(blank);
    cx = 0; cy = 0; st = 0; dirty = true;
}
function clearScreen() {
    for (var r = 0; r < ROWS; r++) grid[r] = blank;
    cx = 0; cy = 0;
}
function lineFeed() {
    if (cy < ROWS - 1) { cy++; return; }
    for (var r = 1; r < ROWS; r++) grid[r - 1] = grid[r];
    grid[ROWS - 1] = blank;
}
function putChar(ch) {
    if (cx >= COLS) { cx = 0; lineFeed(); }
    var row = grid[cy];
    grid[cy] = row.substring(0, cx) + ch + row.substring(cx + 1);
    cx++;
}
function clampCursor() {
    if (cy < 0) cy = 0; else if (cy >= ROWS) cy = ROWS - 1;
    if (cx < 0) cx = 0; else if (cx > COLS) cx = COLS;
}

// Escape state: 0 normal, 1 after ESC, 2 CSI "ESC [" (collect digits), 3 ADM-3A row, 4 ADM-3A column
function escape(c, ch) {
    if (st === 1) {
        if (ch === "[") { st = 2; escRow = 0; return; }
        if (ch === "=") { st = 3; return; }
        st = 0;
    } else if (st === 2) {
        if (ch === "2") { escRow = 2; return; }
        if (ch === "J" && escRow === 2) clearScreen();
        st = 0;
    } else if (st === 3) {
        escRow = c - 32; st = 4;
    } else {
        cy = escRow; cx = c - 32; st = 0; clampCursor();
    }
}
function feed(s) {
    for (var i = 0, n = s.length; i < n; i++) {
        var c = s.charCodeAt(i), ch = s.charAt(i);
        if (st !== 0) { escape(c, ch); continue; }
        if (c === 13) cx = 0;
        else if (c === 10) lineFeed();
        else if (c === 8) { if (cx > 0) { cx--; grid[cy] = grid[cy].substring(0, cx) + " " + grid[cy].substring(cx + 1); } }
        else if (c === 12 || c === 26) clearScreen();
        else if (c === 27) st = 1;
        else if (c >= 32 && c < 127) putChar(ch);
    }
    dirty = true;
}

function drawBar() {
    var y = H - BOT, bw = Math.floor(W / BUTTONS.length);
    Display.fillRect(0, y, W, BOT, BTN);
    Display.setTextColor(WHITE, BTN);
    for (var i = 0; i < BUTTONS.length; i++) {
        Display.drawRect(i * bw, y, bw, BOT, DIM);
        Display.drawString(BUTTONS[i], i * bw + 6, y + 4, FONT);
    }
}
function draw() {
    Display.fillRect(0, 0, W, TOP, BAR);
    Display.setTextColor(WHITE, BAR);
    Display.drawString("CP/M" + (running() ? "" : "  (stopped)"), 4, 3, FONT);
    Display.fillRect(0, TOP, W, H - TOP - BOT, BG);
    Display.setTextColor(FG, BG);
    for (var r = 0; r < ROWS; r++) Display.drawString(grid[r], 0, TOP + r * LH + 2, FONT);
    if (cx < COLS) {
        var ch = grid[cy].charAt(cx);
        Display.fillRect(cx * CW, TOP + cy * LH + 1, CW, LH - 1, FG);
        Display.setTextColor(BG, FG);
        Display.drawString(ch, cx * CW, TOP + cy * LH + 2, FONT);
    }
    if (errMsg) { Display.setTextColor(ERR, BG); Display.drawString(errMsg.substring(0, COLS), 0, TOP + 2, FONT); }
    drawBar();
    dirty = false;
}

function running() {
    try { return !!Cpm.running(); } catch (e) { return false; }
}
function send(s) {
    try { Cpm.write(s); } catch (e) { errMsg = "write: " + e; dirty = true; }
}
function startMachine() {
    if (typeof Cpm === "undefined") { errMsg = "Cpm binding missing"; return false; }
    try {
        if (Cpm.start({ root: "/sd/cpm" }) === true) return true;
        errMsg = "start: machine did not start (no PSRAM or already running)";
        return false;
    }
    catch (e) { errMsg = "start: " + e; return false; }
}
function pollOutput() {
    var s;
    try { s = Cpm.read(); } catch (e) { errMsg = "read: " + e; dirty = true; return; }
    if (typeof s === "string" && s.length > 0) feed(s);
}
// BDOS 0x10 handoff: a CP/M program asked for a .JS file to run here, in this app's heap.
// The file sees the global cpmArgs (string). Its last expression, if a number, is the reply
// (0 to 65534). Cpm.reply refuses 0xFFFF, so a failed file answers 65534; if the reply
// is not sent the CP/M side waits 30 s, so always reply.
var cpmArgs = "", HANDOFF_ERR = 65534, inHandoff = false;
// Inside a handed-off .JS file Cpm.start and Cpm.stop throw: the file runs under a live machine.
function guardCpm() {
    if (typeof Cpm === "undefined") return;
    var names = ["start", "stop"];
    for (var i = 0; i < names.length; i++) {
        (function (n) {
            var orig = Cpm[n];
            Cpm[n] = function () {
                if (inHandoff) throw new Error("Cpm." + n + " not allowed inside a .JS handoff");
                return orig.apply(Cpm, arguments);
            };
        })(names[i]);
    }
}
guardCpm();
function runHandoff(req) {
    var code = HANDOFF_ERR, p = String(req.path || "");
    if (p.indexOf("/sd/") === 0 || p.indexOf("/local/") === 0) {
        try {
            cpmArgs = String(req.args || "");
            inHandoff = true;
            var src = FS.readTextFile(p);
            if (src === null || src === undefined) throw new Error("cannot read " + p);
            var r = eval(src);
            code = (typeof r === "number" && isFinite(r)) ? (Math.floor(r) & 0xFFFF) : 0;
            if (code > HANDOFF_ERR) code = HANDOFF_ERR;
        } catch (e) { errMsg = "js: " + e; code = HANDOFF_ERR; }
        inHandoff = false;
    }
    try { Cpm.reply(req.id, code); } catch (e2) { errMsg = "reply: " + e2; }
    dirty = true;
}
function pollRequest() {
    var req;
    try { req = Cpm.takeRequest(); } catch (e) { return; }
    if (req) runHandoff(req);
}
function typeLine() {
    var s = System.prompt("CP/M", "");
    if (s !== null && s !== undefined) send(String(s) + "\r");
}
function onButton(i) {
    if (i === 0) typeLine();
    else if (i === 1) send("\r");
    else if (i === 2) send("\x03");
    else if (i === 3) { try { Cpm.stop(); } catch (e) { } System.launch("deckshell"); }
    dirty = true;
}
function onTouchEnd(x, y) {
    if (y < H - BOT || x < 0 || x >= W) return;
    var i = Math.floor(x / Math.floor(W / BUTTONS.length));
    if (i >= 0 && i < BUTTONS.length) onButton(i);
}

function main() {
    initGrid();
    var started = startMachine();
    if (!started) { feed(errMsg); }
    draw();
    var down = false, tx = 0, ty = 0;
    while (true) {
        System.delay(20);
        if (started) { pollOutput(); pollRequest(); }
        if (dirty) draw();
        var t = System.getTouch();
        if (t.touched) { down = true; tx = t.x; ty = t.y; continue; }
        if (down) { down = false; onTouchEnd(tx, ty); }
    }
}
try { main(); } finally { try { Cpm.stop(); } catch (e2) { } }
