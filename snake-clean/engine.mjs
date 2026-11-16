// Luật game thuần túy: không DOM, đồng hồ hay tìm đường.

export function board(size = 10, directions = 4) {
  if (
    !Number.isInteger(size) ||
    size < 2 ||
    size > 30 ||
    ![4, 8].includes(directions)
  ) {
    throw Error('Kích thước hoặc số hướng không hợp lệ.');
  }

  if (directions === 4 && size % 2) {
    throw Error('Map lẻ cần 8 hướng để có vòng Hamilton.');
  }

  const deltas = [[1, 0], [0, 1], [-1, 0], [0, -1]];

  if (directions === 8) {
    deltas.push([1, 1], [-1, 1], [-1, -1], [1, -1]);
  }

  return {
    width: size,
    height: size,
    size: size * size,
    directions,

    adj: Array.from({length: size * size}, (_, c) =>
      deltas
        .map(([dx, dy]) => [
          c % size + dx,
          Math.floor(c / size) + dy
        ])
        .filter(([x, y]) =>
          x >= 0 && x < size && y >= 0 && y < size
        )
        .map(([x, y]) => y * size + x)
    )
  };
}

export const coordinates = (b, c) => ({
  x: c % b.width,
  y: Math.floor(c / b.width)
});

export const neighbors = (b, c) => b.adj[c];

export function distance(b, a, c) {
  const x = Math.abs(a % b.width - c % b.width);
  const y = Math.abs(
    Math.floor(a / b.width) - Math.floor(c / b.width)
  );

  return b.directions === 8 ? Math.max(x, y) : x + y;
}

export function makeCycle(b, cells) {
  if (
    cells.length !== b.size ||
    new Set(cells).size !== b.size ||
    cells.some((c, i) =>
      !b.adj[c]?.includes(cells[(i + 1) % cells.length])
    )
  ) {
    throw Error('Vòng Hamilton không hợp lệ.');
  }

  const rank = [];
  cells.forEach((c, i) => {
    rank[c] = i;
  });

  return {cells, rank};
}

export function createHamiltonianCycle(b) {
  const n = b.width;
  const cells = [];

  for (let x = 0; x < n; x++) {
    cells.push(x);
  }

  if (n % 2 === 0) {
    for (let y = 1; y < n; y++) {
      for (let k = 1; k < n; k++) {
        cells.push(y * n + (y % 2 ? n - k : k));
      }
    }
  } else {
    for (let y = 1; y < n - 2; y++) {
      for (let k = 1; k < n; k++) {
        cells.push(y * n + (y % 2 ? n - k : k));
      }
    }

    for (let x = n - 1; x >= 1; x--) {
      const rows = x % 2 === 0
        ? [n - 2, n - 1]
        : [n - 1, n - 2];

      for (const y of rows) {
        cells.push(y * n + x);
      }
    }
  }

  for (let y = n - 1; y >= 1; y--) {
    cells.push(y * n);
  }

  return makeCycle(b, cells);
}

export const successor = (cycle, cell) =>
  cycle.cells[(cycle.rank[cell] + 1) % cycle.cells.length];

export function ordered(cycle, snake) {
  let span = 0;
  const n = cycle.cells.length;

  for (let i = 1; i < snake.length; i++) {
    span += (
      cycle.rank[snake[i - 1]] -
      cycle.rank[snake[i]] +
      n
    ) % n;

    if (span >= n) return false;
  }

  return true;
}

export function createState(b, snake, food = null) {
  if (
    !snake.length ||
    new Set(snake).size !== snake.length ||
    snake.some(c =>
      !Number.isInteger(c) || c < 0 || c >= b.size
    ) ||
    snake.some((c, i) =>
      i && !b.adj[c].includes(snake[i - 1])
    ) ||
    (
      food !== null &&
      (!b.adj[food] || snake.includes(food))
    )
  ) {
    throw Error('Trạng thái rắn không hợp lệ.');
  }

  return {
    board: b,
    snake: [...snake],
    food,
    moves: 0,
    eaten: 0,
    status: snake.length === b.size ? 'won' : 'playing'
  };
}

export const bodyKey = s => s.snake.join(',');

export const stateKey = s =>
  `${s.board.width}/${s.board.directions}/${s.food}/${bodyKey(s)}`;

export function legalMoves(s) {
  if (s.status !== 'playing') return [];

  return s.board.adj[s.snake[0]].filter(c =>
    !s.snake.includes(c) ||
    (c === s.snake.at(-1) && c !== s.food)
  );
}

export function move(s, cell) {
  if (!legalMoves(s).includes(cell)) {
    throw Error(`Nước đi va chạm: ${s.snake[0]} → ${cell}`);
  }

  const ate = cell === s.food;
  const snake = [cell, ...s.snake];

  if (!ate) snake.pop();

  return {
    ...s,
    snake,
    food: ate ? null : s.food,
    moves: s.moves + 1,
    eaten: s.eaten + Number(ate),
    status: snake.length === s.board.size ? 'won' : 'playing'
  };
}

export function spawnFood(s, random = Math.random) {
  if (s.status === 'won') return s;

  const empty = s.board.adj
    .map((_, c) => c)
    .filter(c => !s.snake.includes(c));

  const value = random();

  if (!Number.isFinite(value) || value < 0 || value >= 1) {
    throw Error('Nguồn ngẫu nhiên không hợp lệ.');
  }

  return {
    ...s,
    food: empty[Math.floor(value * empty.length)]
  };
}

export function seededRandom(seed) {
  let a = seed >>> 0;

  return () => {
    a += 0x6D2B79F5;

    let t = a;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);

    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

export function initialState(b) {
  const c = createHamiltonianCycle(b);

  return createState(
    b,
    c.cells.slice(0, Math.min(4, b.size - 1)).reverse()
  );
}