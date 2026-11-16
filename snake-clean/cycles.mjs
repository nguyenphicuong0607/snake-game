import {
  createHamiltonianCycle,
  makeCycle,
  ordered,
  seededRandom
} from './engine.mjs';

const cache = new Map();

// Các vòng là chứng nhận an toàn, không phải vật cản của A*.
export function cycles(b) {
  const key = `${b.width}/${b.directions}`;

  if (cache.has(key)) return cache.get(key);

  const all = [];
  const seen = new Set();
  const n = b.width;

  const add = cells => {
    const z = cells.indexOf(0);
    const p = [...cells.slice(z), ...cells.slice(0, z)];
    const fingerprint = p.join(',');

    if (!seen.has(fingerprint)) {
      seen.add(fingerprint);
      all.push(makeCycle(b, p));
    }
  };

  const base = createHamiltonianCycle(b).cells;

  for (const transpose of [false, true]) {
    for (const flipX of [false, true]) {
      for (const flipY of [false, true]) {
        const p = base.map(c => {
          let x = c % n;
          let y = Math.floor(c / n);

          if (transpose) [x, y] = [y, x];
          if (flipX) x = n - 1 - x;
          if (flipY) y = n - 1 - y;

          return y * n + x;
        });

        add(p);
        add([...p].reverse());
      }
    }
  }

  // Ghép các vòng 2×2 bằng một cây khung.
  if (n % 2 === 0) {
    for (let seed = 0; seed < 48; seed++) {
      const adj = Array.from({length: b.size}, () => []);
      const m = n / 2;
      const parent = Array.from({length: m * m}, (_, i) => i);
      const edges = [];

      const link = (a, c) => {
        adj[a].push(c);
        adj[c].push(a);
      };

      const unlink = (a, c) => {
        adj[a].splice(adj[a].indexOf(c), 1);
        adj[c].splice(adj[c].indexOf(a), 1);
      };

      const root = i => {
        while (parent[i] !== i) {
          parent[i] = parent[parent[i]];
          i = parent[i];
        }

        return i;
      };

      for (let y = 0; y < n; y += 2) {
        for (let x = 0; x < n; x += 2) {
          const a = y * n + x;

          link(a, a + 1);
          link(a + 1, a + n + 1);
          link(a + n + 1, a + n);
          link(a + n, a);

          const t = (y / 2) * m + x / 2;

          if (x + 2 < n) {
            edges.push([
              t, t + 1,
              a + 1, a + n + 1,
              a + 2, a + n + 2
            ]);
          }

          if (y + 2 < n) {
            edges.push([
              t, t + m,
              a + n, a + n + 1,
              a + 2 * n, a + 2 * n + 1
            ]);
          }
        }
      }

      const rng = seededRandom(8301 + seed);

      for (let i = edges.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [edges[i], edges[j]] = [edges[j], edges[i]];
      }

      for (const [a, c, u, v, p, q] of edges) {
        const ra = root(a);
        const rb = root(c);

        if (ra === rb) continue;

        unlink(u, v);
        unlink(p, q);
        link(u, p);
        link(v, q);

        parent[ra] = rb;
      }

      const p = [];
      let prev = -1;
      let c = 0;

      for (let i = 0; i < b.size; i++) {
        p.push(c);

        const next = adj[c].find(v => v !== prev);
        prev = c;
        c = next;
      }

      add(p);
      add([...p].reverse());
    }
  }

  // Tạo thêm các vòng có đường chéo khi dùng 8 hướng.
  if (b.directions === 8) {
    for (let seed = 0; seed < 64; seed++) {
      const rng = seededRandom(seed + 29017);
      const p = [...all[seed % Math.min(all.length, 16)].cells];

      for (let k = 0; k < 1200; k++) {
        let i = Math.floor(rng() * b.size);
        let j = Math.floor(rng() * b.size);

        if (i > j) [i, j] = [j, i];

        if (j - i < 2 || j - i >= b.size - 1) continue;

        if (
          b.adj[p[i]].includes(p[j]) &&
          b.adj[p[(i + 1) % b.size]].includes(
            p[(j + 1) % b.size]
          )
        ) {
          const reversed = p.slice(i + 1, j + 1).reverse();
          p.splice(i + 1, j - i, ...reversed);
        }
      }

      add(p);
      add([...p].reverse());
    }
  }

  cache.set(key, all);
  return all;
}

export function compatible(s, preferred = null) {
  if (preferred && ordered(preferred, s.snake)) {
    return preferred;
  }

  return cycles(s.board).find(c => ordered(c, s.snake)) ?? null;
}