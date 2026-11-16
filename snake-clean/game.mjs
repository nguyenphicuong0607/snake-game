import * as e from './engine.mjs';
import {compatible} from './cycles.mjs';
import {fallback, plan, recovery} from './planner.mjs';

// Quản lý trạng thái, đồng hồ và quyết định di chuyển.
export class Game {
  constructor({
    size = 10,
    directions = 4,
    seed = 42,
    ttl = 6,
    speed = 10,
    strict = true
  } = {}) {
    if (
      !Number.isInteger(seed) ||
      seed < 0 ||
      seed > 4294967295
    ) {
      throw Error('Seed phải là số nguyên 0–4294967295.');
    }

    if (
      !Number.isFinite(ttl) ||
      ttl < .5 ||
      ttl > 120 ||
      !Number.isFinite(speed) ||
      speed < 1 ||
      speed > 30
    ) {
      throw Error(
        'Thời hạn 0.5–120 giây; tốc độ 1–30 bước/giây.'
      );
    }

    this.seed = seed;
    this.random = e.seededRandom(seed);
    this.ttl = ttl * 1000;
    this.dt = 1000 / speed;
    this.strict = strict;

    this.state = e.initialState(e.board(size, directions));
    this.cycle = compatible(this.state);

    this.time = 0;
    this.nextTick = this.dt;
    this.deadline = this.ttl;
    this.tick = 0;
    this.epoch = 1;

    this.missed = 0;
    this.counts = {
      ASTAR: 0,
      RECOVERY: 0,
      HAMILTON: 0
    };

    this.mode = 'HAMILTON';
    this.hunt = [];
    this.escape = [];
    this.escapeCycle = null;
    this.optimal = false;

    this.seen = new Map();
    this.lockUntil = 0;
    this.reason = 'Đang chuẩn bị tìm đường.';

    this.spawn();
  }

  spawn(expired = false) {
    const old = this.state.food;

    this.state = e.spawnFood(this.state, this.random);

    // Khi hết hạn, tránh sinh lại đúng ô mồi cũ nếu còn lựa chọn.
    if (
      expired &&
      this.state.food === old &&
      this.state.board.size - this.state.snake.length > 1
    ) {
      const free = this.state.board.adj
        .map((_, i) => i)
        .filter(c =>
          c !== old && !this.state.snake.includes(c)
        );

      this.state = {
        ...this.state,
        food: free[Math.floor(this.random() * free.length)]
      };
    }

    this.deadline = this.time + this.ttl;
    this.epoch++;

    if (expired) {
      this.missed++;
      this.invalidateHunt();
      this.reason = 'Mồi hết giờ; đang tìm tới mồi mới.';
    }

    this.repairEscape();
  }

  invalidateHunt() {
    this.escape = [...this.hunt, ...this.escape];
    this.hunt = [];
    this.optimal = false;
  }

  // Kiểm tra lại đường rút khi vị trí mồi thay đổi.
  repairEscape() {
    if (!this.escape.length) return;

    let s = this.state;
    const path = [];

    try {
      for (const cell of this.escape) {
        if (s.status === 'won') break;

        s = e.move(s, cell);
        path.push(cell);
      }

      if (this.escapeCycle) {
        for (
          let i = 0;
          s.status !== 'won' &&
          !e.ordered(this.escapeCycle, s.snake) &&
          i < s.board.size;
          i++
        ) {
          const cell = e.successor(
            this.escapeCycle,
            s.snake[0]
          );

          s = e.move(s, cell);
          path.push(cell);
        }

        if (
          s.status !== 'won' &&
          !e.ordered(this.escapeCycle, s.snake)
        ) {
          throw Error('Recovery no longer fits.');
        }
      }

      this.escape = path;
    } catch {
      this.escape = [];
      this.escapeCycle = null;
    }
  }

  maxMoves(firstAt = this.nextTick) {
    return Math.max(
      0,
      Math.ceil((this.deadline - firstAt - 1e-7) / this.dt)
    );
  }

  snapshot() {
    return {
      state: this.state,
      epoch: this.epoch,
      tick: this.tick,
      key: e.stateKey(this.state),
      maxMoves: this.maxMoves(),
      preferred: this.cycle,
      strict: this.strict
    };
  }

  accept(answer) {
    // Loại kết quả được tính từ trạng thái hoặc mồi đã cũ.
    if (
      answer.epoch !== this.epoch ||
      answer.tick !== this.tick ||
      answer.key !== e.stateKey(this.state) ||
      this.state.status !== 'playing'
    ) {
      return false;
    }

    this.reason = answer.reason ?? this.reason;

    if (answer.recovery?.path?.length && !this.hunt.length) {
      this.escape = [...answer.recovery.path];
      this.escapeCycle = answer.recovery.cycle;
      this.repairEscape();
    }

    if (
      answer.status !== 'found' ||
      !answer.path?.length ||
      answer.path.length > this.maxMoves()
    ) {
      return false;
    }

    if (this.tick < this.lockUntil && !answer.optimal) {
      return false;
    }

    let s = this.state;

    try {
      for (const cell of answer.path) {
        s = e.move(s, cell);
      }
    } catch {
      return false;
    }

    if (s.food !== null) return false;

    this.hunt = [...answer.path];
    this.optimal = Boolean(answer.optimal);
    this.escape = [...(answer.safety?.path ?? [])];
    this.escapeCycle = answer.safety?.cycle ?? null;
    this.lockUntil = 0;

    return true;
  }

