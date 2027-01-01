"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { parseLrc, findCurrentIndex } = require("../js/lyrics.js");

test("parses standard LRC timestamps and ignores metadata", () => {
    const lyrics = parseLrc("[ar:Artist]\n[ti:Song]\n[00:01.20]First line\n[00:03.5]Second line");
    assert.deepEqual(lyrics, [
        { time: 1.2, text: "First line" },
        { time: 3.5, text: "Second line" }
    ]);
});

test("supports multiple timestamps on one lyric line", () => {
    assert.deepEqual(
        parseLrc("[00:01.00][00:02.50]Repeated line"),
        [
            { time: 1, text: "Repeated line" },
            { time: 2.5, text: "Repeated line" }
        ]
    );
});

test("sorts timestamps and preserves order for equal timestamps", () => {
    assert.deepEqual(
        parseLrc("[00:05.00]Later\n[00:02.00]Earlier\n[00:02.00]Same time"),
        [
            { time: 2, text: "Earlier" },
            { time: 2, text: "Same time" },
            { time: 5, text: "Later" }
        ]
    );
});

test("ignores empty lines, malformed timestamps, and empty lyric rows", () => {
    assert.deepEqual(parseLrc("[00:99.00]Invalid\n[00:01.00]\nplain text\n"), []);
});

test("finds the active line at exact boundaries and after seeking", () => {
    const entries = [
        { time: 2, text: "A" },
        { time: 4.5, text: "B" },
        { time: 9, text: "C" }
    ];
    assert.equal(findCurrentIndex(entries, 1.99), -1);
    assert.equal(findCurrentIndex(entries, 2), 0);
    assert.equal(findCurrentIndex(entries, 8.99), 1);
    assert.equal(findCurrentIndex(entries, 9), 2);
    assert.equal(findCurrentIndex(entries, 20), 2);
});

test("returns no active line for invalid timeline input", () => {
    assert.equal(findCurrentIndex([], 4), -1);
    assert.equal(findCurrentIndex(null, 4), -1);
    assert.equal(findCurrentIndex([{ time: 1, text: "A" }], NaN), -1);
});

test("normalizes fractional timestamp precision to milliseconds", () => {
    assert.deepEqual(
        parseLrc("[00:01.2]Two\n[00:02.34]Three\n[00:03.456]Four"),
        [
            { time: 1.2, text: "Two" },
            { time: 2.34, text: "Three" },
            { time: 3.456, text: "Four" }
        ]
    );
});

test("rejects seconds outside the valid LRC range", () => {
    assert.deepEqual(
        parseLrc("[00:60.00]Invalid\n[01:59.99]Valid"),
        [{ time: 119.99, text: "Valid" }]
    );
});

test("keeps the active line lookup stable for repeated timestamps", () => {
    const entries = parseLrc("[00:01.00]First\n[00:01.00]Second");
    assert.equal(findCurrentIndex(entries, 1), 1);
});
