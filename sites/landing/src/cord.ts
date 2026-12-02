const HOME_PATH =
  "M277 245 C300 310 174 279 195 342 S316 382 261 427 S114 373 119 433 Q120 458 155 461";

const SEGMENTS = 44;

const SOCKET = { x: 243, y: 616 };

const PLUG_LENGTH = 43;

const CONNECTED_ANGLE = -65;

const connectedRadians = (CONNECTED_ANGLE * Math.PI) / 180;

const DOCK = {
  x: SOCKET.x + Math.sin(connectedRadians) * PLUG_LENGTH,
  y: SOCKET.y - Math.cos(connectedRadians) * PLUG_LENGTH,
};

type Point = { x: number; y: number };

type Particle = Point & { previousX: number; previousY: number; homeX: number; homeY: number };

type Drag = { index: number; pointerId: number; point: Point; offset: Point };

function element<T extends Element>(selector: string) {
  const node = document.querySelector<T>(selector);

  if (!node) {
    throw new Error(`Missing listening scene element: ${selector}`);
  }

  return node;
}

function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function clock(seconds: number) {
  const time = Math.floor(seconds);

  return `${Math.floor(time / 60)}:${String(time % 60).padStart(2, "0")}`;
}

class ListeningScene {
  private readonly scene = element<HTMLDivElement>("#listening-scene");
  private readonly svg = element<SVGSVGElement>("#scene-svg");
  private readonly paths = ["#cord-border", "#cord-ink", "#cord-color", "#cord-hit"].map((id) =>
    element<SVGPathElement>(id),
  );
  private readonly plug = element<SVGGElement>("#plug");
  private readonly audio = element<HTMLAudioElement>("#demo-audio");
  private readonly status = element<HTMLSpanElement>("#scene-status");
  private readonly listen = element<HTMLButtonElement>("#listen-button");
  private readonly unplug = element<HTMLButtonElement>("#unplug-button");
  private readonly time = element<HTMLSpanElement>("#audio-time");
  private readonly reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  private readonly particles: Array<Particle> = [];
  private readonly lengths: Array<number> = [];
  private readonly connectedPoints: Array<Point> = [];
  private drag: Drag | null = null;
  private connected = false;
  private frame = 0;
  private lastTime = 0;
  private awakeUntil = 0;
  private audioRequest = 0;
  private playbackFailed = false;
  private inView = true;

  constructor() {
    this.paths[0].setAttribute("d", HOME_PATH);
    const total = this.paths[0].getTotalLength();
    const dockPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
    dockPath.setAttribute(
      "d",
      `M277 245 C310 320 122 306 150 399 S277 471 230 525 S153 553 ${DOCK.x} ${DOCK.y}`,
    );
    const dockLength = dockPath.getTotalLength();

    for (let i = 0; i <= SEGMENTS; i++) {
      const { x, y } = this.paths[0].getPointAtLength((total * i) / SEGMENTS);
      this.particles.push({ x, y, previousX: x, previousY: y, homeX: x, homeY: y });
      this.connectedPoints.push(dockPath.getPointAtLength((dockLength * i) / SEGMENTS));

      if (i > 0) {
        this.lengths.push(distance(this.particles[i - 1], this.particles[i]));
      }
    }

    this.bindPointerEvents();
    this.bindAudioEvents();
    this.bindVisibility();
    this.render();
  }