  // Chỉ trả tuyến để vẽ khi đã chứng minh được độ dài tối thiểu.
  preview() {
    return (
      this.optimal &&
      this.hunt.length &&
      this.hunt.at(-1) === this.state.food
    )
      ? [this.state.snake[0], ...this.hunt]
      : [];
  }

  choice() {
    if (
      this.hunt.length &&
      e.legalMoves(this.state).includes(this.hunt[0])
    ) {
      return {
        next: this.hunt[0],
        mode: 'ASTAR',
        cycle: this.cycle
      };
    }

    if (
      this.tick < this.lockUntil &&
      this.cycle &&
      e.ordered(this.cycle, this.state.snake)
    ) {
      return fallback(this.state, this.cycle, [], true);
    }

    return fallback(this.state, this.cycle, this.escape);
  }

  step() {
    if (this.state.status !== 'playing') return;

    const choice = this.choice();

    if (choice.next === null) {
      this.state = {...this.state, status: 'lost'};
      this.reason = 'Không còn nước đi hợp lệ.';
      return;
    }

    const oldEaten = this.state.eaten;

    this.state = e.move(this.state, choice.next);
    this.cycle = choice.cycle;
    this.mode = choice.mode;
    this.shortcut = Boolean(choice.shortcut);
    this.counts[choice.mode]++;
    this.tick++;

    if (choice.mode === 'ASTAR') {
      this.hunt.shift();
    } else if (this.escape[0] === choice.next) {
      this.escape.shift();
    }

    if (
      !this.hunt.length &&
      this.escapeCycle &&
      e.ordered(this.escapeCycle, this.state.snake)
    ) {
      this.cycle = this.escapeCycle;
      this.escapeCycle = null;
      this.escape = [];
    }

    if (this.state.status === 'won') {
      this.hunt = [];
      this.escape = [];
      this.optimal = false;
      return;
    }

    if (this.state.eaten > oldEaten) {
      this.hunt = [];
      this.optimal = false;
      this.seen.clear();
      this.lockUntil = 0;
      this.spawn();
    } else {
      const key = e.bodyKey(this.state);
      const previous = this.seen.get(key);

      // Không ngắt một tuyến A* hợp lệ chỉ vì đi qua trạng thái cũ.
      if (
        choice.mode !== 'ASTAR' &&
        previous !== undefined &&
        this.tick - previous < this.state.board.size
      ) {
        const c = compatible(this.state, this.cycle);

        if (c) {
          this.cycle = c;
          this.hunt = [];
          this.escape = [];
          this.optimal = false;
          this.lockUntil = this.tick + this.state.board.size;
          this.reason =
            'Thoát vòng lặp bằng một vòng Hamilton cố định.';
        }
      }

      this.seen.set(key, this.tick);

      if (this.seen.size > this.state.board.size * 3) {
        this.seen.delete(this.seen.keys().next().value);
      }
    }

    if (
      this.pendingSpeed &&
      compatible(this.state, this.cycle)
    ) {
      this.setSpeed(this.pendingSpeed);
    }
  }

  // Nếu hết hạn trùng tick, mồi cũ biến mất trước khi rắn đi.
  advanceTo(target, {maxTicks = Infinity} = {}) {
    let ticks = 0;

    while (this.state.status === 'playing') {
      const at = Math.min(this.deadline, this.nextTick);

      if (at > target + 1e-7) break;

      if (
        this.nextTick <= this.deadline &&
        ticks >= maxTicks
      ) {
        return {overrun: true, ticks};
      }

      this.time = at;

      if (this.deadline <= this.nextTick) {
        this.spawn(true);
      } else {
        this.step();
        this.nextTick = this.time + this.dt;
        ticks++;
      }
    }

    this.time = target;

    return {overrun: false, ticks};
  }

  setSpeed(speed) {
    if (!Number.isFinite(speed) || speed < 1 || speed > 30) {
      throw Error('Tốc độ không hợp lệ.');
    }

    const c = compatible(this.state, this.cycle);

    // Chờ tới trạng thái an toàn nếu đang ở giữa cầu nối.
    if (!c && this.state.status === 'playing') {
      this.pendingSpeed = speed;
      return false;
    }

    this.pendingSpeed = null;
    this.cycle = c;
    this.dt = 1000 / speed;
    this.nextTick = this.time + this.dt;
    this.epoch++;

    this.hunt = [];
    this.escape = [];
    this.escapeCycle = null;
    this.optimal = false;

    return true;
  }
}

// Hàm được Worker gọi để tính kế hoạch cho một snapshot.
export function solve(
  request,
  {maxMs = 30, maxStates = 14000} = {}
) {
  const result = plan(request.state, request.maxMoves, {
    preferred: request.preferred,
    strict: request.strict,
    maxMs,
    maxStates
  });

  if (
    result.status !== 'found' &&
    !compatible(request.state, request.preferred)
  ) {
    result.recovery = recovery(request.state, {
      preferred: request.preferred,
      maxMs: 5
    });
  }

  return {
    ...result,
    epoch: request.epoch,
    tick: request.tick,
    key: request.key
  };
}