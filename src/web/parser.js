function readLoxoneRows(text) {
    const rows = [];
    let fields = [];
    let field = "";
    let quoted = false;
    let afterQuote = false;
    let malformed = false;

    function finishField() {
        fields.push(field.trim());
        field = "";
        afterQuote = false;
    }

    function finishRow() {
        finishField();
        if (malformed || fields.some(Boolean)) {
            rows.push({ fields, malformed });
        }
        fields = [];
        malformed = false;
    }

    for (let index = 0; index < text.length; index += 1) {
        const character = text[index];
        if (quoted) {
            if (character !== '"') {
                field += character;
            } else if (text[index + 1] === '"') {
                field += character;
                index += 1;
            } else {
                quoted = false;
                afterQuote = true;
            }
        } else if (character === ";") {
            finishField();
        } else if (character === "\r" || character === "\n") {
            finishRow();
            if (character === "\r" && text[index + 1] === "\n") {
                index += 1;
            }
        } else if (character === '"' && !afterQuote && field.trim() === "") {
            quoted = true;
            field = "";
        } else if (character === '"' || (afterQuote && character.trim() !== "")) {
            malformed = true;
        } else if (!afterQuote) {
            field += character;
        }
    }
    malformed ||= quoted;
    finishRow();
    return rows;
}

function readLoxoneTimestamp(date, time) {
    const localDate = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(date);
    const isoDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
    const clock = /^(\d{1,2}):(\d{2})(?::(\d{2})(?:[,.](\d{1,3}))?)?$/.exec(time);
    if ((!localDate && !isoDate) || !clock) {
        return NaN;
    }

    const day = Number(localDate ? localDate[1] : isoDate[3]);
    const month = Number(localDate ? localDate[2] : isoDate[2]);
    const year = Number(localDate ? localDate[3] : isoDate[1]);
    const hour = Number(clock[1]);
    const minute = Number(clock[2]);
    const second = Number(clock[3] || 0);
    const millisecond = Number((clock[4] || "").padEnd(3, "0"));
    if (hour > 23 || minute > 59 || second > 59) {
        return NaN;
    }

    // CSV timestamps have no offset. Use UTC arithmetic to preserve their clock labels.
    const timestamp = new Date(0);
    timestamp.setUTCFullYear(year, month - 1, day);
    timestamp.setUTCHours(hour, minute, second, millisecond);
    if (timestamp.getUTCDate() !== day || timestamp.getUTCMonth() !== month - 1) {
        return NaN;
    }
    return timestamp.getTime();
}

async function parseLoxoneFile(file) {
    const bytes = await file.arrayBuffer();
    let text;
    try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch (error) {
        text = new TextDecoder("windows-1252").decode(bytes);
    }

    const rows = readLoxoneRows(text);
    const header = rows.shift();
    const normalize = (value) => value.normalize("NFC").toLocaleLowerCase("de-AT");
    if (!header || header.malformed || header.fields.length < 3 ||
        normalize(header.fields[0]) !== "datum" || normalize(header.fields[1]) !== "zeit") {
        throw new Error("Die CSV-Kopfzeile muss mit Datum und Zeit beginnen und mindestens eine Messspalte enthalten.");
    }

    const source = file.name;
    const basename = source.replace(/\.csv$/i, "");
    const sourceParts = basename.split(" - ");
    const location = sourceParts.length === 2 && sourceParts[0] === sourceParts[1] ? sourceParts[0] : basename;
    const columns = header.fields.slice(2);
    const identities = new Map();
    const measurements = columns.map((column, index) => {
        const match = /^(.*?)\s*\[([^\[\]]+)\]$/.exec(column);
        const label = (match ? match[1].trim() : column) || `Spalte ${index + 3}`;
        let unit = match ? match[2].trim().replace(/^%%$/, "%") : "";
        if (unit === "°" && /^TT0[45]\s+VL\b/i.test(label)) {
            unit = "°C";
        }
        const identity = JSON.stringify([normalize(source), normalize(label), unit]);
        const occurrence = (identities.get(identity) || 0) + 1;
        identities.set(identity, occurrence);
        let name = columns.length === 1 ? label : `${label} · ${location}`;
        if (occurrence > 1) {
            name = `${name} (${occurrence})`;
        }
        return {
            id: `${identity}:${occurrence}`,
            name,
            unit,
            points: [],
            step: !unit && /^Pumpe\b/i.test(label),
            source,
        };
    });

    let invalidRows = 0;
    for (const { fields, malformed } of rows) {
        const timestamp = readLoxoneTimestamp(fields[0], fields[1]);
        if (malformed || fields.length !== header.fields.length || !Number.isFinite(timestamp)) {
            invalidRows += 1;
            continue;
        }
        let invalidValue = false;
        measurements.forEach((series, index) => {
            const raw = fields[index + 2];
            if (raw === "") {
                return;
            }
            const validNumber = /^[+-]?(?:\d+(?:[,.]\d*)?|[,.]\d+)(?:e[+-]?\d+)?$/i.test(raw);
            const value = Number(raw.replace(",", "."));
            if (!validNumber || !Number.isFinite(value)) {
                invalidValue = true;
                return;
            }
            series.points.push([timestamp, value]);
        });
        if (invalidValue) {
            invalidRows += 1;
        }
    }

    const series = measurements.filter((measurement) => measurement.points.length);
    if (!series.length) {
        throw new Error("Die Datei enthält keine gültigen Messwerte.");
    }
    for (const measurement of series) {
        measurement.points.sort((left, right) => left[0] - right[0]);
        measurement.step &&= measurement.points.every(([, value]) => value === 0 || value === 1);
        if (measurement.step) {
            measurement.unit = "Zustand";
        }
    }
    return { series, invalidRows };
}
