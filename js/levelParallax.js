const DEFAULT_Z_SENSITIVITY = 0.1;
const MIN_DEPTH = 0;
const MAX_DEPTH = 2;
const GROUND_Z_RESOLUTION = 100;

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

function parseNumericValue(value) {
    const parsed = parseFloat(value);
    return Number.isFinite(parsed) ? parsed : null;
}

function resolveBaseTransform(element) {
    if (element.style.transform) {
        return element.style.transform;
    }

    const computedTransform = window.getComputedStyle(element).transform;
    return computedTransform && computedTransform !== 'none' ? computedTransform : '';
}

function hasExplicitZIndex(element) {
    if (Array.from(element.classList).some(className => /^z-?\d+$/.test(className))) {
        return true;
    }

    return Number.isFinite(parseInt(window.getComputedStyle(element).zIndex, 10));
}

function resolveZIndex(element) {
    const zClass = Array.from(element.classList).find(className => className.startsWith('z'));
    if (zClass) {
        const parsedClassZ = parseInt(zClass.substring(1), 10);
        if (Number.isFinite(parsedClassZ)) {
            return parsedClassZ;
        }
    }

    const computedZIndex = window.getComputedStyle(element).zIndex;
    const parsedComputedZ = parseInt(computedZIndex, 10);
    if (Number.isFinite(parsedComputedZ)) {
        return parsedComputedZ;
    }

    return 0;
}

function resolveDepthFromZIndex(zIndex, sensitivity) {
    return clamp(1 + zIndex * sensitivity, MIN_DEPTH, MAX_DEPTH);
}

// Horizon modes are chosen by attribute. Plane = something lying on the ground (road, floor);
// ground = something standing on it (lamp, tree).
function resolveHorizonMode(element) {
    const plane = element.dataset.plaxPlane;
    if (plane !== undefined) {
        return plane.trim().toLowerCase() === '3d' ? 'plane-3d' : 'plane-skew';
    }

    return element.hasAttribute('data-plax-ground') ? 'ground' : null;
}

export default class LevelParallaxLayer {
    constructor(element, horizon = null) {
        this.element = element;
        this.horizon = horizon;
        this.horizonMode = resolveHorizonMode(element);
        if (this.horizonMode && !this.horizon) {
            console.warn('NekkoPlat: horizon layer needs data-horizon on the .level element; falling back to plain parallax.', element);
            this.horizonMode = null;
        }

        this.sensitivity = parseNumericValue(this.element.dataset.plaxSensitivity) ?? DEFAULT_Z_SENSITIVITY;
        this.scale = parseNumericValue(this.element.dataset.plaxScale) ?? 1;
        this.offsetX = parseNumericValue(this.element.dataset.plaxOffsetX) ?? 0;
        this.offsetY = parseNumericValue(this.element.dataset.plaxOffsetY) ?? 0;
        this.skewX = parseNumericValue(this.element.dataset.plaxSkewX) ?? 0;
        this.skewY = parseNumericValue(this.element.dataset.plaxSkewY) ?? 0;
        this.explicitZIndex = hasExplicitZIndex(this.element);
        this.zIndex = resolveZIndex(this.element);
        this.depth = parseNumericValue(this.element.dataset.plaxDepth) ?? resolveDepthFromZIndex(this.zIndex, this.sensitivity);
        this.depthX = parseNumericValue(this.element.dataset.plaxDepthX) ?? this.depth;
        this.depthY = parseNumericValue(this.element.dataset.plaxDepthY) ?? this.depth;
        this.lockX = this.element.classList.contains('noplax-x');
        this.lockY = this.element.classList.contains('noplax-y');
        this.baseTransform = resolveBaseTransform(this.element);
        this.perspectiveWrapper = null;

        this.initStyles();
    }

    initStyles() {
        this.element.classList.add('level-parallax-layer');
        this.element.style.zIndex = String(this.zIndex);

        if (this.horizonMode === 'plane-3d') {
            this.perspectiveWrapper = document.createElement('div');
            this.perspectiveWrapper.className = 'level-parallax-perspective';
            this.element.parentElement.insertBefore(this.perspectiveWrapper, this.element);
            this.perspectiveWrapper.appendChild(this.element);
        }
    }

