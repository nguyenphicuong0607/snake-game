import {
  legalMoves,
  move,
  distance,
  bodyKey,
  ordered,
  successor
} from './engine.mjs';

import {compatible, cycles} from './cycles.mjs';

class Heap {
  a = [];

  less(a, b) {
    return a.f < b.f || (
      a.f === b.f && (
        a.h < b.h ||
        (a.h === b.h && a.id < b.id)
      )
    );
  }

  push(n) {
    const a = this.a;
    a.push(n);

    let i = a.length - 1;

    while (i) {
      const p = (i - 1) >> 1;

      if (!this.less(a[i], a[p])) break;

      [a[i], a[p]] = [a[p], a[i]];
      i = p;
    }
  }

  pop() {
    const a = this.a;
    const n = a[0];
    const last = a.pop();

    if (a.length) {
      a[0] = last;
      let i = 0;

      for (;;) {
        let j = i;

        for (const c of [2 * i + 1, 2 * i + 2]) {
          if (c < a.length && this.less(a[c], a[j])) {
            j = c;
          }
        }

        if (j === i) break;

        [a[i], a[j]] = [a[j], a[i]];
        i = j;
      }
    }

    return n;
  }
}

const unwind = n => {
  const path = [];

  while (n.parent) {
    path.push(n.cell);
    n = n.parent;
  }

  return path.reverse();
};

// A* xét cả thân rắn đang dịch chuyển.
// Không ép từng bước phải giữ thứ tự Hamilton.
export function shortest(
  s,
  maxMoves,
  {
    maxStates = 18000,
    maxMs = 35,
    accept = () => true
  } = {}
) {
  const start = performance.now();
  const heap = new Heap();
  const best = new Map([[bodyKey(s), 0]]);

  let expanded = 0;
  let id = 0;
  let minimum = null;
  let rejected = 0;

  const h = distance(s.board, s.snake[0], s.food);

  const result = (status, extra = {}) => ({
    status,
    expanded,
    minimum,
    rejected,
    ms: performance.now() - start,
    ...extra
  });

  if (h > maxMoves) return result('deadline');

  heap.push({
    s,
    g: 0,
    h,
    f: h,
    id: id++,
    parent: null
  });

  while (heap.a.length) {
    if (
      expanded >= maxStates ||
      performance.now() - start >= maxMs
    ) {
      return result('limit');
    }

    const n = heap.pop();

    if (best.get(bodyKey(n.s)) !== n.g) continue;

    if (n.s.food === null) {
      minimum ??= n.g;

      const safety = accept(
        n.s,
        Math.max(0, maxMs - (performance.now() - start))
      );

      if (safety) {
        return result('found', {
          path: unwind(n),
          end: n.s,
          safety,
          optimal: n.g === minimum
        });
      }

      rejected++;
      continue;
    }

    expanded++;

    for (const cell of legalMoves(n.s)) {
      const g = n.g + 1;
      const h = distance(s.board, cell, s.food);

      if (g + h > maxMoves) continue;

      const next = move(n.s, cell);
      const key = bodyKey(next);

      if (best.has(key) && best.get(key) <= g) continue;

      best.set(key, g);

      heap.push({
        s: next,
        g,
        h,
        f: g + h,
        id: id++,
        parent: n,
        cell
      });
    }
  }

  return result('exhausted');
}

// Tìm cầu nối về vòng Hamilton.
// Giả định không tăng chiều dài sẽ được robustBridge kiểm tra thêm.
export function recovery(
  s,
  {
    maxStates = 1500,
    maxDepth = Math.min(s.snake.length + 2, 24),
    maxMs = 10,
    preferred = null
  } = {}
) {
  const start = performance.now();
  const found = compatible(s, preferred);

  if (found) {
    return {
      kind: 'hamilton',
      cycle: found,
      path: []
    };
  }

  for (const c of cycles(s.board)) {
    if (performance.now() - start >= maxMs) return null;

    let next = {...s, food: null};
    const path = [];

    for (let i = 0; i < s.snake.length; i++) {
      const cell = successor(c, next.snake[0]);

      if (!legalMoves(next).includes(cell)) break;

      path.push(cell);
      next = move(next, cell);

      if (ordered(c, next.snake)) {
        return {
          kind: 'recovery',
          cycle: c,
          path
        };
      }
    }
  }

  const root = {
    s: {...s, food: null},
    parent: null,
    g: 0
  };

  const queue = [root];
  const seen = new Set([bodyKey(s)]);

  for (let i = 0; i < queue.length && i < maxStates; i++) {
    if (performance.now() - start >= maxMs) return null;

    const n = queue[i];

    if (n.g >= maxDepth) continue;

    for (const cell of legalMoves(n.s)) {
      const next = move(n.s, cell);
      const key = bodyKey(next);

      if (seen.has(key)) continue;

      seen.add(key);

      const child = {
        s: next,
        parent: n,
        cell,
        g: n.g + 1
      };

      const c = compatible(next, preferred);

      if (c) {
        return {
          kind: 'recovery',
          cycle: c,
          path: unwind(child)
        };
      }

      queue.push(child);
    }
  }

  return null;
}

