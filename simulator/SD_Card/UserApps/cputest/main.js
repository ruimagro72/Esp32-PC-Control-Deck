// CPU smoke test (com.kryonos.cputest) for the Cpu binding (firmware/src/Runtime/JSBindings_Cpu.cpp).
// Each check prints PASS, FAIL or SKIP on the screen and on the console.
// SKIP: Cpu is missing, or the native test mock is loaded (its create returns 0, not an object).
// Checks:
//  - Z80 halts on HALT (reason 'halt') and run() returns the exact T-state total.
//  - i8080 has no halt detection (haltCaught is always false), so run() ends on 'budget'.
//  - 6502: A is read with get('A'); the per-instruction cycle counts are summed from step().
//  - 6510: the on-chip port at 0 and 1 (DDR and data) works and does not reach RAM.

var BG = 0, TITLE = rgb(255, 255, 255), FG = rgb(220, 230, 220), OK = rgb(100, 230, 120), BAD = rgb(240, 100, 100), DIM = rgb(150, 160, 150);
var FONT = 1, LINE_H = 14, COLS = 52;
var lines = [], passed = 0, failed = 0, skipped = 0;

function rgb(r, g, b) { return ((r & 0xF8) << 8) | ((g & 0xFC) << 3) | (b >> 3); }   // RGB565, byte order as KryonOS JS wants

function record(name, status, detail) {
    var text = status + " " + name + (detail ? "  " + detail : "");
    var color = status === "PASS" ? OK : (status === "FAIL" ? BAD : DIM);
    if (status === "PASS") passed++;
    else if (status === "FAIL") failed++;
    else skipped++;
    lines.push({ text: text, color: color });
    console.log(text);
}

// A fresh CPU of this kind, or null when the binding is not usable here.
function newCpu(kind) {
    if (typeof Cpu === "undefined") return null;
    var c = null;
    try { c = Cpu.create(kind); } catch (e) { return null; }
    if (!c || typeof c.run !== "function" || typeof c.load !== "function") return null;
    return c;
}

// check(c) returns [ok, detail]. The CPU is always destroyed afterwards.
function runCheck(name, kind, check) {
    var c = newCpu(kind);
    if (!c) { record(name, "SKIP", "Cpu not available"); return; }
    try {
        var res = check(c);
        record(name, res[0] ? "PASS" : "FAIL", res[1]);
    } catch (e) {
        record(name, "FAIL", String(e));
    } finally {
        try { c.destroy(); } catch (e2) { }
    }
}

// (a) Z80: LD A,5 ; ADD A,3 ; HALT at 0x0000. Expect A = 8, reason 'halt' and exactly 18 T-states.
// Z80 timing tables: LD A,n = 7 T (M1 4 + memory read 3), ADD A,n = 7 T (4 + 3), HALT = 4 T (M1 only).
// 7 + 7 + 4 = 18. run() stops after the HALT step, so the total includes it.
function checkZ80(c) {
    c.load(0, [0x3E, 0x05, 0xC6, 0x03, 0x76]);
    c.set("PC", 0);
    var r = c.run(100);
    var a = c.get("A");
    return [a === 8 && r.reason === "halt" && r.cycles === 18, "A=" + a + " reason=" + r.reason + " cycles=" + r.cycles];
}

// (b) i8080: same bytes, same opcodes. No halt detection, so run() ends on the budget; A must still be 8.
function checkI8080(c) {
    c.load(0, [0x3E, 0x05, 0xC6, 0x03, 0x76]);
    c.set("PC", 0);
    var r = c.run(100);
    var a = c.get("A");
    return [a === 8 && r.reason === "budget", "A=" + a + " reason=" + r.reason];
}

// (c) 6502: CLC ; LDA #5 ; ADC #3 ; STA $0010 at 0x0000 (CLC first, so the carry at reset cannot matter).
// Cycles: CLC 2 + LDA # 2 + ADC # 2 + STA abs 4 = 10. A must be 8 (get), mem[0x10] 8, PC 8.
function check6502(c) {
    c.load(0, [0x18, 0xA9, 0x05, 0x69, 0x03, 0x8D, 0x10, 0x00]);
    c.set("PC", 0);
    var cyc = 0;
    for (var i = 0; i < 4; i++) cyc += c.step();
    var pc = c.get("PC"), a = c.get("A"), m = c.peek(0x10);
    return [pc === 8 && a === 8 && m === 8 && cyc === 10, "PC=0x" + pc.toString(16) + " A=" + a + " mem[0x10]=" + m + " cycles=" + cyc];
}

// (d) 6510: LDA #7 ; STA $00 (DDR = 7) ; LDA #5 ; STA $01 (port latch = 5) ; LDA $01.
// Port read = (latch & ddr) | (input & ~ddr) = (5 & 7) | (0xFF & 0xF8) = 0xFD (inputs default to 0xFF).
// The writes stay on the chip, so RAM at 0 and 1 stays 0.
function check6510(c) {
    c.load(0x0200, [0xA9, 0x07, 0x85, 0x00, 0xA9, 0x05, 0x85, 0x01, 0xA5, 0x01]);
    c.set("PC", 0x0200);
    for (var i = 0; i < 5; i++) c.step();
    var a = c.get("A");
    return [a === 0xFD && c.peek(0) === 0 && c.peek(1) === 0, "A=0x" + a.toString(16) + " ddr=" + c.get("DDR")];
}

function runAll() {
    runCheck("Z80 LD/ADD/HALT 18T", "z80", checkZ80);
    runCheck("8080 LD/ADD/HLT", "i8080", checkI8080);
    runCheck("6502 CLC/LDA/ADC/STA", "6502", check6502);
    runCheck("6510 I/O port", "6510", check6510);
    console.log("cputest: passed " + passed + " failed " + failed + " skipped " + skipped);
}

function drawScreen() {
    var W = Display.width(), H = Display.height(), y = 4, i;
    Display.fillRect(0, 0, W, H, BG);
    Display.setTextColor(TITLE, BG);
    Display.drawString("CPU smoke test", 6, y, FONT);
    y += LINE_H + 4;
    for (i = 0; i < lines.length; i++) {
        Display.setTextColor(lines[i].color, BG);
        Display.drawString(lines[i].text.substring(0, COLS), 6, y, FONT);
        y += LINE_H;
    }
    Display.setTextColor(FG, BG);
    Display.drawString("passed " + passed + "  failed " + failed + "  skipped " + skipped, 6, y + 6, FONT);
}

runAll();
drawScreen();
while (true) System.delay(200);
