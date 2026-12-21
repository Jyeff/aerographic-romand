(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    root.AerographicEvaluation = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const EVALUATION_THRESHOLDS = Object.freeze({
        pointsPerLetter: 100,
        toleranceRatio: 0.10,
        // Les points voisins sont corrélés : ce nombre est un paramètre de calibration, pas un ddl théorique.
        effectiveDegreesOfFreedom: 2,
        // Convertit Q en statistique de type chi². À calibrer avec les tracés du mode debug.
        chiSquareScale: 5,
        confidence95: 0.95,
        confidence99: 0.99,
        confidence999: 0.999
    });

    function distance(a, b) {
        return Math.hypot(b.x - a.x, b.y - a.y);
    }

    function polylineLength(points) {
        let length = 0;
        for (let i = 1; i < points.length; i++) length += distance(points[i - 1], points[i]);
        return length;
    }

    function getBounds(points) {
        if (!points.length) return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const point of points) {
            minX = Math.min(minX, point.x);
            minY = Math.min(minY, point.y);
            maxX = Math.max(maxX, point.x);
            maxY = Math.max(maxY, point.y);
        }
        return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
    }

    function strokesToSegments(strokes) {
        const segments = [];
        for (const stroke of strokes) {
            if (stroke.length === 1) {
                segments.push({ start: stroke[0], end: stroke[0], length: 0 });
                continue;
            }
            for (let i = 1; i < stroke.length; i++) {
                const length = distance(stroke[i - 1], stroke[i]);
                if (length > 0) segments.push({ start: stroke[i - 1], end: stroke[i], length });
            }
        }
        return segments;
    }

    function sampleSegmentsByLength(segments, sampleCount) {
        if (!segments.length || sampleCount <= 0) return [];
        const drawableSegments = segments.filter(segment => segment.length > 0);
        if (!drawableSegments.length) return Array.from({ length: sampleCount }, () => ({ ...segments[0].start }));

        const totalLength = drawableSegments.reduce((sum, segment) => sum + segment.length, 0);
        const points = [];
        let segmentIndex = 0;
        let segmentStartLength = 0;

        for (let i = 0; i < sampleCount; i++) {
            const targetLength = sampleCount === 1 ? 0 : i * totalLength / (sampleCount - 1);
            while (
                segmentIndex < drawableSegments.length - 1 &&
                segmentStartLength + drawableSegments[segmentIndex].length < targetLength
            ) {
                segmentStartLength += drawableSegments[segmentIndex].length;
                segmentIndex++;
            }
            const segment = drawableSegments[segmentIndex];
            const ratio = Math.max(0, Math.min(1, (targetLength - segmentStartLength) / segment.length));
            points.push({
                x: segment.start.x + (segment.end.x - segment.start.x) * ratio,
                y: segment.start.y + (segment.end.y - segment.start.y) * ratio
            });
        }
        return points;
    }

    function resamplePolyline(points, spacing) {
        if (!points.length) return [];
        const length = polylineLength(points);
        const sampleCount = length > 0 ? Math.max(2, Math.floor(length / Math.max(spacing, 1)) + 1) : 1;
        return sampleSegmentsByLength(strokesToSegments([points]), sampleCount);
    }

    function resampleStrokes(strokes, spacing) {
        return strokes.flatMap(stroke => resamplePolyline(stroke, spacing));
    }

    function squaredDistanceToSegment(point, start, end) {
        const dx = end.x - start.x;
        const dy = end.y - start.y;
        const lengthSquared = dx * dx + dy * dy;
        if (lengthSquared === 0) {
            const px = point.x - start.x;
            const py = point.y - start.y;
            return px * px + py * py;
        }
        const ratio = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared));
        const px = point.x - (start.x + ratio * dx);
        const py = point.y - (start.y + ratio * dy);
        return px * px + py * py;
    }

    function nearestDistanceToSegments(point, segments) {
        let nearestSquared = Infinity;
        for (const segment of segments) {
            nearestSquared = Math.min(nearestSquared, squaredDistanceToSegment(point, segment.start, segment.end));
        }
        return Math.sqrt(nearestSquared);
    }

    function nearestModelPoint(point, letterGeometries) {
        let nearest = null;
        let nearestSquared = Infinity;
        for (let letterIndex = 0; letterIndex < letterGeometries.length; letterIndex++) {
            const geometry = letterGeometries[letterIndex];
            for (const modelPoint of geometry.points) {
                const dx = point.x - modelPoint.x;
                const dy = point.y - modelPoint.y;
                const squared = dx * dx + dy * dy;
                if (squared < nearestSquared) {
                    nearestSquared = squared;
                    nearest = { distance: Math.sqrt(squared), letterIndex, geometry };
                }
            }
        }
        return nearest;
    }

    // Lanczos + gamma régularisée : approximation numérique suffisante pour le panneau de calibration.
    function logGamma(value) {
        const coefficients = [
            676.5203681218851, -1259.1392167224028, 771.32342877765313,
            -176.61502916214059, 12.507343278686905, -0.13857109526572012,
            9.9843695780195716e-6, 1.5056327351493116e-7
        ];
        if (value < 0.5) return Math.log(Math.PI) - Math.log(Math.sin(Math.PI * value)) - logGamma(1 - value);
        let x = 0.99999999999980993;
        const adjusted = value - 1;
        for (let i = 0; i < coefficients.length; i++) x += coefficients[i] / (adjusted + i + 1);
        const t = adjusted + coefficients.length - 0.5;
        return 0.5 * Math.log(2 * Math.PI) + (adjusted + 0.5) * Math.log(t) - t + Math.log(x);
    }

    function regularizedGammaP(shape, value) {
        if (value <= 0) return 0;
        const epsilon = 1e-12;
        if (value < shape + 1) {
            let term = 1 / shape;
            let sum = term;
            for (let n = 1; n < 200; n++) {
                term *= value / (shape + n);
                sum += term;
                if (Math.abs(term) < Math.abs(sum) * epsilon) break;
            }
            return Math.min(1, sum * Math.exp(-value + shape * Math.log(value) - logGamma(shape)));
        }

        let b = value + 1 - shape;
        let c = 1 / Number.MIN_VALUE;
        let d = 1 / b;
        let fraction = d;
        for (let n = 1; n < 200; n++) {
            const coefficient = -n * (n - shape);
            b += 2;
            d = coefficient * d + b;
            if (Math.abs(d) < Number.MIN_VALUE) d = Number.MIN_VALUE;
            c = b + coefficient / c;
            if (Math.abs(c) < Number.MIN_VALUE) c = Number.MIN_VALUE;
            d = 1 / d;
            const delta = d * c;
            fraction *= delta;
            if (Math.abs(delta - 1) < epsilon) break;
        }
        const upper = Math.exp(-value + shape * Math.log(value) - logGamma(shape)) * fraction;
        return Math.max(0, Math.min(1, 1 - upper));
    }

    function chiSquareCdf(value, degreesOfFreedom) {
        return regularizedGammaP(degreesOfFreedom / 2, value / 2);
    }

    function starsForConfidence(confidence, thresholds = EVALUATION_THRESHOLDS) {
        if (confidence >= thresholds.confidence999) return 3;
        if (confidence >= thresholds.confidence99) return 2;
        if (confidence >= thresholds.confidence95) return 1;
        return 0;
    }

    function levelForConfidence(confidence, thresholds = EVALUATION_THRESHOLDS) {
        if (confidence >= thresholds.confidence999) return '99,9 %';
        if (confidence >= thresholds.confidence99) return '99 %';
        if (confidence >= thresholds.confidence95) return '95 %';
        return '< 95 %';
    }

    function interpretQ(qPerLetter, thresholds = EVALUATION_THRESHOLDS) {
        const chiSquare = qPerLetter / thresholds.chiSquareScale;
        // p estime P(Q_null <= Q_observé) ; 1-p sert ici de niveau de conformité au modèle.
        const pValue = chiSquareCdf(chiSquare, thresholds.effectiveDegreesOfFreedom);
        const confidence = 1 - pValue;
        return {
            qPerLetter,
            chiSquare,
            degreesOfFreedom: thresholds.effectiveDegreesOfFreedom,
            pValue,
            confidence,
            level: levelForConfidence(confidence, thresholds),
            stars: starsForConfidence(confidence, thresholds)
        };
    }

    function evaluateLetter(geometry, userSegments, thresholds = EVALUATION_THRESHOLDS) {
        const height = Math.max(1, geometry.letterHeight || geometry.bounds.height);
        const toleranceRadius = height * thresholds.toleranceRatio;
        let q = 0;
        for (const point of geometry.points) {
            const distanceToUser = nearestDistanceToSegments(point, userSegments);
            const normalizedError = Math.max(0, distanceToUser - toleranceRadius) / height;
            q += normalizedError * normalizedError;
        }
        const normalizedTo100Points = q * thresholds.pointsPerLetter / geometry.points.length;
        return {
            letter: geometry.letter || '',
            height,
            toleranceRadius,
            pointCount: geometry.points.length,
            q,
            qNormalized: q / geometry.points.length,
            ...interpretQ(normalizedTo100Points, thresholds)
        };
    }

    function evaluateAddedGeometry(letterGeometries, userStrokes, thresholds = EVALUATION_THRESHOLDS) {
        const sampleCount = letterGeometries.length * thresholds.pointsPerLetter;
        const userPoints = sampleSegmentsByLength(strokesToSegments(userStrokes), sampleCount);
        let q = 0;
        for (const point of userPoints) {
            const nearest = nearestModelPoint(point, letterGeometries);
            const height = Math.max(1, nearest.geometry.letterHeight || nearest.geometry.bounds.height);
            const toleranceRadius = height * thresholds.toleranceRatio;
            const normalizedError = Math.max(0, nearest.distance - toleranceRadius) / height;
            q += normalizedError * normalizedError;
        }
        return {
            pointCount: userPoints.length,
            q,
            qNormalized: userPoints.length ? q / userPoints.length : Infinity,
            ...interpretQ(q / Math.max(1, letterGeometries.length), thresholds)
        };
    }

    function evaluateWordTrace(letterGeometries, userStrokes, thresholds = EVALUATION_THRESHOLDS) {
        const validLetters = letterGeometries.filter(geometry => geometry.points && geometry.points.length);
        const userSegments = strokesToSegments(userStrokes);
        if (!validLetters.length || !userSegments.length) {
            return { stars: 0, confidence: 0, pValue: 1, level: '< 95 %', letters: [], additions: null };
        }

        const letters = validLetters.map(geometry => evaluateLetter(geometry, userSegments, thresholds));
        const modelQPerLetter = letters.reduce((sum, letter) => sum + letter.qPerLetter, 0) / letters.length;
        const modelInterpretation = interpretQ(modelQPerLetter, thresholds);
        // La direction inverse utilise exactement la même erreur géométrique pour rejeter boucles et gribouillages.
        const additions = evaluateAddedGeometry(validLetters, userStrokes, thresholds);
        const confidence = Math.min(modelInterpretation.confidence, additions.confidence);

        return {
            stars: starsForConfidence(confidence, thresholds),
            confidence,
            pValue: 1 - confidence,
            level: levelForConfidence(confidence, thresholds),
            letters,
            model: modelInterpretation,
            additions
        };
    }

    function buildGeometryFromStrokes(strokes, sampleCount = EVALUATION_THRESHOLDS.pointsPerLetter, options = {}) {
        const sourcePoints = strokes.flat();
        const bounds = getBounds(sourcePoints);
        const segments = strokesToSegments(strokes);
        return {
            points: sampleSegmentsByLength(segments, sampleCount),
            length: segments.reduce((sum, segment) => sum + segment.length, 0),
            bounds,
            letterHeight: options.letterHeight || bounds.height,
            letter: options.letter || ''
        };
    }

    function thinBinaryImage(binary, width, height) {
        const image = binary.slice();
        let changed = true;
        function transitions(neighbors) {
            let count = 0;
            for (let i = 0; i < neighbors.length; i++) {
                if (neighbors[i] === 0 && neighbors[(i + 1) % neighbors.length] === 1) count++;
            }
            return count;
        }
        while (changed) {
            changed = false;
            for (let pass = 0; pass < 2; pass++) {
                const remove = [];
                for (let y = 1; y < height - 1; y++) {
                    for (let x = 1; x < width - 1; x++) {
                        const index = y * width + x;
                        if (!image[index]) continue;
                        const p2 = image[index - width];
                        const p3 = image[index - width + 1];
                        const p4 = image[index + 1];
                        const p5 = image[index + width + 1];
                        const p6 = image[index + width];
                        const p7 = image[index + width - 1];
                        const p8 = image[index - 1];
                        const p9 = image[index - width - 1];
                        const neighbors = [p2, p3, p4, p5, p6, p7, p8, p9];
                        const count = neighbors.reduce((sum, value) => sum + value, 0);
                        if (count < 2 || count > 6 || transitions(neighbors) !== 1) continue;
                        const condition = pass === 0
                            ? p2 * p4 * p6 === 0 && p4 * p6 * p8 === 0
                            : p2 * p4 * p8 === 0 && p2 * p6 * p8 === 0;
                        if (condition) remove.push(index);
                    }
                }
                if (remove.length) changed = true;
                for (const index of remove) image[index] = 0;
            }
        }
        return image;
    }

    function extractReferenceGeometry(imageData, sampleCount = EVALUATION_THRESHOLDS.pointsPerLetter) {
        const { width, height, data } = imageData;
        const binary = new Uint8Array(width * height);
        for (let i = 0; i < binary.length; i++) binary[i] = data[i * 4 + 3] > 32 ? 1 : 0;
        const skeleton = thinBinaryImage(binary, width, height);
        const skeletonPoints = [];
        const segments = [];

        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const index = y * width + x;
                if (!skeleton[index]) continue;
                const point = { x, y };
                skeletonPoints.push(point);
                const neighbors = [
                    [x + 1, y], [x, y + 1], [x + 1, y + 1], [x - 1, y + 1]
                ];
                for (const [neighborX, neighborY] of neighbors) {
                    if (neighborX < 0 || neighborX >= width || neighborY >= height) continue;
                    if (!skeleton[neighborY * width + neighborX]) continue;
                    const end = { x: neighborX, y: neighborY };
                    segments.push({ start: point, end, length: distance(point, end) });
                }
            }
        }

        const points = sampleSegmentsByLength(segments, sampleCount);
        const bounds = getBounds(skeletonPoints);
        return {
            points,
            length: segments.reduce((sum, segment) => sum + segment.length, 0),
            bounds,
            letterHeight: bounds.height
        };
    }

    return {
        EVALUATION_THRESHOLDS,
        buildGeometryFromStrokes,
        chiSquareCdf,
        evaluateAddedGeometry,
        evaluateLetter,
        evaluateWordTrace,
        extractReferenceGeometry,
        interpretQ,
        levelForConfidence,
        polylineLength,
        resamplePolyline,
        resampleStrokes,
        sampleSegmentsByLength,
        starsForConfidence,
        strokesToSegments
    };
}));