// Tìm đường từ đầu tới đuôi trên trạng thái hiện tại.
export function tailPath(s) {
  const b = s.board;
  const target = s.snake.at(-1);
  const blocked = new Set(s.snake.slice(1, -1));
  const queue = [s.snake[0]];
  const parent = new Map([[s.snake[0], null]]);

  for (let i = 0; i < queue.length; i++) {
    for (const c of b.adj[queue[i]]) {
      if (
        blocked.has(c) ||
        parent.has(c) ||
        c === s.food
      ) {
        continue;
      }

      parent.set(c, queue[i]);

      if (c === target) {
        const path = [];
        let p = c;

        while (parent.get(p) !== null) {
          path.push(p);
          p = parent.get(p);
        }

        return path.reverse();
      }

      queue.push(c);
    }
  }

  return null;
}

// Chỉ dùng khi strict=false.
// Giao diện mặc định sử dụng strict=true.
export function escape(
  s,
  {maxStates = 600, maxMs = 5} = {}
) {
  const start = performance.now();

  const q = [{
    s: {...s, food: null},
    parent: null,
    g: 0
  }];

  const seen = new Set([bodyKey(s)]);

  for (let i = 0; i < q.length && i < maxStates; i++) {
    if (performance.now() - start >= maxMs) return null;

    const n = q[i];
    const tail = tailPath(n.s);

    if (tail) {
      const blocked = new Set(n.s.snake.slice(1, -1));
      const free = [n.s.snake[0]];
      const reach = new Set(free);

      for (let j = 0; j < free.length; j++) {
        for (const c of s.board.adj[free[j]]) {
          if (!blocked.has(c) && !reach.has(c)) {
            reach.add(c);
            free.push(c);
          }
        }
      }

      if (free.length === s.board.size - s.snake.length + 2) {
        return {
          kind: 'tail',
          path: unwind(n),
          cycle: null
        };
      }
    }

    if (n.g >= Math.min(s.snake.length, 10)) continue;

    for (const cell of legalMoves(n.s)) {
      const after = move(n.s, cell);
      const key = bodyKey(after);

      if (seen.has(key)) continue;

      seen.add(key);

      q.push({
        s: after,
        parent: n,
        cell,
        g: n.g + 1
      });
    }
  }

  return null;
}

// Kiểm tra khả năng tăng hoặc không tăng chiều dài trên cầu nối.
export function robustBridge(s, bridge) {
  if (!bridge?.cycle) return false;

  // Loại nhanh nếu nhánh ăn ở mọi ô mới không sống được.
  let greedy = {...s, food: null};
  let greedyHead = s.snake[0];
  let greedySafe = false;

  for (let i = 0; i < bridge.path.length + s.board.size; i++) {
    if (
      greedy.status === 'won' ||
      ordered(bridge.cycle, greedy.snake)
    ) {
      greedySafe = true;
      break;
    }

    const cell = i < bridge.path.length
      ? bridge.path[i]
      : successor(bridge.cycle, greedyHead);

    greedyHead = cell;

    const before = {
      ...greedy,
      food: greedy.snake.includes(cell) ? null : cell
    };

    if (!legalMoves(before).includes(cell)) return false;

    greedy = move(before, cell);
  }

  if (
    !greedySafe &&
    greedy.status !== 'won' &&
    !ordered(bridge.cycle, greedy.snake)
  ) {
    return false;
  }

  let active = [{...s, food: null}];
  let head = s.snake[0];

  for (let i = 0; i < bridge.path.length + s.board.size; i++) {
    const cell = i < bridge.path.length
      ? bridge.path[i]
      : successor(bridge.cycle, head);

    const next = new Map();
    head = cell;

    for (const state of active) {
      if (
        state.status === 'won' ||
        ordered(bridge.cycle, state.snake)
      ) {
        continue;
      }

      const occupied = state.snake.includes(cell);
      const tail = cell === state.snake.at(-1);

      if (occupied && !tail) return false;

      const empty = state.board.size - state.snake.length;

      const foods = occupied
        ? [null]
        : empty === 1
          ? [cell]
          : [null, cell];

      for (const food of foods) {
        const before = {...state, food};

        if (!legalMoves(before).includes(cell)) return false;

        const after = move(before, cell);

        if (
          after.status !== 'won' &&
          !ordered(bridge.cycle, after.snake)
        ) {
          next.set(after.snake.length, after);
        }
      }
    }

    if (!next.size) return true;

    active = [...next.values()];
  }

  return false;
}

