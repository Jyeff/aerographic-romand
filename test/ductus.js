/*
 * Ductus : ordre et sens des tracés attendus pour un mot.
 *
 * Principe : le mot est dessiné avec la police, puis réduit à sa ligne centrale
 * (squelette d'un pixel d'épaisseur). Chaque lettre est décrite par quelques
 * points de passage, dans l'ordre et le sens du geste (d'après le modèle de
 * référence de la classe). Le chemin attendu suit le squelette d'un point de
 * passage au suivant, par le plus court chemin.
 *
 * Coordonnées des points de passage : u vers la droite depuis le début de la
 * lettre, v vers le haut depuis la ligne de base, tous deux en hauteurs d'x.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.AerographicDuctus = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    // ---------- Squelette ----------

    function thin(binary, width, height) {
        const image = binary.slice();
        let changed = true;
        while (changed) {
            changed = false;
            for (let pass = 0; pass < 2; pass++) {
                const remove = [];
                for (let y = 1; y < height - 1; y++) {
                    for (let x = 1; x < width - 1; x++) {
                        const i = y * width + x;
                        if (!image[i]) continue;
                        const p2 = image[i - width], p3 = image[i - width + 1], p4 = image[i + 1];
                        const p5 = image[i + width + 1], p6 = image[i + width], p7 = image[i + width - 1];
                        const p8 = image[i - 1], p9 = image[i - width - 1];
                        const n = [p2, p3, p4, p5, p6, p7, p8, p9];
                        let count = 0, transitions = 0;
                        for (let k = 0; k < 8; k++) {
                            count += n[k];
                            if (n[k] === 0 && n[(k + 1) % 8] === 1) transitions++;
                        }
                        if (count < 2 || count > 6 || transitions !== 1) continue;
                        const ok = pass === 0
                            ? p2 * p4 * p6 === 0 && p4 * p6 * p8 === 0
                            : p2 * p4 * p8 === 0 && p2 * p6 * p8 === 0;
                        if (ok) remove.push(i);
                    }
                }
                if (remove.length) changed = true;
                for (const i of remove) image[i] = 0;
            }
        }
        return image;
    }

    function skeletonize(imageData, alphaThreshold = 32) {
        const { width, height, data } = imageData;
        const binary = new Uint8Array(width * height);
        for (let i = 0; i < binary.length; i++) binary[i] = data[i * 4 + 3] > alphaThreshold ? 1 : 0;
        return { width, height, ink: binary, skel: thin(binary, width, height) };
    }

    const NEIGHBORS = [
        [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
        [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]
    ];

    function nearestSkeletonPixel(sk, x, y, maxRadius = 60) {
        const { width, height, skel } = sk;
        const cx = Math.round(x), cy = Math.round(y);
        let best = null, bestD = Infinity;
        for (let r = 0; r <= maxRadius; r++) {
            for (let dy = -r; dy <= r; dy++) {
                for (let dx = -r; dx <= r; dx++) {
                    if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
                    const px = cx + dx, py = cy + dy;
                    if (px < 0 || py < 0 || px >= width || py >= height) continue;
                    if (!skel[py * width + px]) continue;
                    const d = dx * dx + dy * dy;
                    if (d < bestD) { bestD = d; best = { x: px, y: py }; }
                }
            }
            if (best && r * r >= bestD) break;
        }
        return best;
    }

    // Plus court chemin sur le squelette (Dijkstra, tas binaire).
    function shortestPath(sk, from, to) {
        const { width, height, skel } = sk;
        const start = from.y * width + from.x, goal = to.y * width + to.x;
        if (start === goal) return [{ x: from.x, y: from.y }];
        const dist = new Float64Array(width * height).fill(Infinity);
        const prev = new Int32Array(width * height).fill(-1);
        const heap = [];
        const push = (i, d) => {
            heap.push([d, i]);
            let k = heap.length - 1;
            while (k > 0) {
                const p = (k - 1) >> 1;
                if (heap[p][0] <= heap[k][0]) break;
                [heap[p], heap[k]] = [heap[k], heap[p]]; k = p;
            }
        };
        const pop = () => {
            const top = heap[0], last = heap.pop();
            if (heap.length) {
                heap[0] = last;
                let k = 0;
                for (;;) {
                    const l = 2 * k + 1, r = l + 1;
                    let m = k;
                    if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
                    if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
                    if (m === k) break;
                    [heap[m], heap[k]] = [heap[k], heap[m]]; k = m;
                }
            }
            return top;
        };
        dist[start] = 0; push(start, 0);
        while (heap.length) {
            const [d, i] = pop();
            if (d > dist[i]) continue;
            if (i === goal) break;
            const x = i % width, y = (i - x) / width;
            for (const [dx, dy, c] of NEIGHBORS) {
                const nx = x + dx, ny = y + dy;
                if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
                const j = ny * width + nx;
                if (!skel[j]) continue;
                const nd = d + c;
                if (nd < dist[j]) { dist[j] = nd; prev[j] = i; push(j, nd); }
            }
        }
        if (!isFinite(dist[goal])) return null;
        const path = [];
        for (let i = goal; i !== -1; i = prev[i]) {
            const x = i % width;
            path.push({ x, y: (i - x) / width });
        }
        return path.reverse();
    }

    // Composantes connexes du squelette (pour trouver points, accents, barres isolés).
    function components(sk) {
        const { width, height, skel } = sk;
        const label = new Int32Array(width * height).fill(-1);
        const list = [];
        for (let i = 0; i < skel.length; i++) {
            if (!skel[i] || label[i] !== -1) continue;
            const id = list.length, pixels = [], stack = [i];
            label[i] = id;
            while (stack.length) {
                const k = stack.pop();
                const x = k % width, y = (k - x) / width;
                pixels.push({ x, y });
                for (const [dx, dy] of NEIGHBORS) {
                    const nx = x + dx, ny = y + dy;
                    if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
                    const j = ny * width + nx;
                    if (skel[j] && label[j] === -1) { label[j] = id; stack.push(j); }
                }
            }
            list.push(pixels);
        }
        return { label, list };
    }

    // ---------- Modèles de lettres (cursive romande, d'après la fiche de référence) ----------
    // Chaque lettre : liste de traits ; chaque trait : points de passage [u, v] dans l'ordre du geste.
    // Le premier trait de chaque lettre se lie au trait principal du mot quand le squelette est continu.
    const CURSIVE = {
        a: [[[0.62, 0.88], [0.32, 1.0], [0.03, 0.5], [0.3, 0.02], [0.6, 0.45], [0.63, 0.97], [0.65, 0.15], [0.8, 0.03], [1.07, 0.55]]],
        c: [[[0.55, 0.77], [0.35, 1.0], [0.02, 0.5], [0.35, 0.02], [0.73, 0.52]]],
        d: [[[0.6, 0.88], [0.35, 1.0], [0.02, 0.5], [0.35, 0.02], [0.6, 0.5], [0.6, 1.85], [0.62, 0.15], [0.8, 0.03], [1.05, 0.55]]],
        e: [[[-0.24, 0.08], [0.21, 0.55], [0.32, 0.96], [0.08, 0.63], [0.25, 0.04], [0.73, 0.55]]],
        i: [[[-0.02, 0.5], [0.17, 0.95], [0.18, 0.1], [0.3, 0.02], [0.6, 0.55]]],
        l: [[[0.0, 0.53], [0.45, 1.6], [0.3, 1.85], [0.2, 1.5], [0.2, 0.3], [0.4, 0.02], [0.63, 0.58]]],
        o: [[[0.55, 0.85], [0.35, 1.0], [0.02, 0.5], [0.35, 0.0], [0.68, 0.45], [0.6, 0.85], [0.75, 0.48], [1.0, 0.58]]],
        u: [[[0.0, 0.51], [0.16, 0.92], [0.16, 0.12], [0.45, 0.02], [0.76, 0.94], [0.77, 0.12], [0.9, 0.02], [1.21, 0.55]]],
        m: [[[0.0, 0.5], [0.16, 0.9], [0.16, 0.05], [0.16, 0.75], [0.45, 1.0], [0.74, 0.6], [0.74, 0.05], [0.74, 0.75], [1.04, 1.0], [1.36, 0.5], [1.4, 0.1], [1.5, 0.02], [1.79, 0.55]]],
        n: [[[0.0, 0.5], [0.16, 0.9], [0.16, 0.05], [0.16, 0.75], [0.5, 1.0], [0.76, 0.6], [0.77, 0.1], [0.9, 0.02], [1.19, 0.55]]]
    };

    // Retire les petits allers-retours parasites (quand un point de passage tombe un peu
    // au-delà d'un virage) : le chemin revient sur un pixel déjà vu peu avant.
    function removeSmallBacktracks(path, maxLength) {
        const out = [];
        const seen = new Map();
        for (const p of path) {
            const key = p.x + ',' + p.y;
            const at = seen.get(key);
            if (at !== undefined && out.length - at <= maxLength) {
                for (let k = at + 1; k < out.length; k++) seen.delete(out[k].x + ',' + out[k].y);
                out.length = at + 1;
                continue;
            }
            seen.set(key, out.length);
            out.push(p);
        }
        return out;
    }

    function concatPath(a, b) {
        if (!a.length) return b.slice();
        const last = a[a.length - 1];
        const start = b.length && b[0].x === last.x && b[0].y === last.y ? 1 : 0;
        return a.concat(b.slice(start));
    }

    // Construit les traits attendus pour un mot déjà dessiné.
    // layout : { xh, baseline, letters: [{ char, x0 }] } en pixels du canevas.
    function planWord(sk, layout, templates = CURSIVE) {
        const strokes = [];
        const missing = [];
        let current = null;
        const toPixel = (letter, [u, v]) => ({ x: letter.x0 + u * layout.xh, y: layout.baseline - v * layout.xh });
        const snapRadius = Math.max(8, layout.xh * 0.35);

        for (const letter of layout.letters) {
            // Les lettres accentuées suivent le tracé de la lettre de base ; l'accent est tracé après le mot.
            const base = letter.char.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            const template = templates[letter.char] || templates[base];
            if (!template) {
                if (!/\s/.test(letter.char)) missing.push(letter.char);
                continue;
            }
            template.forEach((waypoints, strokeIndex) => {
                const snapped = waypoints
                    .map(w => nearestSkeletonPixel(sk, ...Object.values(toPixel(letter, w)), snapRadius))
                    .filter(Boolean);
                if (!snapped.length) return;
                let path = [];
                // Liaison avec la lettre précédente : seulement pour le premier trait de la lettre.
                if (strokeIndex === 0 && current && current.points.length) {
                    const link = shortestPath(sk, current.points[current.points.length - 1], snapped[0]);
                    if (link) {
                        path = current.points;
                        path = concatPath(path, link);
                    } else {
                        current = null;
                    }
                } else {
                    current = null;
                }
                if (!path.length) path = [snapped[0]];
                for (let k = 1; k < snapped.length; k++) {
                    const piece = shortestPath(sk, path[path.length - 1], snapped[k]);
                    if (piece) path = concatPath(path, piece);
                }
                if (current) {
                    current.points = path;
                    current.letters.push(letter.char);
                } else {
                    current = { points: path, letters: [letter.char], kind: strokeIndex === 0 ? 'main' : 'extra' };
                    strokes.push(current);
                }
                if (strokeIndex > 0) current = null;
            });
        }

        const backtrack = Math.round(layout.xh * 0.35);
        for (const stroke of strokes) stroke.points = removeSmallBacktracks(stroke.points, backtrack);

        // Points, accents et autres morceaux isolés : après le mot, de gauche à droite, de haut en bas.
        const comps = components(sk);
        const used = new Set();
        for (const stroke of strokes) {
            for (const p of stroke.points) used.add(comps.label[p.y * sk.width + p.x]);
        }
        const extras = comps.list
            .map((pixels, id) => ({ pixels, id }))
            .filter(c => !used.has(c.id) && c.pixels.length > 0)
            .map(c => {
                const top = c.pixels.reduce((a, b) => (b.y < a.y || (b.y === a.y && b.x > a.x) ? b : a));
                const bottom = c.pixels.reduce((a, b) => (b.y > a.y ? b : a));
                const path = shortestPath(sk, top, bottom) || [top];
                const minX = Math.min(...c.pixels.map(p => p.x));
                return { points: path, letters: [], kind: 'mark', minX };
            })
            .sort((a, b) => a.minX - b.minX);
        return { strokes: strokes.concat(extras), missing };
    }

    return { thin, skeletonize, nearestSkeletonPixel, shortestPath, components, planWord, CURSIVE };
}));
