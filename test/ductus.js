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
        i: [[[-0.02, 0.5], [0.17, 0.95, 1], [0.18, 0.1], [0.3, 0.02], [0.6, 0.55]]],
        l: [[[0.0, 0.53], [0.45, 1.6], [0.3, 1.85], [0.2, 1.5], [0.2, 0.3], [0.4, 0.02], [0.63, 0.58]]],
        o: [[[0.55, 0.85], [0.35, 1.0], [0.02, 0.5], [0.35, 0.0], [0.68, 0.45], [0.6, 0.85], [0.75, 0.48], [1.0, 0.58]]],
        u: [[[0.0, 0.51], [0.16, 0.92, 1], [0.16, 0.12], [0.45, 0.02], [0.76, 0.94], [0.77, 0.12], [0.9, 0.02], [1.21, 0.55]]],
        m: [[[0.0, 0.5], [0.16, 0.9, 1], [0.16, 0.05], [0.16, 0.75], [0.45, 1.0], [0.74, 0.6], [0.74, 0.05], [0.74, 0.75], [1.04, 1.0], [1.36, 0.5], [1.4, 0.1], [1.5, 0.02], [1.79, 0.55]]],
        n: [[[0.0, 0.5], [0.16, 0.9, 1], [0.16, 0.05], [0.16, 0.75], [0.5, 1.0], [0.76, 0.6], [0.77, 0.1], [0.9, 0.02], [1.19, 0.55]]],
        b: [[[0.0, 0.5], [0.35, 1.45], [0.28, 1.85], [0.18, 1.5], [0.18, 0.3], [0.4, 0.0], [0.72, 0.35], [0.75, 0.55], [0.62, 0.9, 1], [0.76, 0.55], [0.92, 0.43], [1.1, 0.55]]],
        f: [[[0.0, 0.5], [0.33, 1.45], [0.27, 1.85], [0.17, 1.5], [0.17, 0.3], [0.17, -0.9, 1], [0.17, 0.36], [0.32, 0.33], [0.55, 0.55]]],
        g: [[[0.55, 0.88], [0.3, 1.0], [0.0, 0.5], [0.3, 0.02], [0.55, 0.2], [0.6, 0.92, 1], [0.6, -0.6], [0.42, -0.93], [0.32, -0.6], [0.55, -0.15], [0.66, 0.05], [0.9, 0.55]]],
        h: [[[0.0, 0.5], [0.35, 1.45], [0.28, 1.85], [0.17, 1.5], [0.17, 0.03, 1], [0.17, 0.78], [0.45, 0.92], [0.75, 0.6], [0.76, 0.1], [0.88, 0.02], [1.15, 0.55]]],
        j: [[[0.0, 0.5], [0.17, 0.92, 1], [0.17, 0.0], [0.17, -0.6], [0.02, -0.93], [-0.08, -0.65], [0.12, -0.2], [0.25, 0.05], [0.45, 0.55]]],
        k: [[[0.0, 0.5], [0.33, 1.45], [0.27, 1.85], [0.17, 1.5], [0.17, 0.03, 1], [0.17, 0.7], [0.42, 0.88], [0.62, 0.7], [0.42, 0.52], [0.2, 0.47], [0.5, 0.05], [0.66, 0.02], [1.0, 0.55]]],
        p: [[[0.0, 0.5], [0.14, 0.9, 1], [0.14, 0.0], [0.14, -0.9, 1], [0.14, 0.75], [0.42, 0.92], [0.68, 0.7], [0.7, 0.1], [0.8, 0.02], [1.1, 0.55]]],
        q: [[[0.55, 0.85], [0.3, 1.0], [0.0, 0.5], [0.3, 0.02], [0.55, 0.2], [0.58, 0.92, 1], [0.58, 0.0], [0.58, -0.9]]],
        r: [[[0.03, 0.05], [0.35, 0.88], [0.47, 0.83], [0.65, 0.9], [0.65, 0.1], [0.75, 0.02], [1.07, 0.55]]],
        s: [[[-0.25, 0.05], [0.1, 0.4], [0.45, 0.92], [0.45, 0.2], [0.2, 0.0], [-0.03, 0.22]]],
        t: [[[0.0, 0.5], [0.18, 0.85], [0.18, 1.55, 1], [0.18, 0.05], [0.3, 0.0], [0.6, 0.55]], { defer: true, points: [[0.18, 1.25], [0.45, 1.25]] }],
        v: [[[-0.1, 0.48], [0.1, 0.9, 1], [0.12, 0.3], [0.4, 0.0], [0.7, 0.3], [0.72, 0.55], [0.58, 0.92, 1], [0.72, 0.55], [0.9, 0.43], [1.08, 0.55]]],
        w: [[[0.0, 0.5], [0.15, 0.92, 1], [0.15, 0.2], [0.45, 0.0], [0.72, 0.25], [0.72, 0.92, 1], [0.72, 0.25], [1.0, 0.0], [1.3, 0.3], [1.37, 0.55], [1.25, 0.92, 1], [1.37, 0.55], [1.52, 0.43], [1.72, 0.55]]],
        x: [[[0.0, 0.5], [0.25, 0.92], [0.5, 0.6], [0.45, 0.15], [0.22, 0.0], [-0.05, 0.25]], [[0.9, 0.76], [0.62, 0.92], [0.5, 0.6], [0.55, 0.15], [0.78, 0.0], [1.17, 0.55]]],
        y: [[[0.0, 0.5], [0.15, 0.9, 1], [0.15, 0.2], [0.4, 0.0], [0.65, 0.1], [0.72, 0.92, 1], [0.71, 0.0], [0.66, -0.7], [0.5, -0.93], [0.45, -0.7], [0.66, -0.2], [0.8, 0.05], [1.05, 0.55]]],
        z: [[[0.0, 0.5], [0.25, 0.92], [0.55, 0.75], [0.48, 0.38], [0.6, 0.05], [0.62, -0.4], [0.45, -0.93], [0.35, -0.7], [0.55, -0.15], [0.65, 0.05], [0.87, 0.55]]]
    };

    // ---------- Modèles bâton (police Andika) ----------
    // Règle validée : les ronds d'abord, dans le sens inverse des aiguilles d'une montre en partant
    // du haut à droite ; les traits droits de haut en bas, les traits horizontaux de gauche à droite.
    // Majuscules : traits descendants depuis le haut (A, M, N, V, W partent de la pointe du haut).
    // Coordonnées dans le cadre de la lettre : x de 0 (gauche) à 1 (droite), y de 0 (bas) à 1 (haut).
    const BATON_MINUSCULES = {
        a: [[[0.72, 0.86], [0.4, 1.0], [0.03, 0.5], [0.4, 0.0], [0.76, 0.3], [0.83, 1.0], [0.84, 0.1], [1.0, 0.0]]],
        b: [[[0.06, 1.0], [0.06, 0.02]], [[0.08, 0.48], [0.5, 0.6], [0.97, 0.3], [0.5, 0.0], [0.1, 0.03]]],
        c: [[[0.95, 0.86], [0.55, 1.0], [0.03, 0.5], [0.55, 0.0], [0.97, 0.12]]],
        d: [[[0.74, 0.52], [0.4, 0.6], [0.03, 0.3], [0.4, 0.0], [0.78, 0.18], [0.86, 1.0], [0.87, 0.06], [1.0, 0.0]]],
        e: [[[0.03, 0.47], [0.96, 0.5], [0.6, 1.0], [0.04, 0.55], [0.5, 0.0], [0.97, 0.1]]],
        f: [[[0.98, 0.95], [0.6, 1.0], [0.3, 0.8], [0.3, 0.0]], [[0.0, 0.58], [0.9, 0.58]]],
        g: [[[0.74, 0.95], [0.4, 1.0], [0.03, 0.7], [0.4, 0.38], [0.78, 0.48], [0.84, 1.0], [0.84, 0.25], [0.5, 0.0], [0.08, 0.05]]],
        h: [[[0.06, 1.0], [0.06, 0.0], [0.07, 0.5], [0.5, 0.6], [0.94, 0.42], [0.94, 0.0]]],
        i: [[[0.5, 1.0], [0.5, 0.0]]],
        j: [[[0.85, 1.0], [0.85, 0.3], [0.5, 0.0], [0.05, 0.03]]],
        k: [[[0.06, 1.0], [0.06, 0.0]], [[0.97, 0.62], [0.15, 0.3], [0.98, 0.0]]],
        l: [[[0.5, 1.0], [0.5, 0.0]]],
        m: [[[0.05, 1.0], [0.05, 0.0], [0.06, 0.78], [0.28, 1.0], [0.5, 0.75], [0.5, 0.0], [0.51, 0.78], [0.75, 1.0], [0.96, 0.75], [0.96, 0.0]]],
        n: [[[0.06, 1.0], [0.06, 0.0], [0.07, 0.78], [0.5, 1.0], [0.94, 0.72], [0.94, 0.0]]],
        o: [[[0.75, 0.9], [0.45, 1.0], [0.03, 0.5], [0.5, 0.0], [0.97, 0.5], [0.78, 0.9]]],
        p: [[[0.06, 1.0], [0.06, 0.0]], [[0.08, 0.9], [0.5, 1.0], [0.97, 0.7], [0.5, 0.38], [0.1, 0.42]]],
        q: [[[0.75, 0.9], [0.4, 1.0], [0.03, 0.7], [0.4, 0.38], [0.78, 0.48], [0.86, 1.0], [0.86, 0.0]]],
        r: [[[0.08, 1.0], [0.08, 0.0], [0.09, 0.75], [0.5, 1.0], [0.95, 0.85]]],
        s: [[[0.92, 0.88], [0.5, 1.0], [0.08, 0.75], [0.5, 0.5], [0.92, 0.25], [0.5, 0.0], [0.03, 0.12]]],
        t: [[[0.3, 1.0], [0.3, 0.12], [0.55, 0.0], [0.98, 0.05]], [[0.0, 0.72], [0.85, 0.72]]],
        u: [[[0.06, 1.0], [0.06, 0.25], [0.45, 0.0], [0.88, 0.25], [0.9, 1.0], [0.9, 0.08], [1.0, 0.0]]],
        v: [[[0.02, 1.0], [0.5, 0.0], [0.98, 1.0]]],
        w: [[[0.02, 1.0], [0.25, 0.0], [0.5, 0.95], [0.75, 0.0], [0.98, 1.0]]],
        x: [[[0.03, 1.0], [0.97, 0.0]], [[0.97, 1.0], [0.03, 0.0]]],
        y: [[[0.03, 1.0], [0.5, 0.35]], [[0.97, 1.0], [0.5, 0.35], [0.3, 0.05], [0.05, 0.02]]],
        z: [[[0.05, 1.0], [0.95, 1.0], [0.05, 0.0], [0.97, 0.0]]]
    };
    const BATON_MAJUSCULES = {
        A: [[[0.5, 1.0], [0.02, 0.0]], [[0.5, 1.0], [0.98, 0.0]], [[0.25, 0.3], [0.75, 0.3]]],
        B: [[[0.07, 1.0], [0.07, 0.0]], [[0.07, 1.0], [0.6, 1.0], [0.88, 0.77], [0.6, 0.53], [0.08, 0.53], [0.65, 0.52], [0.97, 0.27], [0.65, 0.0], [0.07, 0.0]]],
        C: [[[0.95, 0.9], [0.55, 1.0], [0.03, 0.5], [0.55, 0.0], [0.97, 0.1]]],
        D: [[[0.07, 1.0], [0.07, 0.0]], [[0.07, 1.0], [0.5, 1.0], [0.97, 0.5], [0.5, 0.0], [0.07, 0.0]]],
        E: [[[0.07, 1.0], [0.07, 0.0]], [[0.07, 1.0], [0.95, 1.0]], [[0.07, 0.52], [0.85, 0.52]], [[0.07, 0.0], [0.97, 0.0]]],
        F: [[[0.07, 1.0], [0.07, 0.0]], [[0.07, 1.0], [0.95, 1.0]], [[0.07, 0.5], [0.85, 0.5]]],
        G: [[[0.95, 0.88], [0.55, 1.0], [0.03, 0.5], [0.55, 0.0], [0.95, 0.12], [0.95, 0.45], [0.6, 0.45]]],
        H: [[[0.06, 1.0], [0.06, 0.0]], [[0.94, 1.0], [0.94, 0.0]], [[0.06, 0.52], [0.94, 0.52]]],
        I: [[[0.5, 1.0], [0.5, 0.0]], [[0.0, 1.0], [1.0, 1.0]], [[0.0, 0.0], [1.0, 0.0]]],
        J: [[[0.8, 1.0], [0.8, 0.25], [0.45, 0.0], [0.05, 0.12]]],
        K: [[[0.07, 1.0], [0.07, 0.0]], [[0.95, 1.0], [0.12, 0.45], [0.97, 0.0]]],
        L: [[[0.07, 1.0], [0.07, 0.0], [0.97, 0.0]]],
        M: [[[0.06, 1.0], [0.04, 0.0]], [[0.06, 1.0], [0.5, 0.2]], [[0.94, 1.0], [0.5, 0.2]], [[0.94, 1.0], [0.96, 0.0]]],
        N: [[[0.07, 1.0], [0.07, 0.0]], [[0.07, 1.0], [0.93, 0.0]], [[0.93, 1.0], [0.93, 0.0]]],
        O: [[[0.7, 0.95], [0.5, 1.0], [0.03, 0.5], [0.5, 0.0], [0.97, 0.5], [0.72, 0.95]]],
        P: [[[0.07, 1.0], [0.07, 0.0]], [[0.07, 1.0], [0.6, 1.0], [0.95, 0.73], [0.6, 0.46], [0.08, 0.46]]],
        Q: [[[0.7, 0.95], [0.5, 1.0], [0.03, 0.55], [0.5, 0.1], [0.97, 0.55], [0.72, 0.95]], [[0.55, 0.2], [0.98, 0.0]]],
        R: [[[0.07, 1.0], [0.07, 0.0]], [[0.07, 1.0], [0.6, 1.0], [0.92, 0.74], [0.6, 0.48], [0.08, 0.48], [0.5, 0.48], [0.97, 0.0]]],
        S: [[[0.92, 0.9], [0.5, 1.0], [0.06, 0.75], [0.5, 0.5], [0.94, 0.25], [0.5, 0.0], [0.03, 0.1]]],
        T: [[[0.5, 1.0], [0.5, 0.0]], [[0.02, 1.0], [0.98, 1.0]]],
        U: [[[0.07, 1.0], [0.07, 0.3], [0.5, 0.0], [0.93, 0.3], [0.93, 1.0]]],
        V: [[[0.02, 1.0], [0.5, 0.0]], [[0.98, 1.0], [0.5, 0.0]]],
        W: [[[0.02, 1.0], [0.25, 0.0]], [[0.5, 1.0], [0.25, 0.0]], [[0.5, 1.0], [0.75, 0.0]], [[0.98, 1.0], [0.75, 0.0]]],
        X: [[[0.03, 1.0], [0.97, 0.0]], [[0.97, 1.0], [0.03, 0.0]]],
        Y: [[[0.03, 1.0], [0.5, 0.5]], [[0.97, 1.0], [0.5, 0.5]], [[0.5, 0.5], [0.5, 0.0]]],
        Z: [[[0.05, 1.0], [0.95, 1.0], [0.05, 0.0], [0.97, 0.0]]]
    };
    const BATON = Object.assign({ join: false, frame: 'box' }, BATON_MINUSCULES, BATON_MAJUSCULES);

    // Ajoute le morceau b à la fin du chemin a. Si b commence par revenir sur la fin de a
    // sur une courte distance (point de passage tombé un peu au-delà d'un virage), cet
    // aller-retour parasite est supprimé ; un vrai retour sur le trait (jambage du m) est gardé.
    function concatPath(a, b, maxBacktrack = 0) {
        if (!a.length) return b.slice();
        const last = a[a.length - 1];
        let piece = b.length && b[0].x === last.x && b[0].y === last.y ? b.slice(1) : b.slice();
        let k = 0;
        while (k < piece.length && k + 2 <= a.length) {
            const back = a[a.length - 2 - k];
            if (piece[k].x !== back.x || piece[k].y !== back.y) break;
            k++;
        }
        if (k > 0 && k <= maxBacktrack) {
            return a.slice(0, a.length - k).concat(piece.slice(k));
        }
        return a.concat(piece);
    }

    // Morceau de chemin : le long du squelette, ou en ligne droite si le squelette est coupé.
    function pathBetween(sk, from, to) {
        const path = shortestPath(sk, from, to);
        if (path) return path;
        const steps = Math.max(1, Math.round(Math.hypot(to.x - from.x, to.y - from.y)));
        const line = [];
        for (let i = 0; i <= steps; i++) {
            line.push({ x: Math.round(from.x + (to.x - from.x) * i / steps), y: Math.round(from.y + (to.y - from.y) * i / steps) });
        }
        return line;
    }

    // Lissage d'un chemin de pixels (le squelette fait des marches d'escalier) : le modèle
    // devient un tracé franc. Les extrémités et les angles vifs (haut d'un jambage qu'on
    // redescend, pointe du v...) restent en place ; seuls les morceaux entre eux sont lissés.
    function smoothPath(points, xh) {
        if (points.length < 5) return points.map(p => ({ x: p.x, y: p.y }));
        const w = Math.max(3, Math.round(xh * 0.1));
        const pins = [0];
        let best = -1, bestCos = 1;
        for (let i = w; i < points.length - w; i++) {
            const ax = points[i].x - points[i - w].x, ay = points[i].y - points[i - w].y;
            const bx = points[i + w].x - points[i].x, by = points[i + w].y - points[i].y;
            const na = Math.hypot(ax, ay), nb = Math.hypot(bx, by);
            const cos = na && nb ? (ax * bx + ay * by) / (na * nb) : 1;
            if (cos < 0.1) {
                if (cos < bestCos) { bestCos = cos; best = i; }
            } else if (best >= 0) {
                pins.push(best); best = -1; bestCos = 1;
            }
        }
        if (best >= 0) pins.push(best);
        pins.push(points.length - 1);
        const sigma = Math.max(2, xh * 0.07);
        const half = Math.ceil(sigma * 2.5);
        const out = [];
        for (let s = 0; s < pins.length - 1; s++) {
            const from = pins[s], to = pins[s + 1];
            for (let i = from; i < to || (s === pins.length - 2 && i === to); i++) {
                const reach = Math.min(half, i - from, to - i);
                let sx = 0, sy = 0, sw = 0;
                for (let k = -reach; k <= reach; k++) {
                    const weight = Math.exp(-(k * k) / (2 * sigma * sigma));
                    sx += points[i + k].x * weight; sy += points[i + k].y * weight; sw += weight;
                }
                out.push({ x: sx / sw, y: sy / sw });
            }
        }
        return out;
    }

    // Construit les traits attendus pour un mot déjà dessiné.
    // layout : { xh, baseline, letters: [{ char, x0 }] } en pixels du canevas.
    function planWord(sk, layout, templates = CURSIVE) {
        // Écriture non liée : chaque lettre a son propre squelette (layout.letterSkeleton),
        // pour qu'une lettre qui en touche une autre (barre du t ou du f) ne dévie pas le tracé.
        if (templates.join === false && typeof layout.letterSkeleton === 'function') {
            const strokes = [], marks = [], missing = [];
            layout.letters.forEach((letter, i) => {
                if (letter.x1 === undefined) {
                    const next = layout.letters[i + 1];
                    letter.x1 = next ? next.x0 : letter.x0 + layout.xh;
                }
            });
            for (const letter of layout.letters) {
                if (/\s/.test(letter.char)) continue;
                const single = Object.assign({}, layout, { letters: [Object.assign({}, letter)], letterSkeleton: null });
                const part = planWord(layout.letterSkeleton(letter), single, templates);
                missing.push(...part.missing);
                for (const stroke of part.strokes) (stroke.kind === 'mark' ? marks : strokes).push(stroke);
            }
            marks.sort((a, b) => a.minX - b.minX);
            return { strokes: strokes.concat(marks), missing };
        }
        const strokes = [];
        const deferred = [];
        const missing = [];
        let current = null;
        const join = templates.join !== false;
        const comps = components(sk);
        // Cadre d'une lettre (modèles bâton) : encre principale du squelette dans la largeur de la lettre.
        const letterBox = letter => {
            // Encre principale seulement : le plus grand morceau dans la largeur de la lettre
            // (un accent ou un point ne doit pas agrandir le cadre, comme sur le É).
            const margin = layout.xh * 0.05;
            const inside = p => p.x >= letter.x0 - margin && p.x <= letter.x1 + margin;
            let main = null, mainCount = 0;
            for (const pixels of comps.list) {
                const count = pixels.filter(inside).length;
                if (count > mainCount) { mainCount = count; main = pixels; }
            }
            let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
            if (main && mainCount >= layout.xh * 0.3) {
                for (const p of main) {
                    if (!inside(p)) continue;
                    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
                    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
                }
            }
            return isFinite(minX) ? { minX, maxX, minY, maxY } : null;
        };
        const toPixel = (letter, [u, v]) => {
            if (templates.frame === 'box') {
                const b = letter.box;
                return { x: b.minX + u * (b.maxX - b.minX), y: b.maxY - v * (b.maxY - b.minY) };
            }
            return { x: letter.x0 + u * layout.xh, y: layout.baseline - v * layout.xh };
        };
        const snapRadius = Math.max(8, layout.xh * 0.35);
        const backtrack = Math.round(layout.xh * 0.35);

        layout.letters.forEach((letter, i) => {
            if (letter.x1 === undefined) {
                const next = layout.letters[i + 1];
                letter.x1 = next ? next.x0 : letter.x0 + layout.xh;
            }
        });
        for (const letter of layout.letters) {
            // Les lettres accentuées suivent le tracé de la lettre de base ; l'accent est tracé après le mot.
            const base = letter.char.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            const template = templates[letter.char] || templates[base];
            if (template && templates.frame === 'box') {
                letter.box = letterBox(letter);
                if (!letter.box) continue;
            }
            if (!template) {
                if (!/\s/.test(letter.char)) missing.push(letter.char);
                continue;
            }
            template.forEach((entry, strokeIndex) => {
                // Un trait { defer: true } (barre du t) se fait après le mot, sans couper la liaison.
                const waypoints = Array.isArray(entry) ? entry : entry.points;
                // Un 3e nombre à 1 ([u, v, 1]) marque un demi-tour voulu (haut d'un jambage qu'on
                // redescend) : le retour sur le trait est alors toujours gardé.
                const snappedAll = waypoints.map(w => {
                    const p = nearestSkeletonPixel(sk, ...Object.values(toPixel(letter, w)), snapRadius);
                    return p ? { p, keep: w[2] === 1 } : null;
                }).filter(Boolean);
                const snapped = snappedAll.map(item => item.p);
                const trimAfter = k => (snappedAll[k - 1].keep ? 0 : backtrack);
                if (!snapped.length) return;
                if (!Array.isArray(entry) && entry.defer) {
                    let alone = [snapped[0]];
                    for (let k = 1; k < snapped.length; k++) {
                        alone = concatPath(alone, pathBetween(sk, alone[alone.length - 1], snapped[k]), backtrack);
                    }
                    deferred.push({ points: alone, letters: [letter.char], kind: 'extra' });
                    return;
                }
                // Deuxième trait d'une lettre (x) : on lève le crayon, puis la liaison repart de ce trait.
                if (strokeIndex > 0 && join) current = null;
                let path = [];
                // Liaison avec la lettre précédente : seulement pour le premier trait de la lettre.
                if (join && strokeIndex === 0 && current && current.points.length) {
                    const link = shortestPath(sk, current.points[current.points.length - 1], snapped[0]);
                    if (link) {
                        path = current.points;
                        path = concatPath(path, link, backtrack);
                    } else {
                        current = null;
                    }
                } else {
                    current = null;
                }
                if (!path.length) path = [snapped[0]];
                for (let k = 1; k < snapped.length; k++) {
                    path = concatPath(path, pathBetween(sk, path[path.length - 1], snapped[k]), trimAfter(k));
                }
                if (current) {
                    current.points = path;
                    current.letters.push(letter.char);
                } else {
                    current = { points: path, letters: [letter.char], kind: strokeIndex === 0 ? 'main' : 'extra' };
                    strokes.push(current);
                }
                if (strokeIndex > 0 && !join) current = null;
            });
        }

        // Points, accents et autres morceaux isolés : après le mot, de gauche à droite, de haut en bas.
        const used = new Set();
        for (const stroke of strokes.concat(deferred)) {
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
        const all = strokes.concat(deferred, extras);
        for (const stroke of all) stroke.points = smoothPath(stroke.points, layout.xh);
        return { strokes: all, missing };
    }

    return { thin, skeletonize, nearestSkeletonPixel, shortestPath, components, smoothPath, planWord, CURSIVE, BATON };
}));
