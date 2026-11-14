// snake.mjs — Node.js 20+, không cần thư viện bên ngoài.
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

// ============================================================
// 1. BÀN CỜ VÀ VÒNG HAMILTON
// ============================================================

export function createBoard(width, height) {
  if (![width, height].every(n => Number.isInteger(n) && n >= 2)) {
    throw new RangeError("Hai cạnh của bàn phải là số nguyên >= 2.");
  }
  return Object.freeze({ width, height, size: width * height });
}

export function cellAt(board, x, y) {
  if (
    !Number.isInteger(x) || !Number.isInteger(y) ||
    x < 0 || y < 0 || x >= board.width || y >= board.height
  ) {
    throw new RangeError("Tọa độ nằm ngoài bàn.");
  }
  return y * board.width + x;
}

export function coordinates(board, cell) {
  if (!Number.isInteger(cell) || cell < 0 || cell >= board.size) {
    throw new RangeError("Mã ô không hợp lệ.");
  }
  return { x: cell % board.width, y: Math.floor(cell / board.width) };
}

export function neighbors(board, cell) {
  const { x, y } = coordinates(board, cell);
  const result = [];

  if (x + 1 < board.width) result.push(cell + 1);
  if (y + 1 < board.height) result.push(cell + board.width);
  if (x > 0) result.push(cell - 1);
  if (y > 0) result.push(cell - board.width);

  return result;
}

export function manhattan(board, a, b) {
  const p = coordinates(board, a);
  const q = coordinates(board, b);
  return Math.abs(p.x - q.x) + Math.abs(p.y - q.y);
}

// Tạo vòng tham chiếu. Rắn không bắt buộc đi theo vòng từ đầu.
export function createHamiltonianCycle(board) {
  if (board.width % 2 && board.height % 2) {
    throw new RangeError("Vòng Hamilton cần ít nhất một cạnh chẵn.");
  }

  const transpose = board.height % 2 !== 0;
  const width = transpose ? board.height : board.width;
  const height = transpose ? board.width : board.height;
  const cells = [];

  const add = (x, y) => cells.push(
    transpose ? cellAt(board, y, x) : cellAt(board, x, y)
  );

  for (let x = 0; x < width; x++) add(x, 0);

  for (let y = 1; y < height; y++) {
    if (y % 2) {
      for (let x = width - 1; x >= 1; x--) add(x, y);
    } else {
      for (let x = 1; x < width; x++) add(x, y);
    }
  }

  for (let y = height - 1; y >= 1; y--) add(0, y);

  const rank = new Array(board.size);
  cells.forEach((cell, index) => { rank[cell] = index; });

  return Object.freeze({
    board,
    cells: Object.freeze(cells),
    rank: Object.freeze(rank),
  });
}

export function cycleSuccessor(cycle, cell) {
  return cycle.cells[(cycle.rank[cell] + 1) % cycle.cells.length];
}

// Kiểm tra thân có đúng thứ tự trên vòng không.
// Cho phép có khoảng trống giữa các chỉ số của thân trên vòng.
export function isHamiltonOrdered(cycle, snake) {
  const size = cycle.cells.length;

  if (
    !snake.length ||
    new Set(snake).size !== snake.length ||
    snake.some(cell => !Number.isInteger(cycle.rank[cell]))
  ) {
    return false;
  }

  let span = 0;

  for (let i = 0; i + 1 < snake.length; i++) {
    span += (
      cycle.rank[snake[i]] - cycle.rank[snake[i + 1]] + size
    ) % size;

    if (span >= size) return false;
  }

  return true;
}

// ============================================================
// 2. TRẠNG THÁI, DI CHUYỂN, ĂN VÀ THỜI HẠN
// ============================================================