    // Re-reads layout-dependent values; call after the horizon has been refreshed.
    refresh() {
        if (!this.horizonMode) return;

        // offset* are layout values, so they ignore the transforms this class applies.
        this.left = this.element.offsetLeft;
        this.top = this.element.offsetTop;
        this.width = this.element.offsetWidth;
        this.height = this.element.offsetHeight;
        this.centerX = this.left + this.width / 2;
        this.bottom = this.top + this.height;

        if (this.horizonMode === 'ground') {
            const explicitDepth = parseNumericValue(this.element.dataset.plaxGround);
            this.groundDepth = explicitDepth ?? this.horizon.depthAtLayoutY(this.bottom);
            this.element.style.transformOrigin = '50% 100%';
            this.applyAutoZIndex(this.groundDepth, this.element);
        } else if (this.horizonMode === 'plane-skew') {
            this.element.style.transformOrigin = `50% ${this.horizon.horizonLayoutY - this.top}px`;
            this.applyAutoZIndex(this.horizon.depthAtLayoutY(this.top), this.element);
        } else {
            const perspective = parseNumericValue(this.element.dataset.plaxPerspective) ?? this.horizon.groundDistanceAtLowest;
            this.perspectiveWrapper.style.perspective = `${perspective}px`;
            this.element.style.transformOrigin = '50% 100%';
            this.applyAutoZIndex(0, this.perspectiveWrapper);
        }
    }

    // Nearer things draw over farther ones unless the author set a z-index.
    applyAutoZIndex(depth, target) {
        if (this.explicitZIndex) return;
        target.style.zIndex = String(Math.max(0, Math.round(depth * GROUND_Z_RESOLUTION)));
    }

    update(scrollLeft, scrollTop) {
        switch (this.horizonMode) {
            case 'ground':
                this.updateGround();
                return;
            case 'plane-skew':
                this.updatePlaneSkew();
                return;
            case 'plane-3d':
                this.updatePlane3d();
                return;
            default:
                this.updatePlain(scrollLeft, scrollTop);
        }
    }

    updatePlain(scrollLeft, scrollTop) {
        const translateX = this.lockX
            ? this.offsetX
            : scrollLeft * (1 - this.depthX) + this.offsetX;
        const translateY = this.lockY
            ? this.offsetY
            : scrollTop * (1 - this.depthY) + this.offsetY;
        const transformParts = [
            `translate(${translateX}px, ${translateY}px)`
        ];

        if (this.scale !== 1) {
            transformParts.push(`scale(${this.scale})`);
        }

        if (this.skewX !== 0) {
            transformParts.push(`skewX(${translateX * this.skewX}deg)`);
        }

        if (this.skewY !== 0) {
            transformParts.push(`skewY(${translateY * this.skewY}deg)`);
        }

        this.writeTransform(transformParts);
    }

    // Upright object standing on the ground. Its authored x is where it stands on the ground
    // line; with depth it converges toward the vanishing point (which rides with the camera).
    updateGround() {
        const { vanishXNow, horizonY, groundDistance } = this.horizon;
        const depth = this.groundDepth;
        const translateX = (1 - depth) * (vanishXNow - this.centerX);
        const translateY = horizonY + depth * groundDistance - this.bottom;

        this.writeTransform([
            `translate(${translateX}px, ${translateY}px)`,
            `scale(${Math.max(0, depth)})`
        ]);
    }

    // Flat ground plane approximated with one skew: each row slides at its own depth, which is
    // linear in the row's distance below the horizon, so the horizon row is the skew pivot. The
    // plane's centre line is the road's axis, so its top centre is carried to the vanishing point.
    updatePlaneSkew() {
        const { vanishXNow, horizonY, groundDistance, groundDistanceAtLowest, horizonLayoutY } = this.horizon;
        const shiftX = vanishXNow - this.centerX;
        const skewAngle = Math.atan(-shiftX / groundDistance);

        this.writeTransform([
            `translate(${shiftX}px, ${horizonY - horizonLayoutY}px)`,
            `skewX(${skewAngle}rad)`,
            `scaleY(${groundDistance / groundDistanceAtLowest})`
        ]);
    }

    // Flat ground plane in real CSS perspective. The wrapper's perspective-origin is the
    // vanishing point and the plane lies `groundDistance` below it with its near edge on the
    // ground line, so each row lands at depth k = P / (P + distance), matching the other modes.
    updatePlane3d() {
        const { vanishXNow, horizonY, groundDistance } = this.horizon;
        this.perspectiveWrapper.style.perspectiveOrigin = `${vanishXNow}px ${horizonY}px`;

        this.writeTransform([
            `translate3d(0px, ${horizonY + groundDistance - this.bottom}px, 0px)`,
            'rotateX(90deg)'
        ]);
    }

    writeTransform(transformParts) {
        if (this.baseTransform) {
            transformParts.push(this.baseTransform);
        }

        this.element.style.transform = transformParts.join(' ');
    }
}
