import {Game} from './game.mjs';
import {move, stateKey} from './engine.mjs';

export function boot() {
  const $ = id => document.getElementById(id);
  const canvas = $('board');
  const ctx = canvas.getContext('2d');

  let game;
  let running = false;
  let wallAnchor = 0;
  let timeAnchor = 0;
  let worker = null;
  let busy = false;
  let lastRequest = '';
  let generation = 0;

  let fault = '';
  let rateStart = 0;
  let rateTick = 0;
  let pending = null;

  const names = {
    ASTAR: 'A* — săn mồi',
    RECOVERY: 'Đường rút — nối về Hamilton',
    HAMILTON: 'Hamilton — sinh tồn'
  };

  function startWorker() {
    worker?.terminate();

    busy = false;
    lastRequest = '';
    pending = null;

    const own = ++generation;

    try {
      worker = new Worker(
        new URL('./worker.mjs', import.meta.url),
        {type: 'module'}
      );

      worker.onmessage = ({data}) => {
        if (own !== generation) return;

        busy = false;

        if (data.epoch !== game.epoch) return;

        if (data.tick > game.tick) {
          pending = data;
        } else {
          game.accept(data);
        }

        render();
      };

      worker.onerror = () => {
        if (own !== generation) return;

        worker.terminate();
        worker = null;
        busy = false;

        fault =
          'Không nạp được bộ tìm đường. Rắn đang dùng Hamilton dự phòng. Tải lại trang để thử lại.';
      };
    } catch {
      worker = null;

      fault =
        'Trình duyệt không hỗ trợ Worker. Rắn đang dùng Hamilton dự phòng.';
    }
  }

  function sync(now) {
    if (!running) return;

    const answer = game.advanceTo(
      timeAnchor + now - wallAnchor,
      {maxTicks: 5}
    );

    if (answer.overrun) {
      running = false;

      fault =
        'Trình duyệt trễ quá 5 nhịp. Game đã tạm dừng; bấm Chạy AI để tiếp tục.';
    }

    if (game.state.status !== 'playing') {
      running = false;
    }
  }

  function pause(now = performance.now()) {
    sync(now);
    running = false;
  }

  function reset(short = false) {
    pause();

    try {
      if (short) $('ttl').value = 2;

      const size = Number($('size').value);
      const directions = Number($('directions').value);
      const text = $('seed').value.trim();

      if (
        text !== '' &&
        (
          !Number.isInteger(Number(text)) ||
          Number(text) < 0 ||
          Number(text) > 4294967295
        )
      ) {
        throw Error(
          'Seed phải là số nguyên 0–4294967295, hoặc để trống.'
        );
      }

      const seed = text === ''
        ? crypto.getRandomValues(new Uint32Array(1))[0]
        : Number(text);

      game = new Game({
        size,
        directions,
        seed,
        ttl: Number($('ttl').value),
        speed: Number($('speed').value)
      });

      fault = '';
      running = false;
      rateStart = 0;
      rateTick = 0;

      startWorker();
      request();
      render();
    } catch (error) {
      fault = error.message;
      render();
    }
  }

  function request() {
    if (
      !worker ||
      busy ||
      !game ||
      game.state.status !== 'playing' ||
      game.hunt.length
    ) {
      return;
    }

    let snapshot = game.snapshot();
    const budget = Math.min(30, game.dt * .4);

    // Nếu tick sắp tới, tìm từ trạng thái kế tiếp đã dự đoán.
    if (
      running &&
      game.nextTick - game.time < budget + 8
    ) {
      const choice = game.choice();

      if (choice.next === null) return;

      const state = move(game.state, choice.next);

      if (
        state.food === null ||
        state.status !== 'playing'
      ) {
        return;
      }

      snapshot = {
        ...snapshot,
        state,
        tick: game.tick + 1,
        key: stateKey(state),
        maxMoves: game.maxMoves(game.nextTick + game.dt),
        preferred: choice.cycle
      };
    }

    const key = `${snapshot.epoch}:${snapshot.tick}`;

    if (key === lastRequest) return;

    lastRequest = key;
    busy = true;

    worker.postMessage({
      request: snapshot,
      limits: {
        maxMs: running ? budget : 80,
        maxStates: running ? 14000 : 35000
      }
    });
  }

  function point(cell) {
    const n = game.state.board.width;
    const u = 900 / n;

    return [
      (cell % n + .5) * u,
      (Math.floor(cell / n) + .5) * u
    ];
  }

  function draw() {
    const s = game.state;
    const n = s.board.width;
    const u = 900 / n;

    ctx.fillStyle = '#101d18';
    ctx.fillRect(0, 0, 900, 900);

    ctx.strokeStyle = '#21362b';
    ctx.lineWidth = 1;

    for (let i = 0; i <= n; i++) {
      ctx.beginPath();
      ctx.moveTo(i * u, 0);
      ctx.lineTo(i * u, 900);
      ctx.moveTo(0, i * u);
      ctx.lineTo(900, i * u);
      ctx.stroke();
    }

    const path = $('route').checked ? game.preview() : [];

    if (path.length > 1) {
      ctx.beginPath();

      path.forEach((c, i) => {
        const [x, y] = point(c);

        if (i) {
          ctx.lineTo(x, y);
        } else {
          ctx.moveTo(x, y);
        }
      });

      ctx.strokeStyle = '#59dacf';
      ctx.lineWidth = Math.max(3, u * .045);
      ctx.setLineDash([u * .13, u * .1]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    [...s.snake].reverse().forEach((c, i) => {
      const gap = u * .09;

      ctx.fillStyle =
        `hsl(${103 - i / s.snake.length * 16} 66% ${34 + i / s.snake.length * 28}%)`;

      ctx.beginPath();

      ctx.roundRect(
        c % n * u + gap,
        Math.floor(c / n) * u + gap,
        u - 2 * gap,
        u - 2 * gap,
        u * .2
      );

      ctx.fill();
    });

    const [hx, hy] = point(s.snake[0]);
    const [nx, ny] = point(s.snake[1] ?? s.snake[0]);
    const angle = Math.atan2(hy - ny, hx - nx);
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);

    ctx.fillStyle = '#142a1c';

    for (const side of [-1, 1]) {
      ctx.beginPath();

      ctx.arc(
        hx + dx * u * .16 - dy * side * u * .15,
        hy + dy * u * .16 + dx * side * u * .15,
        u * .05,
        0,
        Math.PI * 2
      );

      ctx.fill();
    }

    if (s.food !== null) {
      const [x, y] = point(s.food);

      const seconds = Math.max(
        0,
        game.deadline - game.time
      ) / 1000;

      ctx.fillStyle = '#ff8a70';
      ctx.beginPath();
      ctx.arc(x, y, u * .32, 0, 2 * Math.PI);
      ctx.fill();

      ctx.strokeStyle = '#ffd3a1';
      ctx.lineWidth = Math.max(2, u * .04);
      ctx.beginPath();

      ctx.arc(
        x,
        y,
        u * .39,
        -Math.PI / 2,
        -Math.PI / 2 + 2 * Math.PI * seconds * 1000 / game.ttl
      );

      ctx.stroke();

      ctx.fillStyle = '#172b25';
      ctx.font = `650 ${u * .24}px system-ui`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(seconds.toFixed(1), x, y);
    }

    if (path.length > 1) {
      const [a, b] = path.slice(0, 2).map(point);
      const a0 = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const x = a[0] + (b[0] - a[0]) * .65;
      const y = a[1] + (b[1] - a[1]) * .65;
      const r = u * .12;

      ctx.fillStyle = '#59dacf';
      ctx.beginPath();
      ctx.moveTo(x, y);

      ctx.lineTo(
        x - r * Math.cos(a0 - .55),
        y - r * Math.sin(a0 - .55)
      );

      ctx.lineTo(
        x - r * Math.cos(a0 + .55),
        y - r * Math.sin(a0 + .55)
      );

      ctx.closePath();
      ctx.fill();
    }
  }

  function render() {
    if (!game) {
      $('notice').textContent = fault;
      return;
    }

    draw();

    const s = game.state;

    const seconds = Math.max(
      0,
      game.deadline - game.time
    ) / 1000;

    $('left').textContent = s.status === 'won'
      ? '—'
      : seconds.toFixed(1);

    $('timebar').max = game.ttl;
    $('timebar').value = seconds * 1000;

    $('length').textContent =
      `${s.snake.length} / ${s.board.size}`;

    $('moves').textContent = game.tick;
    $('eaten').textContent = s.eaten;
    $('missed').textContent = game.missed;

    for (const [id, key] of [
      ['astar', 'ASTAR'],
      ['recovery', 'RECOVERY'],
      ['hamilton', 'HAMILTON']
    ]) {
      $(id).textContent = game.counts[key];
    }

    $('mode').textContent = game.hunt.length
      ? game.optimal
        ? 'A* — đường ngắn nhất'
        : 'A* — ưu tiên đường rút'
      : game.mode === 'HAMILTON' && game.shortcut
        ? 'Hamilton — đi tắt an toàn'
        : names[game.escape.length ? 'RECOVERY' : game.mode];

    $('decision').textContent = game.hunt.length
      ? `${game.hunt.length} bước tới mồi · ${Math.max(
          0,
          (
            (game.nextTick - game.time) +
            (game.hunt.length - 1) * game.dt
          ) / 1000
        ).toFixed(1)} giây để tới.`
      : game.reason;

    const terminal = s.status !== 'playing';

    $('play').disabled = terminal;
    $('step').disabled = running || terminal;
    $('play').textContent = running ? 'Tạm dừng' : 'Chạy AI';

    $('stateBadge').textContent = terminal
      ? s.status === 'won'
        ? 'Đã lấp kín bàn'
        : 'Kết thúc'
      : running
        ? 'AI đang chạy'
        : 'Đã tạm dừng';

    $('overlay').hidden = !terminal;

    if (terminal) {
      $('result').textContent = s.status === 'won'
        ? 'Đã lấp kín map!'
        : 'Rắn bị kẹt';

      $('resultDetail').textContent =
        `${s.snake.length}/${s.board.size} ô · ${game.tick} bước · ${game.missed} mồi hết giờ`;
    }

    $('actualSpeed').textContent =
      running && game.time - rateStart >= 1000
        ? (
            (game.tick - rateTick) * 1000 /
            (game.time - rateStart)
          ).toFixed(1)
        : '—';

    $('speedValue').textContent = game.pendingSpeed
      ? `${(1000 / game.dt).toFixed(0)} → ${game.pendingSpeed}`
      : (1000 / game.dt).toFixed(0);

    $('notice').textContent = fault ||
      `Seed ván này: ${game.seed}. ${
        game.pendingSpeed
          ? 'Tốc độ mới áp dụng khi rắn hoàn tất đường rút hiện tại.'
          : busy
            ? 'Bộ tìm đường đang tính ở Worker.'
            : game.preview().length
              ? 'Nét đứt xanh là đường ngắn nhất đã được xác nhận.'
              : game.reason
      }`;
  }

  function frame(now) {
    try {
      sync(now);

      if (pending && pending.tick <= game.tick) {
        game.accept(pending);
        pending = null;
      }

      request();
      render();
    } catch (error) {
      running = false;
      fault = error.message;
      render();
    }

    requestAnimationFrame(frame);
  }

  $('play').onclick = () => {
    const now = performance.now();

    if (running) {
      pause(now);
    } else if (game.state.status === 'playing') {
      running = true;
      wallAnchor = now;
      timeAnchor = game.time;
      rateStart = game.time;
      rateTick = game.tick;
      fault = '';
    }

    render();
  };

  $('step').onclick = () => {
    if (!running && game.state.status === 'playing') {
      game.advanceTo(game.nextTick);

      if (pending && pending.tick <= game.tick) {
        game.accept(pending);
        pending = null;
      }

      request();
      render();
    }
  };

  $('reset').onclick = () => reset();
  $('short').onclick = () => reset(true);

  $('size').onchange = () => {
    if (Number($('size').value) % 2) {
      $('directions').value = '8';
    }
  };

  $('directions').onchange = () => {
    if (
      Number($('size').value) % 2 &&
      $('directions').value === '4'
    ) {
      $('directions').value = '8';

      $('rules').textContent =
        'Map 15 × 15 cần 8 hướng để dùng vòng Hamilton.';
    }
  };

  $('speed').oninput = () => {
    const now = performance.now();

    sync(now);
    game.setSpeed(Number($('speed').value));

    wallAnchor = now;
    timeAnchor = game.time;
    rateStart = game.time;
    rateTick = game.tick;

    $('speedValue').textContent = $('speed').value;
    lastRequest = '';
    pending = null;

    render();
  };

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      pause();
      render();
    }
  });

  reset();
  requestAnimationFrame(frame);

  return {
    get game() {
      return game;
    },

    get running() {
      return running;
    }
  };
}

if (typeof document !== 'undefined') {
  boot();
}