export function createState({
  board,
  snake,
  food = null,
  foodBudget = 12,
  stepsLeft = foodBudget,
}) {
  if (
    !Number.isInteger(foodBudget) || foodBudget < 1 ||
    !Number.isInteger(stepsLeft) || stepsLeft < 1 ||
    stepsLeft > foodBudget
  ) {
    throw new RangeError("Ngân sách thời gian phải là số bước nguyên dương.");
  }

  if (
    !Array.isArray(snake) || !snake.length ||
    snake.length > board.size ||
    new Set(snake).size !== snake.length
  ) {
    throw new RangeError("Thân rắn không hợp lệ hoặc bị trùng ô.");
  }

  snake.forEach(cell => coordinates(board, cell));

  for (let i = 0; i + 1 < snake.length; i++) {
    if (manhattan(board, snake[i], snake[i + 1]) !== 1) {
      throw new RangeError("Các đốt liên tiếp phải nằm cạnh nhau.");
    }
  }

  if (food !== null) {
    coordinates(board, food);
    if (snake.includes(food)) {
      throw new RangeError("Mồi phải nằm trên ô trống.");
    }
  }

  return {
    board,
    snake: [...snake], // Thứ tự: đầu → đuôi.
    food,
    foodBudget,
    stepsLeft,
    moves: 0,
    foodsEaten: 0,
    lossReason: null,
    status: snake.length === board.size
      ? "won"
      : food === null ? "needs-food" : "playing",
  };
}

export function placeFood(state, cell) {
  if (state.status !== "needs-food") {
    throw new Error("Trạng thái hiện tại chưa cần sinh mồi.");
  }

  coordinates(state.board, cell);

  if (state.snake.includes(cell)) {
    throw new RangeError("Mồi phải nằm trên ô trống.");
  }

  return {
    ...state,
    food: cell,
    stepsLeft: state.foodBudget,
    status: "playing",
  };
}

export function spawnFood(state, random = Math.random) {
  if (state.status !== "needs-food") return state;

  const occupied = new Set(state.snake);
  const empty = [];

  for (let cell = 0; cell < state.board.size; cell++) {
    if (!occupied.has(cell)) empty.push(cell);
  }

  const sample = random();

  if (!Number.isFinite(sample) || sample < 0 || sample >= 1) {
    throw new RangeError("Nguồn ngẫu nhiên phải trả về số trong [0, 1).");
  }

  return placeFood(state, empty[Math.floor(sample * empty.length)]);
}

export function legalMoves(state) {
  if (state.status !== "playing") return [];

  return neighbors(state.board, state.snake[0]).filter(cell => {
    // Không ăn: đuôi nhường ô trong cùng bước di chuyển.
    // Có ăn: giữ nguyên đuôi để tăng chiều dài.
    const occupied = cell === state.food
      ? state.snake
      : state.snake.slice(0, -1);

    return !occupied.includes(cell);
  });
}

export function step(state, nextCell) {
  if (state.status !== "playing") {
    throw new Error("Ván hiện tại không ở trạng thái đang chơi.");
  }

  if (!legalMoves(state).includes(nextCell)) {
    throw new RangeError("Nước đi không hợp lệ.");
  }

  const ate = nextCell === state.food;
  const snake = ate
    ? [nextCell, ...state.snake]
    : [nextCell, ...state.snake.slice(0, -1)];

  const remaining = state.stepsLeft - 1;
  const common = { ...state, snake, moves: state.moves + 1 };

  if (snake.length === state.board.size) {
    return {
      ...common,
      food: null,
      stepsLeft: remaining,
      foodsEaten: state.foodsEaten + 1,
      status: "won",
    };
  }

  // Ăn đúng bước cuối cùng vẫn được tính.
  // Dừng trước khi sinh mồi mới để không đoán vị trí tương lai.
  if (ate) {
    return {
      ...common,
      food: null,
      stepsLeft: state.foodBudget,
      foodsEaten: state.foodsEaten + 1,
      status: "needs-food",
    };
  }

  if (remaining === 0) {
    return {
      ...common,
      stepsLeft: 0,
      status: "lost",
      lossReason: "deadline",
    };
  }

  return { ...common, stepsLeft: remaining };
}

export function stateSignature(state) {
  return [
    state.board.width,
    state.board.height,
    state.status,
    state.food,
    state.foodBudget,
    state.stepsLeft,
    state.snake.join(","),
  ].join("|");
}

export function formatBoard(state) {
  const cells = Array(state.board.size).fill("·");

  if (state.food !== null) cells[state.food] = "M";

  state.snake.forEach((cell, i) => {
    cells[cell] = i === 0
      ? "H"
      : i === state.snake.length - 1 ? "T" : String(i + 1);
  });

  const pad = String(state.snake.length).length;
  const lines = [];

  for (let y = 0; y < state.board.height; y++) {
    lines.push(
      cells
        .slice(y * state.board.width, (y + 1) * state.board.width)
        .map(cell => cell.padStart(pad))
        .join(" ")
    );
  }

  return lines.join("\n");
}

