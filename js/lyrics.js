(function (root, factory) {
    const api = factory();
    if (typeof module === "object" && module.exports) {
        module.exports = api;
    }
    root.JensenLyrics = api;
}(typeof window !== "undefined" ? window : globalThis, function () {
    "use strict";

    function parseLrc(content) {
        if (typeof content !== "string" || content.length === 0) {
            return [];
        }

        const entries = [];
        const timestampPattern = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;

        content.split(/\r?\n/).forEach((line, lineIndex) => {
            const timestamps = [];
            let match;
            while ((match = timestampPattern.exec(line)) !== null) {
                const fraction = match[3] || "0";
                const milliseconds = Number(fraction.padEnd(3, "0").slice(0, 3));
                const seconds = Number(match[1]) * 60 + Number(match[2]) + milliseconds / 1000;
                if (Number(match[2]) < 60 && Number.isFinite(seconds)) {
                    timestamps.push(seconds);
                }
            }

            if (timestamps.length === 0) {
                return;
            }

            const text = line.replace(timestampPattern, "").trim();
            if (!text) {
                return;
            }

            timestamps.forEach(time => {
                entries.push({ time, text, sourceLine: lineIndex });
            });
        });

        return entries
            .map((entry, index) => ({ ...entry, order: index }))
            .sort((a, b) => a.time - b.time || a.order - b.order)
            .map(({ time, text }) => ({ time, text }));
    }

    function findCurrentIndex(entries, currentTime) {
        if (!Array.isArray(entries) || entries.length === 0 ||
            !Number.isFinite(currentTime) || currentTime < entries[0].time) {
            return -1;
        }

        let low = 0;
        let high = entries.length - 1;
        let result = -1;

        while (low <= high) {
            const middle = Math.floor((low + high) / 2);
            if (entries[middle].time <= currentTime) {
                result = middle;
                low = middle + 1;
            } else {
                high = middle - 1;
            }
        }

        return result;
    }

    return { parseLrc, findCurrentIndex };
}));
