(function initWolfyAlertFonts() {
    const LABELS = {
        default:         "Por defecto del tema",
        vaporwave:       "Vaporwave (Ancho completo)",
        vaporwave_tight: "Espaciada",
        floral_shoppe:   "Floral Shoppe (Menta 90s)",
        pixel_paint:     "Pixel (MS Paint)",
        gothic:          "Gótica",
        script:          "Cursiva caligráfica",
        double_struck:   "Doble trazo",
        uppercase:       "Mayúsculas",
        serif:           "Serif",
        sans_italic:     "Cursiva",
        monospace:       "Monoespaciada",
        circled:         "Círculos"
    };

    const GOTHIC_UP_EXC = { C: 0x212D, H: 0x210C, I: 0x2111, R: 0x211C, Z: 0x2128 };
    const SCRIPT_UP_EXC = { B: 0x212C, E: 0x2130, F: 0x2131, H: 0x210B, I: 0x2110, L: 0x2112, M: 0x2133, R: 0x211B };
    const SCRIPT_LO_EXC = { e: 0x212F, g: 0x210A, o: 0x2134 };
    const DOUBLE_UP_EXC = { C: 0x2102, H: 0x210D, N: 0x2115, P: 0x2119, Q: 0x211A, R: 0x211D, Z: 0x2124 };

    function isValid(fontId) {
        return typeof fontId === "string" && Object.prototype.hasOwnProperty.call(LABELS, fontId);
    }

    function normalizeFontAndBold(rawFont, rawBold) {
        const key = String(rawFont ?? "default").trim().toLowerCase();
        const bold = Boolean(rawBold);
        switch (key) {
            case "gothic_bold":      return { font: "gothic", bold: true };
            case "script_bold":      return { font: "script", bold: true };
            case "serif_bold":       return { font: "serif", bold: true };
            case "sans_bold_italic": return { font: "sans_italic", bold: true };
            default:                 return { font: isValid(key) ? key : "default", bold };
        }
    }

    function splitGraphemes(text) {
        const str = String(text ?? "");
        if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
            const seg = new Intl.Segmenter("es", { granularity: "grapheme" });
            return Array.from(seg.segment(str), s => s.segment);
        }
        const chars = Array.from(str);
        const out = [];
        for (const ch of chars) {
            if (/^[\u0300-\u036f]$/.test(ch) && out.length > 0) {
                out[out.length - 1] += ch;
            } else {
                out.push(ch);
            }
        }
        return out;
    }

    function mapAlphaNum(baseChar, fontId) {
        const code = baseChar.charCodeAt(0);
        const isUpper = code >= 65 && code <= 90;
        const isLower = code >= 97 && code <= 122;
        const isDigit = code >= 48 && code <= 57;

        switch (fontId) {
            case "gothic":
                if (isUpper) return String.fromCodePoint(GOTHIC_UP_EXC[baseChar] ?? (0x1D504 + (code - 65)));
                if (isLower) return String.fromCodePoint(0x1D51E + (code - 97));
                return baseChar;

            case "gothic_bold":
                if (isUpper) return String.fromCodePoint(0x1D56C + (code - 65));
                if (isLower) return String.fromCodePoint(0x1D586 + (code - 97));
                return baseChar;

            case "script":
                if (isUpper) return String.fromCodePoint(SCRIPT_UP_EXC[baseChar] ?? (0x1D49C + (code - 65)));
                if (isLower) return String.fromCodePoint(SCRIPT_LO_EXC[baseChar] ?? (0x1D4B6 + (code - 97)));
                return baseChar;

            case "script_bold":
                if (isUpper) return String.fromCodePoint(0x1D4D0 + (code - 65));
                if (isLower) return String.fromCodePoint(0x1D4EA + (code - 97));
                return baseChar;

            case "double_struck":
                if (isUpper) return String.fromCodePoint(DOUBLE_UP_EXC[baseChar] ?? (0x1D538 + (code - 65)));
                if (isLower) return String.fromCodePoint(0x1D552 + (code - 97));
                if (isDigit) return String.fromCodePoint(0x1D7D8 + (code - 48));
                return baseChar;

            case "circled":
                if (isUpper) return String.fromCodePoint(0x24B6 + (code - 65));
                if (isLower) return String.fromCodePoint(0x24D0 + (code - 97));
                if (baseChar === "0") return String.fromCodePoint(0x24EA);
                if (code >= 49 && code <= 57) return String.fromCodePoint(0x2460 + (code - 49));
                return baseChar;

            case "vaporwave":
                if (baseChar === " ") return "\u3000";
                if (code >= 0x21 && code <= 0x7E) return String.fromCodePoint(code + 0xFEE0);
                return baseChar;

            default:
                return baseChar;
        }
    }

    function transformText(rawText, fontId, isBold = false) {
        const text = String(rawText ?? "");
        const norm = normalizeFontAndBold(fontId, isBold);
        const effectiveKey =
            norm.font === "gothic" && norm.bold ? "gothic_bold"
                : norm.font === "script" && norm.bold ? "script_bold"
                    : norm.font;

        if (
            effectiveKey === "default" ||
            effectiveKey === "vaporwave_tight" ||
            effectiveKey === "floral_shoppe" ||
            effectiveKey === "pixel_paint" ||
            effectiveKey === "uppercase" ||
            effectiveKey === "serif" ||
            effectiveKey === "sans_italic" ||
            effectiveKey === "monospace"
        ) {
            return text;
        }

        const out = [];
        for (const ch of Array.from(text)) {
            if (effectiveKey === "vaporwave" && ch === " ") {
                out.push("\u3000");
                continue;
            }
            const nfd = ch.normalize("NFD");
            const base = nfd.charAt(0);
            const marks = nfd.slice(1);
            const mapped = mapAlphaNum(base, effectiveKey);

            if (mapped !== base) {
                out.push(effectiveKey === "circled" ? mapped : (mapped + marks));
            } else {
                out.push(ch);
            }
        }
        return out.join("");
    }

    window.WolfyAlertFonts = {
        LABELS,
        isValid,
        normalizeFontAndBold,
        splitGraphemes,
        transformText
    };
})();