// ============================================================
// 3. A* VÀ BFS
// ============================================================

class MinHeap {
  items = [];

  less(a, b) {
    return a.f !== b.f
      ? a.f < b.f
      : a.h !== b.h ? a.h < b.h : a.order < b.order;
  }

  push(item) {
    const items = this.items;
    items.push(item);

    let i = items.length - 1;

    while (i > 0) {
      const parent = (i - 1) >> 1;

      if (!this.less(items[i], items[parent])) break;

      [items[i], items[parent]] = [items[parent], items[i]];
      i = parent;
    }
  }

  pop() {
    const first = this.items[0];
    const last = this.items.pop();

    if (this.items.length) {
      this.items[0] = last;
      let i = 0;

      while (true) {
        let best = i;

        for (const child of [2 * i + 1, 2 * i + 2]) {
          if (
            child < this.items.length &&
            this.less(this.items[child], this.items[best])
          ) {
            best = child;
          }
        }

        if (best === i) break;

        [this.items[i], this.items[best]] =
          [this.items[best], this.items[i]];

        i = best;
      }
    }

    return first;
  }
}

function pathTo(node) {
  const path = [];

  while (node.parent) {
    path.push(node.move);
    node = node.parent;
  }

  return path.reverse();
}

function checkLimit(maxStates) {
  if (!Number.isInteger(maxStates) || maxStates < 0) {
    throw new RangeError("maxStates phải là số nguyên không âm.");
  }
}

function result(status, expanded, node = null) {
  return {
    status,
    expanded,
    path: node ? pathTo(node) : null,
    end: node?.state ?? null,
  };
}

// A* tìm trên toàn bộ trạng thái thân.
// safeGoal chỉ ràng buộc trạng thái sau khi ăn.
// Các bước trung gian được phép rời thứ tự Hamilton.
export function findFoodPath(
  state,
  cycle,
  { maxStates = 6000, safeGoal = true } = {}
) {
  checkLimit(maxStates);

  if (state.status !== "playing") return result("exhausted", 0);

  const heap = new MinHeap();
  const h = manhattan(state.board, state.snake[0], state.food);
  let order = 0;

  const root = {
    state,
    g: 0,
    h,
    f: h,
    order: order++,
    parent: null,
  };

  if (h > state.stepsLeft) return result("exhausted", 0);

  heap.push(root);

  const best = new Map([[state.snake.join(","), 0]]);
  let expanded = 0;

  while (heap.items.length) {
    const node = heap.pop();

    if (best.get(node.state.snake.join(",")) !== node.g) continue;

    const ate =
      node.state.status === "needs-food" ||
      node.state.status === "won";

    if (ate) {
      if (
        node.state.status === "won" ||
        !safeGoal ||
        isHamiltonOrdered(cycle, node.state.snake)
      ) {
        return result("found", expanded, node);
      }

      // Không tìm tiếp qua một lần sinh mồi chưa biết.
      continue;
    }

    if (expanded >= maxStates) return result("limit", expanded);
    expanded++;

    for (const move of legalMoves(node.state)) {
      const next = step(node.state, move);

      if (next.status === "lost") continue;

      const g = node.g + 1;
      const h = manhattan(state.board, next.snake[0], state.food);

      if (g + h > state.stepsLeft) continue;

      const key = next.snake.join(",");

      if (best.has(key) && best.get(key) <= g) continue;

      best.set(key, g);

      heap.push({
        state: next,
        g,
        h,
        f: g + h,
        order: order++,
        parent: node,
        move,
      });
    }
  }

  return result("exhausted", expanded);
}