// Tìm đường ăn có đường rút và còn đủ thời gian tới mồi.
export function plan(
  s,
  maxMoves,
  {
    maxStates = 18000,
    maxMs = 35,
    preferred = null,
    allowRecovery = true,
    strict = true
  } = {}
) {
  cycles(s.board);

  if (s.food === null) return {status: 'no-food'};

  const answer = shortest(s, maxMoves, {
    maxStates,
    maxMs,

    accept: (end, left) => {
      if (end.status === 'won') {
        return {
          kind: 'win',
          path: [],
          cycle: null
        };
      }

      const c = compatible(end, preferred);

      if (c) {
        return {
          kind: 'hamilton',
          cycle: c,
          path: []
        };
      }

      if (!allowRecovery) return null;

      const bridge = recovery(end, {
        maxMs: Math.min(strict ? 0.12 : 3, left / 4),
        maxStates: strict ? 0 : 100,
        preferred
      });

      if (bridge) {
        if (!strict || robustBridge(end, bridge)) {
          return bridge;
        }
      }

      return strict
        ? null
        : escape(end, {maxMs: Math.min(5, left / 2)});
    }
  });

  if (answer.status === 'found') {
    answer.mode = 'ASTAR';

    answer.reason = answer.optimal
      ? 'Đường ngắn nhất, có đường rút sau khi ăn.'
      : 'Đường ngắn hơn bị loại vì chưa xác nhận được đường rút.';
  } else {
    answer.reason =
      answer.minimum !== null &&
      answer.minimum !== undefined
        ? `Đường ngắn nhất là ${answer.minimum} bước, nhưng chưa xác nhận được đường rút; đang giữ đường sinh tồn.`
        : {
            deadline: 'Không đủ thời gian tới mồi, kể cả khi đường trống.',
            limit: 'Đang tìm trong giới hạn thời gian; chưa kết luận không có đường.',
            exhausted: 'Chưa tìm được đường ăn có đường rút.'
          }[answer.status];
  }

  delete answer.end;

  return answer;
}

// Dự phòng giữ một vòng Hamilton cố định.
// Đi tắt chỉ khi giữ thứ tự thân và không nhảy qua mồi trên vòng.
export function fallback(
  s,
  preferred = null,
  escape = [],
  forceCycle = false
) {
  if (escape.length && legalMoves(s).includes(escape[0])) {
    return {
      next: escape[0],
      mode: 'RECOVERY',
      cycle: preferred
    };
  }

  const c = compatible(s, preferred);

  if (c) {
    const normal = successor(c, s.snake[0]);

    if (!forceCycle && s.food !== null) {
      const n = s.board.size;
      const rank = c.rank[s.snake[0]];
      const untilFood = (c.rank[s.food] - rank + n) % n;

      const options = legalMoves(s)
        .map(cell => ({
          cell,
          delta: (c.rank[cell] - rank + n) % n
        }))
        .filter(({cell, delta}) =>
          delta > 0 &&
          delta <= untilFood &&
          (
            move(s, cell).status === 'won' ||
            ordered(c, move(s, cell).snake)
          )
        )
        .sort((a, b) =>
          distance(s.board, a.cell, s.food) -
          distance(s.board, b.cell, s.food) ||
          b.delta - a.delta
        );

      if (options.length) {
        return {
          next: options[0].cell,
          mode: 'HAMILTON',
          cycle: c,
          shortcut: options[0].cell !== normal
        };
      }
    }

    return {
      next: normal,
      mode: 'HAMILTON',
      cycle: c
    };
  }

  const path = tailPath(s);

  if (path?.length) {
    return {
      next: path[0],
      mode: 'RECOVERY',
      cycle: null
    };
  }

  const options = legalMoves(s)
    .map(next => {
      const after = move(s, next);
      const blocked = new Set(after.snake.slice(1));
      const q = [next];
      const seen = new Set(q);

      for (let i = 0; i < q.length; i++) {
        for (const cell of s.board.adj[q[i]]) {
          if (!blocked.has(cell) && !seen.has(cell)) {
            seen.add(cell);
            q.push(cell);
          }
        }
      }

      return {next, area: q.length};
    })
    .sort((a, b) =>
      b.area - a.area ||
      distance(s.board, a.next, s.food ?? a.next) -
      distance(s.board, b.next, s.food ?? b.next)
    );

  return {
    next: options[0]?.next ?? null,
    mode: 'RECOVERY',
    cycle: null
  };
}