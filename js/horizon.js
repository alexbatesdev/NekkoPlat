// Shared perspective model for horizon-driven parallax layers (see README "Horizon Parallax").
//
// Everything is derived from one idea: how far below the horizon a ground point sits. With
// D0 = distance from the horizon down to the ground line (the line that moves 1:1 with the
// world), a point `d` below the horizon has depth k = d / D0. k = 1 on the ground line and
// k = 0 at the horizon. Depth drives parallax speed, scale and (for planes) skew or 3D tilt.

const DEFAULT_FOLLOW = 0.5;

// Accepts a number, `%` of `reference`, px, or a sum such as "100% - 50px".
export function parseLength(value, reference, fallback = null) {
    const text = String(value ?? '').trim();
    if (text === '') return fallback;

    const terms = text.match(/[+-]?\s*\d*\.?\d+(?:%|px)?/g);
    if (!terms || terms.join('').replace(/\s/g, '') !== text.replace(/\s/g, '')) return fallback;

    return terms.reduce((sum, term) => {
        const compact = term.replace(/\s/g, '');
        const amount = parseFloat(compact);
        return sum + (compact.endsWith('%') ? (amount / 100) * reference : amount);
    }, 0);
}

function parseNumber(value, fallback) {
    const parsed = parseFloat(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

export default class Horizon {
    static fromLevel(levelElement) {
        return levelElement.dataset.horizon ? new Horizon(levelElement) : null;
    }

    constructor(levelElement) {
        this.levelElement = levelElement;
        this.horizonSpec = levelElement.dataset.horizon;
        this.groundSpec = levelElement.dataset.ground;
        this.vanishSpec = levelElement.dataset.vanishX;
        this.follow = Math.min(1, Math.max(0, parseNumber(levelElement.dataset.horizonFollow, DEFAULT_FOLLOW)));
        this.perspectiveSpec = levelElement.dataset.perspective;

        this.viewWidth = 0;
        this.viewHeight = 0;
        this.maxScrollY = 0;
        this.horizonAtLowest = 0;
        this.groundAtLowest = 0;
        this.groundDistanceAtLowest = 1;
        // Perspective distance P: how far the eye is from the screen, in the same "world px" as
        // everything lying on the ground. A ground point `s` world px behind the ground line has
        // depth k = P / (P + s).
        this.perspective = 1;
        this.vanishX = 0;

        // Per-frame state
        this.horizonY = 0;
        this.groundDistance = 1;
        this.vanishXNow = 0;
    }

    // Metrics measured with the camera at its lowest position (max scrollTop, scrollLeft 0).
    refresh(cameraElement) {
        this.viewWidth = cameraElement.clientWidth;
        this.viewHeight = cameraElement.clientHeight;
        this.maxScrollY = Math.max(0, cameraElement.scrollHeight - this.viewHeight);
        this.horizonAtLowest = parseLength(this.horizonSpec, this.viewHeight, this.viewHeight / 2);
        this.groundAtLowest = parseLength(this.groundSpec, this.viewHeight, this.viewHeight);
        this.groundDistanceAtLowest = this.groundAtLowest - this.horizonAtLowest;
        // The vanishing point is a fixed spot on screen (the camera's principal point), so
        // `vanishX` is a screen x; in level coordinates it rides along with the camera.
        this.vanishX = parseLength(this.vanishSpec, this.viewWidth, this.viewWidth / 2);

        if (this.groundDistanceAtLowest <= 0) {
            console.warn('NekkoPlat: data-ground must be below data-horizon; horizon layers will not render correctly.');
            this.groundDistanceAtLowest = 1;
        }

        this.perspective = parseLength(this.perspectiveSpec, this.viewHeight, this.groundDistanceAtLowest);
    }

    // Depth of a ground point `distance` world px behind (positive) the ground line.
    depthAtGroundDistance(distance) {
        return this.perspective / (this.perspective + distance);
    }

    update(scrollLeft, scrollTop) {
        const heightAboveLowest = this.maxScrollY - scrollTop;
        this.vanishXNow = this.vanishX + scrollLeft;
        // Horizon in level coordinates: pinned to the world when follow = 1, to the screen when 0.
        this.horizonY = scrollTop + this.horizonAtLowest + this.follow * heightAboveLowest;
        this.groundDistance = this.groundDistanceAtLowest + (1 - this.follow) * heightAboveLowest;
    }

    // Depth of a point authored at `layoutY` (level coordinates, i.e. as it appears with the
    // camera at its lowest position).
    depthAtLayoutY(layoutY) {
        return (layoutY - this.maxScrollY - this.horizonAtLowest) / this.groundDistanceAtLowest;
    }

    get horizonLayoutY() {
        return this.maxScrollY + this.horizonAtLowest;
    }
}