// BFS tìm đường nối về trạng thái có thể chạy Hamilton.
// Nếu ăn trên đường nối, trạng thái ngay sau khi ăn phải an toàn.
export function findRecovery(
  state,
  cycle,
  { maxStates = 4000 } = {}
) {
  checkLimit(maxStates);

  if (state.status === "lost") return result("exhausted", 0);

  const root = { state, parent: null };
  const queue = [root];
  const seen = new Set([state.snake.join(",")]);

  let index = 0;
  let expanded = 0;

  while (index < queue.length) {
    const node = queue[index++];

    if (
      node.state.status === "won" ||
      isHamiltonOrdered(cycle, node.state.snake)
    ) {
      return result("found", expanded, node);
    }

    if (node.state.status !== "playing") continue;

    if (expanded >= maxStates) return result("limit", expanded);
    expanded++;

    for (const move of legalMoves(node.state)) {
      const next = step(node.state, move);

      if (next.status === "lost") continue;

      const key = next.snake.join(",");

      if (seen.has(key)) continue;

      seen.add(key);
      queue.push({ state: next, parent: node, move });
    }
  }

  return result("exhausted", expanded);
}

export function validateCertificate(state, path, cycle) {
  let current = state;

  if (!Array.isArray(path)) {
    return { valid: false, reason: "missing-path" };
  }

  for (const cell of path) {
    if (current.status !== "playing") {
      return { valid: false, reason: "unknown-food-or-terminal" };
    }

    if (!legalMoves(current).includes(cell)) {
      return { valid: false, reason: "illegal-move" };
    }

    current = step(current, cell);
  }

  if (current.status === "lost") {
    return { valid: false, reason: "deadline" };
  }

  return current.status === "won" ||
    isHamiltonOrdered(cycle, current.snake)
    ? { valid: true, end: current }
    : { valid: false, reason: "not-hamilton-ordered" };
}

// ============================================================
// 4. BỘ QUYẾT ĐỊNH CHẾ ĐỘ
// ============================================================

function choose(state, cycle, mode, path, reason, searches) {
  const next = path[0];
  const after = step(state, next);
  const suffix = path.slice(1);
  const certificate = validateCertificate(after, suffix, cycle);

  return {
    mode,
    next,
    path,
    reason,
    searches,
    backup: certificate.valid
      ? { from: stateSignature(after), path: suffix }
      : null,
  };
}

export function decideMove(
  state,
  cycle,
  {
    backup = null,
    maxAstarStates = 6000,
    maxRecoveryStates = 4000,
  } = {}
) {
  if (
    state.board.width !== cycle.board.width ||
    state.board.height !== cycle.board.height
  ) {
    throw new RangeError("Vòng Hamilton không thuộc bàn này.");
  }

  if (state.status !== "playing") {
    return {
      mode: "STOP",
      next: null,
      reason: state.status,
      backup: null,
      searches: {},
    };
  }

  const hunt = findFoodPath(state, cycle, {
    maxStates: maxAstarStates,
  });

  const searches = {
    hunt: { status: hunt.status, expanded: hunt.expanded },
  };

  if (hunt.status === "found") {
    // Chính đường săn này đã là một chứng nhận an toàn.
    return choose(
      state, cycle, "ASTAR", hunt.path,
      "safe-meal-path", searches
    );
  }

  if (
    backup?.from === stateSignature(state) &&
    backup.path.length &&
    validateCertificate(state, backup.path, cycle).valid
  ) {
    return choose(
      state, cycle, "RECOVERY", backup.path,
      "saved-certificate", searches
    );
  }

  if (isHamiltonOrdered(cycle, state.snake)) {
    return choose(
      state,
      cycle,
      "HAMILTON",
      [cycleSuccessor(cycle, state.snake[0])],
      "safe-cycle-fallback",
      searches
    );
  }

  const recovery = findRecovery(state, cycle, {
    maxStates: maxRecoveryStates,
  });

  searches.recovery = {
    status: recovery.status,
    expanded: recovery.expanded,
  };

  if (recovery.status === "found" && recovery.path.length) {
    return choose(
      state, cycle, "RECOVERY", recovery.path,
      "new-certificate", searches
    );
  }

  return {
    mode: "UNPROVEN",
    next: null,
    backup: null,
    searches,
    reason: "Chưa tìm được nước đi có chứng nhận trong giới hạn hiện tại.",
  };
}

// ============================================================
// 5. MÔ PHỎNG MỘT VÁN VỚI SEED TÁI LẬP ĐƯỢC
// ============================================================

