const test = require('node:test');
const assert = require('node:assert/strict');
const {
    EVALUATION_THRESHOLDS,
    buildGeometryFromStrokes,
    chiSquareCdf,
    evaluateWordTrace
} = require('./evaluation.js');

function line(fromX, fromY, toX, toY, pointCount = 101) {
    return Array.from({ length: pointCount }, (_, index) => {
        const ratio = index / (pointCount - 1);
        return { x: fromX + (toX - fromX) * ratio, y: fromY + (toY - fromY) * ratio };
    });
}

function rectangle(minX, minY, maxX, maxY) {
    return [
        { x: minX, y: minY }, { x: maxX, y: minY },
        { x: maxX, y: maxY }, { x: minX, y: maxY }, { x: minX, y: minY }
    ];
}

const model = buildGeometryFromStrokes(
    [line(0, 50, 100, 50)],
    EVALUATION_THRESHOLDS.pointsPerLetter,
    { letterHeight: 100, letter: 'a' }
);

function evaluate(strokes) {
    return evaluateWordTrace([model], strokes);
}

test('le modèle contient exactement 100 points régulièrement échantillonnés', () => {
    assert.equal(model.points.length, 100);
    const spacings = model.points.slice(1).map((point, index) => point.x - model.points[index].x);
    assert.ok(Math.max(...spacings) - Math.min(...spacings) < 1e-9);
});

test('la densité des événements pointeur ne change pas le résultat', () => {
    const sparse = evaluate([line(0, 53, 100, 53, 3)]);
    const dense = evaluate([line(0, 53, 100, 53, 500)]);
    assert.equal(sparse.stars, dense.stars);
    assert.ok(Math.abs(sparse.model.qPerLetter - dense.model.qPerLetter) < 1e-12);
});

test('un tracé dans le rayon de tolérance obtient trois étoiles', () => {
    const result = evaluate([line(0, 59, 100, 59, 12)]);
    assert.equal(result.stars, 3);
    assert.equal(result.letters[0].q, 0);
});

test('un petit écart au-delà de la tolérance obtient deux étoiles', () => {
    const result = evaluate([line(0, 62, 100, 62, 12)]);
    assert.equal(result.stars, 2);
});

test('un écart important mais encore lié au modèle obtient une étoile', () => {
    const result = evaluate([line(0, 65, 100, 65, 12)]);
    assert.equal(result.stars, 1);
});

test('un tracé sans rapport avec le modèle n’obtient aucune étoile', () => {
    const result = evaluate([line(0, 85, 100, 85, 12)]);
    assert.equal(result.stars, 0);
});

test('un gribouillage qui couvre le modèle est rejeté par la direction inverse', () => {
    const result = evaluate([
        line(0, 50, 100, 50, 20),
        rectangle(-20, 5, 120, 95),
        rectangle(-10, 15, 110, 85),
        rectangle(0, 25, 100, 75)
    ]);
    assert.equal(result.model.stars, 3);
    assert.equal(result.additions.stars, 0);
    assert.equal(result.stars, 0);
});

test('une petite portion parfaite ne valide pas la lettre entière', () => {
    const result = evaluate([line(0, 50, 20, 50, 10)]);
    assert.equal(result.stars, 0);
});

test('le diagnostic expose les valeurs statistiques demandées', () => {
    const result = evaluate([line(0, 62, 100, 62, 12)]);
    const letter = result.letters[0];
    assert.equal(letter.height, 100);
    assert.equal(letter.toleranceRadius, 10);
    assert.equal(letter.pointCount, 100);
    assert.equal(letter.degreesOfFreedom, EVALUATION_THRESHOLDS.effectiveDegreesOfFreedom);
    assert.ok(Number.isFinite(letter.q));
    assert.ok(Number.isFinite(letter.qNormalized));
    assert.ok(Number.isFinite(letter.pValue));
    assert.match(letter.level, /95|99/);
});

test('l’approximation chi² est cohérente pour deux degrés de liberté', () => {
    assert.ok(Math.abs(chiSquareCdf(2, 2) - (1 - Math.exp(-1))) < 1e-10);
});