  private bindPointerEvents() {
    element<SVGPathElement>("#cord-hit").addEventListener("pointerdown", (event) => {
      this.startDrag(event, false);
    });
    this.plug.addEventListener("pointerdown", (event) => {
      this.startDrag(event, true);
    });
    this.svg.addEventListener("pointermove", (event) => {
      this.moveDrag(event);
    });
    this.svg.addEventListener("pointerup", (event) => {
      this.endDrag(event, true);
    });
    this.svg.addEventListener("pointercancel", (event) => {
      this.endDrag(event, false);
    });
    this.svg.addEventListener("lostpointercapture", (event) => {
      this.endDrag(event, false);
    });
    this.svg.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && this.drag) {
        this.cancelDrag();
      }
    });
  }

  private bindAudioEvents() {
    this.listen.addEventListener("click", () => {
      if (!this.connected) {
        this.connect();
      } else if (this.playbackFailed || this.audio.paused) {
        void this.play();
      } else {
        this.pause();
      }
    });
    this.unplug.addEventListener("click", () => {
      this.disconnect();
    });
    this.audio.addEventListener("playing", () => {
      this.scene.classList.add("is-playing");
      this.status.textContent = "A little sound check. You are connected.";
      this.listen.textContent = "Pause demo";
    });
    this.audio.addEventListener("pause", () => {
      this.scene.classList.remove("is-playing");

      if (!this.connected || this.audio.ended || this.playbackFailed) {
        return;
      }

      this.status.textContent = "Connected. Take your time.";
      this.listen.textContent = "Play demo";
    });
    this.audio.addEventListener("ended", () => {
      this.scene.classList.remove("is-playing");
      this.status.textContent = "That is the sound check. Make the next one yours.";
      this.listen.textContent = "Play again";
    });
    this.audio.addEventListener("error", () => {
      if (this.connected) {
        this.audioError();
      }
    });
    this.audio.addEventListener("timeupdate", () => {
      const duration = Number.isFinite(this.audio.duration) ? this.audio.duration : 15;
      this.time.textContent = `${clock(this.audio.currentTime)} / ${clock(duration)}`;
    });
  }

  private bindVisibility() {
    new IntersectionObserver(([entry]) => {
      this.inView = entry.isIntersecting;

      if (!this.inView) {
        this.stopAnimation();
      } else {
        this.wake();
      }
    }).observe(this.scene);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        this.cancelDrag();
        this.stopAnimation();
        this.pause();
      } else {
        this.wake();
      }
    });
    window.addEventListener("pagehide", () => {
      this.stopAnimation();
      this.pause();
    });
  }

  private localPoint(event: PointerEvent): Point {
    const matrix = this.svg.getScreenCTM();

    if (!matrix) {
      return this.particles[SEGMENTS];
    }

    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());

    return { x: Math.max(20, Math.min(540, point.x)), y: Math.max(240, Math.min(675, point.y)) };
  }

  private nearest(point: Point) {
    let index = 1;
    let closest = Infinity;

    for (let i = 1; i < this.particles.length - 1; i++) {
      const current = distance(point, this.particles[i]);

      if (current < closest) {
        closest = current;
        index = i;
      }
    }

    return index;
  }

  private startDrag(event: PointerEvent, isPlug: boolean) {
    if (event.button !== 0 || this.drag) {
      return;
    }

    event.preventDefault();
    const point = this.localPoint(event);
    const index = isPlug ? SEGMENTS : this.nearest(point);
    const particle = this.particles[index];

    if (isPlug && this.connected) {
      this.disconnect();
    }

    this.drag = {
      index,
      pointerId: event.pointerId,
      point: { x: particle.x, y: particle.y },
      offset: { x: particle.x - point.x, y: particle.y - point.y },
    };
    this.svg.setPointerCapture(event.pointerId);
    this.scene.classList.add("is-dragging");
    this.wake();
  }

  private moveDrag(event: PointerEvent) {
    if (!this.drag || event.pointerId !== this.drag.pointerId) {
      return;
    }

    const point = this.localPoint(event);
    this.drag.point = { x: point.x + this.drag.offset.x, y: point.y + this.drag.offset.y };
    this.scene.classList.toggle(
      "is-near",
      this.drag.index === SEGMENTS && distance(this.drag.point, DOCK) < 65,
    );
    this.wake();
  }

  private endDrag(event: PointerEvent, allowConnect: boolean) {
    if (!this.drag || event.pointerId !== this.drag.pointerId) {
      return;
    }

    const shouldConnect =
      allowConnect && this.drag.index === SEGMENTS && distance(this.drag.point, DOCK) < 65;

    this.cancelDrag();

    if (shouldConnect) {
      this.connect();
    }
  }

  private cancelDrag() {
    const drag = this.drag;
    this.drag = null;

    if (drag && this.svg.hasPointerCapture(drag.pointerId)) {
      this.svg.releasePointerCapture(drag.pointerId);
    }

    this.scene.classList.remove("is-dragging", "is-near");
    this.wake();
  }

  private connect() {
    this.connected = true;
    this.scene.classList.add("is-connected");
    this.unplug.hidden = false;
    this.time.hidden = false;
    this.wake();
    void this.play();
  }

  private disconnect() {
    this.connected = false;
    this.audioRequest++;
    this.audio.pause();
    this.scene.classList.remove("is-connected", "is-playing");
    this.status.textContent = "Drag the plug into the laptop";
    this.listen.textContent = "Or click to connect ↗";
    this.unplug.hidden = true;
    this.time.hidden = true;
    this.wake();
  }

  private async play() {
    const request = ++this.audioRequest;
    this.status.textContent = "Connected. Loading the sound check...";
    this.listen.textContent = "Pause demo";

    try {
      if (this.playbackFailed || this.audio.error) {
        this.audio.load();
      }

      this.playbackFailed = false;
      await this.audio.play();

      if (!this.connected) {
        this.audio.pause();
      }
    } catch {
      if (request === this.audioRequest && this.connected) {
        this.audioError();
      }
    }
  }

  private pause() {
    this.audioRequest++;
    this.audio.pause();
  }

  private audioError() {
    this.playbackFailed = true;
    this.scene.classList.remove("is-playing");
    this.status.textContent = "The audio could not play. Give it another try.";
    this.listen.textContent = "Retry audio";
  }

  private restPoint(index: number): Point {
    const particle = this.particles[index];

    return this.connected ? this.connectedPoints[index] : { x: particle.homeX, y: particle.homeY };
  }

  private pin() {
    const first = this.particles[0];
    first.x = first.homeX;
    first.y = first.homeY;

    if (this.connected) {
      Object.assign(this.particles[SEGMENTS], DOCK);
    }

    if (this.drag) {
      Object.assign(this.particles[this.drag.index], this.drag.point);
    }
  }

  private integrate() {
    for (let i = 1; i <= SEGMENTS; i++) {
      const p = this.particles[i];
      const rest = this.restPoint(i);
      const vx = (p.x - p.previousX) * 0.83;
      const vy = (p.y - p.previousY) * 0.83;
      p.previousX = p.x;
      p.previousY = p.y;
      const spring = this.drag ? 0.006 : 0.025;
      p.x += vx + (rest.x - p.x) * spring;
      p.y += vy + (rest.y - p.y) * spring;
    }
  }

  private constrain() {
    // A soft length constraint lets the cord stretch a little under the pointer.
    for (let pass = 0; pass < 6; pass++) {
      for (let i = 0; i < SEGMENTS; i++) {
        const a = this.particles[i];
        const b = this.particles[i + 1];
        const length = Math.max(0.001, distance(a, b));
        const correction = ((length - this.lengths[i]) / length) * 0.45;
        const dx = (b.x - a.x) * correction;
        const dy = (b.y - a.y) * correction;
        a.x += dx;
        a.y += dy;
        b.x -= dx;
        b.y -= dy;
      }

      this.pin();
    }
  }

  private render() {
    const points = this.particles;
    let path = `M${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;

    for (let i = 1; i < points.length - 1; i++) {
      const p = points[i];
      const next = points[i + 1];
      path += ` Q${p.x.toFixed(2)} ${p.y.toFixed(2)} ${((p.x + next.x) / 2).toFixed(2)} ${((p.y + next.y) / 2).toFixed(2)}`;
    }

    const end = points[SEGMENTS];
    path += ` L${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
    this.paths.forEach((node) => {
      node.setAttribute("d", path);
    });
    const angle = this.connected ? CONNECTED_ANGLE : 0;
    this.plug.setAttribute(
      "transform",
      `translate(${end.x.toFixed(2)} ${end.y.toFixed(2)}) rotate(${angle})`,
    );
  }

  private wake() {
    if (this.reducedMotion.matches && !this.drag) {
      this.stopAnimation();
      this.particles.forEach((particle, index) => {
        const rest = this.restPoint(index);
        particle.x = particle.previousX = rest.x;
        particle.y = particle.previousY = rest.y;
      });
      this.render();

      return;
    }

    this.awakeUntil = performance.now() + (this.reducedMotion.matches ? 200 : 2500);

    if (!this.frame && this.inView && !document.hidden) {
      this.lastTime = 0;
      this.frame = requestAnimationFrame((time) => {
        this.animate(time);
      });
    }
  }

  private stopAnimation() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.lastTime = 0;
  }

  private animate(time: number) {
    const steps = Math.min(
      3,
      Math.max(1, Math.round((time - (this.lastTime || time)) / (1000 / 60))),
    );

    this.lastTime = time;

    for (let step = 0; step < steps; step++) {
      this.integrate();
      this.constrain();
    }

    this.render();

    if (this.drag || time < this.awakeUntil) {
      this.frame = requestAnimationFrame((next) => {
        this.animate(next);
      });
    } else {
      this.frame = 0;
    }
  }
}

export function mountCord() {
  return new ListeningScene();
}
