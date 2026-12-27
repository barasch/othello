import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { legalMoves } from "../site/js/rules.js";
import { DEFAULT_STATE } from "../site/js/storage.js";

export async function setupUi({
  state = {},
  autoMove = true,
  autoAnalyze = false,
  failWorkers = 0,
} = {}) {
  const dom = new JSDOM(await readFile(new URL("../site/index.html", import.meta.url), "utf8"), {
    url: "https://example.test/",
  });
  const { window } = dom;
  Object.assign(globalThis, {
    window,
    document: window.document,
    localStorage: window.localStorage,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    requestAnimationFrame: (fn) => fn(),
  });

  let now = 0;
  let serial = 0;
  let workers = 0;
  let remainingFailures = failWorkers;
  const timers = new Map();
  const requests = [];
  const savedTimeout = globalThis.setTimeout;
  const savedClear = globalThis.clearTimeout;
  const savedCrypto = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  const savedRandom = Math.random;
  const savedPerformance = globalThis.performance;
  const savedFetch = globalThis.fetch;
  const savedWorker = globalThis.Worker;
  let seed = 20260917;

  Object.defineProperty(globalThis, "crypto", {
    configurable: true,
    value: { getRandomValues: (buffer) => buffer.fill(0) },
  });
  Math.random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  globalThis.setTimeout = (fn, delay) => {
    timers.set(++serial, { fn, at: now + delay });
    return serial;
  };
  globalThis.clearTimeout = (id) => timers.delete(id);
  Object.defineProperty(globalThis, "performance", { configurable: true, value: { now: () => now } });

  globalThis.Worker = class {
    constructor() {
      workers += 1;
      this.handlers = {};
      this.stopped = false;
      this.shouldFail = remainingFailures > 0;
      if (this.shouldFail) remainingFailures -= 1;
    }
    addEventListener(name, fn) { this.handlers[name] = fn; }
    terminate() { this.stopped = true; }
    postMessage(data) {
      requests.push(data);
      queueMicrotask(() => {
        if (this.stopped) return;
        if (this.shouldFail) {
          this.handlers.error?.(new Error("worker failed"));
          return;
        }
        if (data.type === "move" && autoMove) {
          const move = legalMoves(data.board, data.side)[0]?.move ?? "pass";
          this.handlers.message?.({ data: { type: "move", requestId: data.requestId, result: { move } } });
        }
        if (data.type === "analyze" && autoAnalyze) {
          const moves = legalMoves(data.board, data.side);
          const move = moves[0]?.move ?? "pass";
          this.handlers.message?.({
            data: {
              type: "analysis",
              requestId: data.requestId,
              complete: true,
              result: {
                level: data.maxLevel,
                nodes: 12,
                elapsedMs: 8,
                lines: [{ score: 10, moves: [move], solved: false }],
              },
            },
          });
        }
      });
    }
  };

  const openingText = await readFile(new URL("../site/data/openingslarge.txt", import.meta.url), "utf8");
  globalThis.fetch = async () => ({ ok: true, text: async () => openingText });
  localStorage.setItem("sb.othello.v2", JSON.stringify({
    ...DEFAULT_STATE,
    playSettings: { difficulty: 2, color: "black", opening: "standard", showLastMove: false, showCoordinates: false },
    ...state,
    playSettings: {
      difficulty: 2,
      color: "black",
      opening: "standard",
      showLastMove: false,
      showCoordinates: false,
      ...state.playSettings,
    },
  }));

  const tick = async (ms) => {
    now += ms;
    for (const [id, timer] of [...timers]) {
      if (timer.at <= now) {
        timers.delete(id);
        timer.fn();
      }
    }
    await Promise.resolve();
  };
  const click = async (selector) => {
    const el = document.querySelector(selector);
    if (!el) throw new Error(`Missing ${selector}`);
    el.click();
    await new Promise((resolve) => setImmediate(resolve));
  };
  const key = async (value, extras = {}) => {
    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: value, bubbles: true, ...extras }));
    await new Promise((resolve) => setImmediate(resolve));
  };
  const discs = () => [...document.querySelectorAll(".board .disc")].map((el) => [
    el.parentElement.dataset.move,
    el.className,
  ]);

  return {
    window,
    requests,
    workers: () => workers,
    tick,
    click,
    key,
    discs,
    changedCount: () => document.querySelectorAll(".disc.changed").length,
    async start() {
      await click('[data-action="start-game"]');
    },
    restore() {
      Object.defineProperty(globalThis, "crypto", savedCrypto);
      Math.random = savedRandom;
      globalThis.setTimeout = savedTimeout;
      globalThis.clearTimeout = savedClear;
      globalThis.fetch = savedFetch;
      globalThis.Worker = savedWorker;
      Object.defineProperty(globalThis, "performance", { configurable: true, value: savedPerformance });
      dom.window.close();
    },
  };
}
