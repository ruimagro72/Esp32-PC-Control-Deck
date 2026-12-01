// CP/M smoke test (com.kryonos.cpmtest): ONE script keeps CP/M alive (a throwaway console `js`
// app stops CP/M when it ends) and checks, in order: prompt, HELLO.COM, DIR, and JSCALL.COM,
// which hands /sd/cpm/jstest.js to JavaScript through BDOS 231 (the same poll as apps/cpm).
// Needs on the card: cpm/A/0/HELLO.COM, cpm/A/0/JSCALL.COM, cpm/jstest.js. Prints PASS/FAIL/SKIP.
var out = "", handoffs = 0, lastCode = -1, jsRan = "", failed = 0, passed = 0;

function check(name, ok, detail) {
    if (ok) passed++; else failed++;
    console.log("[cpmtest] " + (ok ? "PASS " : "FAIL ") + name + (detail ? "  " + detail : ""));
}

// Answers one pending handoff request (what apps/cpm/main.js runHandoff does).
function serve(q) {
    var code = 65534;
    try {
        cpmArgs = String(q.args || "");
        var src = FS.readTextFile(q.path);
        if (src === null || src === undefined) throw new Error("cannot read " + q.path);
        var r = eval(src);
        code = (typeof r === "number" && isFinite(r)) ? (Math.floor(r) & 0xFFFF) : 0;
    } catch (e) {
        console.log("[cpmtest] handoff error: " + e);
    }
    Cpm.reply(q.id, code);
    handoffs++;
    lastCode = code;
}

// Reads output and serves requests for ms milliseconds.
function pump(ms) {
    for (var t = 0; t < ms; t += 100) {
        System.delay(100);
        out += Cpm.read();
        var q = Cpm.takeRequest();
        if (q) serve(q);
    }
}

function run() {
    if (typeof Cpm === "undefined" || typeof Cpm.start !== "function") {
        console.log("[cpmtest] SKIP no Cpm API");
        return;
    }
    check("Cpm.start", Cpm.start({ root: "/sd/cpm" }) === true);
    pump(2500);
    check("prompt A0>", out.indexOf("A0>") >= 0, Cpm.running() ? "" : "task not running");
    Cpm.write("HELLO\r");
    pump(2000);
    check("HELLO.COM prints", out.indexOf("Hello from CP/M") >= 0);
    Cpm.write("DIR\r");
    pump(2000);
    check("DIR lists HELLO.COM", /HELLO\s+COM/.test(out));
    Cpm.write("JSCALL\r");
    pump(4000);
    check("JSCALL handoff served", handoffs === 1 && lastCode === 42, "handoffs=" + handoffs + " code=" + lastCode);
    check("JS file ran with args", jsRan === "hi", "jsRan=" + jsRan);
    Cpm.stop();
    console.log("[cpmtest] passed " + passed + " failed " + failed);
}

run();