export function seededRandom(seed) {
  let value = seed >>> 0;

  return () => {
    value = (value + 0x6D2B79F5) >>> 0;
    let t = value;

    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function simulate({
  width = 6,
  height = 6,
  foodBudget = 12,
  seed = 42,
  maxMoves = 10000,
  maxAstarStates = 6000,
  maxRecoveryStates = 4000,
  policy = "hybrid",
  onMove = null,
} = {}) {
  if (!Number.isInteger(maxMoves) || maxMoves < 0) {
    throw new RangeError("Giới hạn nước đi không hợp lệ.");
  }

  if (!["hybrid", "hamilton"].includes(policy)) {
    throw new RangeError("Chính sách không hợp lệ.");
  }

  const board = createBoard(width, height);
  const cycle = createHamiltonianCycle(board);
  const random = seededRandom(seed);
  const length = Math.min(4, board.size - 1);
  const snake = cycle.cells.slice(0, length).reverse();

  let state = spawnFood(
    createState({ board, snake, foodBudget }),
    random
  );

  let backup = null;
  const modes = { ASTAR: 0, RECOVERY: 0, HAMILTON: 0 };
  let expanded = 0;

  while (state.status === "playing" && state.moves < maxMoves) {
    const decision = decideMove(state, cycle, {
      backup,
      maxAstarStates: policy === "hamilton" ? 0 : maxAstarStates,
      maxRecoveryStates,
    });

    expanded += Object.values(decision.searches)
      .reduce((sum, item) => sum + item.expanded, 0);

    if (decision.next === null) {
      return {
        outcome: "unproven",
        state, modes, expanded, seed, decision,
      };
    }

    const before = state;
    state = step(state, decision.next);

    modes[decision.mode]++;
    backup = decision.backup;

    onMove?.({ before, after: state, decision, cycle });

    if (state.status === "needs-food") {
      state = spawnFood(state, random);
      backup = null;
    }
  }

  return {
    outcome: state.status === "playing"
      ? "move-limit"
      : state.status,
    state,
    modes,
    expanded,
    seed,
  };
}

// ============================================================
// 6. VÍ DỤ MỒI GẦN NHƯNG CÓ BẪY
// ============================================================

function main() {
  const board = createBoard(6, 6);
  const cycle = createHamiltonianCycle(board);

  const state = createState({
    board,
    snake: [
      [1, 0],
      [1, 1],
      [0, 1],
      [0, 2],
    ].map(([x, y]) => cellAt(board, x, y)),
    food: cellAt(board, 0, 0),
    foodBudget: 12,
  });

  console.log("VÍ DỤ: MỒI GẦN NHƯNG CÓ BẪY\n");
  console.log("H = đầu; số = thân; T = đuôi; M = mồi.\n");
  console.log(formatBoard(state));

  const naive = findFoodPath(state, cycle, {
    safeGoal: false,
  });

  let trapped = state;

  for (const cell of naive.path) {
    trapped = step(trapped, cell);
  }

  console.log(`\nA* chỉ tìm tới mồi: ${naive.path.length} bước.`);
  console.log(
    `Sau khi ăn: ${
      legalMoves(placeFood(trapped, 35)).length
    } nước đi hợp lệ.`
  );

  const safe = findFoodPath(state, cycle);

  const pathText = safe.path.map(cell => {
    const { x, y } = coordinates(board, cell);
    return `(${x},${y})`;
  }).join(" → ");

  console.log(`\nĐường săn có chứng nhận: ${safe.path.length} bước.`);
  console.log(pathText);
  console.log("Phải → Xuống → Trái → Trái → Lên");

  let after = state;

  for (const cell of safe.path) {
    after = step(after, cell);
  }

  console.log(
    "Đúng thứ tự Hamilton sau khi ăn:",
    isHamiltonOrdered(cycle, after.snake)
  );

  console.log("\n" + formatBoard(after));

  const recovery = findRecovery(state, cycle);

  console.log(
    `\nĐường nối về Hamilton: ${recovery.path.length} bước.`
  );

  console.log(
    "Quyết định bình thường:",
    decideMove(state, cycle).mode
  );

  let backup = null;
  let current = state;
  const modes = [];

  for (let i = 0; i < 3; i++) {
    const decision = decideMove(current, cycle, {
      backup,
      maxAstarStates: 0,
    });

    modes.push(decision.mode);
    current = step(current, decision.next);
    backup = decision.backup;
  }

  console.log(
    "Khi tắt ngân sách tìm A*:",
    modes.join(" → ")
  );
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
  main();
}
