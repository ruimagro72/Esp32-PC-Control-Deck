// Sound chip smoke test (com.kryonos.soundtest) for the Ay and Sid bindings
// (firmware/src/Runtime/JSBindings_Sound.cpp). Prints PASS, FAIL or SKIP; no audio is played.
// SKIP: the global is missing, or the native test mock is loaded (create does not return an object).

var BG = 0, TITLE = rgb(255, 255, 255), FG = rgb(220, 230, 220), OK = rgb(100, 230, 120), BAD = rgb(240, 100, 100), DIM = rgb(150, 160, 150);
var FONT = 1, LINE_H = 14, COLS = 52, N = 512, RATE = 22050;
var lines = [], passed = 0, failed = 0, skipped = 0;

function rgb(r, g, b) { return ((r & 0xF8) << 8) | ((g & 0xFC) << 3) | (b >> 3); }

function record(name, status, detail) {
    var text = status + " " + name + (detail ? "  " + detail : "");
    var color = status === "PASS" ? OK : (status === "FAIL" ? BAD : DIM);
    if (status === "PASS") passed++;
    else if (status === "FAIL") failed++;
    else skipped++;
    lines.push({ text: text, color: color });
    console.log(text);
}

// Counts non-zero samples and crossings of the mean level (with a small dead band).
function analyse(buf) {
    var i, sum = 0, nz = 0, cross = 0, side = 0, band;
    for (i = 0; i < buf.length; i++) { sum += buf[i]; if (buf[i] !== 0) nz++; }
    var mean = sum / buf.length, peak = 0;
    for (i = 0; i < buf.length; i++) { var a = Math.abs(buf[i] - mean); if (a > peak) peak = a; }
    band = peak / 4;
    for (i = 0; i < buf.length; i++) {
        var d = buf[i] - mean, s = d > band ? 1 : (d < -band ? -1 : 0);
        if (s !== 0 && side !== 0 && s !== side) cross++;
        if (s !== 0) side = s;
    }
    return { nonZero: nz, crossings: cross, peak: peak };
}

function makeChip(kind) {
    if (typeof kind === "undefined") return null;
    var c = null;
    try { c = (kind === "ay") ? Ay.create(1773400, RATE) : Sid.create(985248, RATE, 6581); } catch (e) { return null; }
    if (!c || typeof c.render !== "function") return null;
    return c;
}

// Common verdict: 512 samples, not all zero, plausible 440 Hz crossing count (23 ms -> about 20).
function verdict(name, r, nSamples) {
    var ok = nSamples === N && r.nonZero > 0 && r.crossings >= 10 && r.crossings <= 40;
    record(name, ok ? "PASS" : "FAIL", "nonzero=" + r.nonZero + " cross=" + r.crossings + " peak=" + Math.round(r.peak));
}

// AY: channel A tone 440 Hz (period = clock / (16 * 440) = 252), tone on, noise off, volume 15.
function checkAy() {
    var c = (typeof Ay === "undefined") ? null : makeChip("ay");
    if (!c) { record("AY 440 Hz tone", "SKIP", "Ay not available"); return; }
    try {
        c.write(0, 252 & 255); c.write(1, 252 >> 8);
        c.write(7, 0x3E);
        c.write(8, 15);
        var buf = c.render(N);
        verdict("AY 440 Hz tone", analyse(buf), buf.length);
    } catch (e) { record("AY 440 Hz tone", "FAIL", String(e)); }
    finally { try { c.close(); } catch (e2) { } }
}

// SID: voice 1 pulse (width 0x800), gate on, fast attack, sustain 15, volume 15, freq 440 Hz.
function checkSid() {
    var c = (typeof Sid === "undefined") ? null : makeChip("sid");
    if (!c) { record("SID 440 Hz pulse", "SKIP", "Sid not available"); return; }
    try {
        var f = Math.round(440 * 16777216 / 985248);
        c.write(0, f & 255); c.write(1, f >> 8);
        c.write(2, 0x00); c.write(3, 0x08);
        c.write(5, 0x00); c.write(6, 0xF0);
        c.write(24, 15);
        c.write(4, 0x41);
        var buf = c.render(N);
        verdict("SID 440 Hz pulse", analyse(buf), buf.length);
    } catch (e) { record("SID 440 Hz pulse", "FAIL", String(e)); }
    finally { try { c.close(); } catch (e2) { } }
}

function drawScreen() {
    var W = Display.width(), H = Display.height(), y = 4, i;
    Display.fillRect(0, 0, W, H, BG);
    Display.setTextColor(TITLE, BG);
    Display.drawString("Sound chip test", 6, y, FONT);
    y += LINE_H + 4;
    for (i = 0; i < lines.length; i++) {
        Display.setTextColor(lines[i].color, BG);
        Display.drawString(lines[i].text.substring(0, COLS), 6, y, FONT);
        y += LINE_H;
    }
    Display.setTextColor(FG, BG);
    Display.drawString("passed " + passed + "  failed " + failed + "  skipped " + skipped, 6, y + 6, FONT);
}

checkAy();
checkSid();
console.log("soundtest: passed " + passed + " failed " + failed + " skipped " + skipped);
drawScreen();
while (true) System.delay(200);
