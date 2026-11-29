import { useEffect, useRef } from "react";
import { cn } from "./lib/utils.ts";

// The signature motion: a nozzle prints a stepped pyramid layer by layer, the piece bounces,
// slides out and the next print starts. Every frame is a pure function of the time since the
// loop started, so a loop keyed to the same thing continues across re-renders.

type Kind = "large" | "chip" | "idle";

interface Config {
  // The chip shows only the layers and the moving extrusion point, no printer.
  bare: boolean;
  viewBox: [number, number];
  centerX: number;
  bedY: number;
  layers: number;
  layerHeight: number;
  widest: number;
  narrowest: number;
  printMsPerUnit: number;
  travelMsPerUnit: number;
  park: { x: number; y: number };
  // Park the head, bounce the piece, slide it out, return home.
  phaseMs: [number, number, number, number];
}

const large: Config = {
  bare: false,
  viewBox: [240, 170],
  centerX: 120,
  bedY: 150,
  layers: 8,
  layerHeight: 10.5,
  widest: 148,
  narrowest: 36,
  printMsPerUnit: 4.4,
  travelMsPerUnit: 2.4,
  park: { x: 200, y: 54 },
  phaseMs: [620, 1050, 620, 760],
};

const configs: Record<Kind, Config> = {
  large,
  idle: { ...large, layers: 0 },
  chip: {
    bare: true,
    viewBox: [20, 16],
    centerX: 10,
    bedY: 15.5,
    layers: 4,
    layerHeight: 3.5,
    widest: 19,
    narrowest: 6,
    printMsPerUnit: 40,
    travelMsPerUnit: 12,
    park: { x: 10, y: 1.5 },
    phaseMs: [220, 650, 380, 160],
  },
};

const rail = { left: 12, right: 228 };
const bed = { left: 34, right: 206, height: 7 };

type Phase = "move" | "print" | "done" | "eject" | "home";

interface Segment {
  phase: Phase;
  layer: number;
  from: { x: number; y: number };
  to: { x: number; y: number };
  ms: number;
}

function halfWidth(config: Config, layer: number): number {
  const shrink = config.layers > 1 ? layer / (config.layers - 1) : 0;
  return (config.widest - (config.widest - config.narrowest) * shrink) / 2;
}

function nozzleY(config: Config, layer: number): number {
  return config.bedY - (layer + 1) * config.layerHeight;
}

function timeline(config: Config): Segment[] {
  const segments: Segment[] = [];
  let at = { x: config.centerX - halfWidth(config, 0), y: nozzleY(config, 0) };
  const home = at;
  for (let layer = 0; layer < config.layers; layer++) {
    const left = config.centerX - halfWidth(config, layer);
    const right = config.centerX + halfWidth(config, layer);
    // Even layers run left to right, odd ones back.
    const start = { x: layer % 2 ? right : left, y: nozzleY(config, layer) };
    const end = { x: layer % 2 ? left : right, y: start.y };
    if (layer > 0) {
      segments.push({
        phase: "move",
        layer,
        from: at,
        to: start,
        ms: 140 + Math.abs(start.x - at.x) * config.travelMsPerUnit,
      });
    }
    segments.push({
      phase: "print",
      layer,
      from: start,
      to: end,
      ms: (right - left) * config.printMsPerUnit,
    });
    at = end;
  }
  const [parkMs, doneMs, ejectMs, homeMs] = config.phaseMs;
  segments.push({ phase: "move", layer: -1, from: at, to: config.park, ms: parkMs });
  segments.push({ phase: "done", layer: -1, from: config.park, to: config.park, ms: doneMs });
  segments.push({ phase: "eject", layer: -1, from: config.park, to: config.park, ms: ejectMs });
  segments.push({ phase: "home", layer: -1, from: config.park, to: home, ms: homeMs });
  return segments;
}

function easeInOut(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

function easeSine(t: number): number {
  return -(Math.cos(Math.PI * t) - 1) / 2;
}

// One animation frame clock for every loop on the page.
const frameListeners = new Set<(now: number) => void>();
let frameRequest = 0;

function tick(now: number) {
  for (const listener of frameListeners) {
    listener(now);
  }
  frameRequest = frameListeners.size > 0 ? requestAnimationFrame(tick) : 0;
}

function onFrame(listener: (now: number) => void): () => void {
  frameListeners.add(listener);
  if (frameRequest === 0) {
    frameRequest = requestAnimationFrame(tick);
  }
  return () => {
    frameListeners.delete(listener);
    if (frameListeners.size === 0 && frameRequest !== 0) {
      cancelAnimationFrame(frameRequest);
      frameRequest = 0;
    }
  };
}

const startedAt = new Map<string, number>();

// Restarts the loop for a key, for example when a job starts printing again.
export function restartPrintLoop(key: string) {
  startedAt.delete(key);
}

function startOf(key: string | undefined): number {
  if (key === undefined) {
    return performance.now();
  }
  const known = startedAt.get(key);
  if (known !== undefined) {
    return known;
  }
  const now = performance.now();
  startedAt.set(key, now);
  return now;
}

function set(element: Element | null | undefined, name: string, value: number | string) {
  element?.setAttribute(name, String(value));
}

interface Parts {
  layers: SVGRectElement[];
  highlights: SVGRectElement[];
  piece: SVGGElement | null;
  head: SVGGElement | null;
  gantry: SVGGElement | null;
  sparks: SVGCircleElement[];
  led: SVGCircleElement | null;
  glow: SVGCircleElement | null;
  tip: SVGCircleElement | null;
}

function partsOf(svg: SVGSVGElement): Parts {
  return {
    layers: [...svg.querySelectorAll<SVGRectElement>("[data-part=layer]")],
    highlights: [...svg.querySelectorAll<SVGRectElement>("[data-part=highlight]")],
    piece: svg.querySelector("[data-part=piece]"),
    head: svg.querySelector("[data-part=head]"),
    gantry: svg.querySelector("[data-part=gantry]"),
    sparks: [...svg.querySelectorAll<SVGCircleElement>("[data-part=spark]")],
    led: svg.querySelector("[data-part=led]"),
    glow: svg.querySelector("[data-part=glow]"),
    tip: svg.querySelector("[data-part=tip]"),
  };
}

const sparkOffsets = [
  [-0.32, -0.25],
  [0.3, -0.55],
  [0.02, -0.95],
] as const;

function render(kind: Kind, config: Config, segments: Segment[], parts: Parts, t: number) {
  let head = { x: config.centerX, y: config.park.y };
  let extruding = false;
  let phase: Phase = "print";
  let progress = 0;
  if (kind === "idle") {
    head = {
      x: config.centerX + Math.sin(t / 1500) * 18,
      y: config.park.y + 18 + Math.sin(t / 650) * 1.6,
    };
  } else {
    const fills: { x: number; width: number }[] = [];
    let elapsed = 0;
    for (const segment of segments) {
      const finished = t >= elapsed + segment.ms;
      const p = finished ? 1 : (t - elapsed) / segment.ms;
      const eased = segment.phase === "print" ? easeSine(p) : easeInOut(p);
      head = {
        x: segment.from.x + (segment.to.x - segment.from.x) * eased,
        y: segment.from.y + (segment.to.y - segment.from.y) * eased,
      };
      if (segment.phase === "print") {
        fills[segment.layer] = {
          x: Math.min(segment.from.x, head.x),
          width: Math.abs(head.x - segment.from.x),
        };
        extruding = !finished;
      }
      phase = segment.phase;
      progress = p;
      if (!finished) {
        break;
      }
      elapsed += segment.ms;
    }
    const gone = phase === "home" || (phase === "eject" && progress >= 1);
    parts.layers.forEach((layer, index) => {
      const fill = fills[index];
      const width = fill && !gone ? fill.width : 0;
      const x = fill?.x ?? 0;
      set(layer, "x", x);
      set(layer, "width", width);
      set(parts.highlights[index], "x", x + 1);
      set(parts.highlights[index], "width", Math.max(0, width - 2));
    });
    const squash =
      phase === "done" ? 1 + 0.07 * Math.sin(progress * Math.PI * 3) * (1 - progress) : 1;
    const slide =
      phase === "eject" && !config.bare ? progress ** 2.2 * config.viewBox[0] * 0.55 : 0;
    set(
      parts.piece,
      "transform",
      `translate(${slide} 0) translate(${config.centerX} ${config.bedY}) scale(1 ${squash}) translate(${-config.centerX} ${-config.bedY})`,
    );
    set(parts.piece, "opacity", gone ? 0 : phase === "eject" ? 1 - progress : 1);
    const top = config.bedY - config.layers * config.layerHeight;
    parts.sparks.forEach((spark, index) => {
      const q = phase === "done" ? Math.min(1, Math.max(0, (progress - index * 0.08) / 0.55)) : 0;
      const [dx, dy] = sparkOffsets[index] ?? [0, 0];
      const reach = config.widest * 0.5;
      set(spark, "cx", config.centerX + dx * reach * (0.6 + q * 0.6));
      set(spark, "cy", top + dy * config.layerHeight * 3 * (0.5 + q));
      set(spark, "r", q > 0 && q < 1 ? config.layerHeight * 0.32 * Math.sin(q * Math.PI) : 0);
    });
  }
  set(parts.head, "transform", `translate(${head.x} ${head.y})`);
  set(parts.tip, "opacity", extruding ? 1 : 0);
  if (config.bare) {
    return;
  }
  set(parts.gantry, "transform", `translate(0 ${head.y})`);
  set(parts.glow, "opacity", extruding ? 0.22 : 0);
  const blink = Math.floor(t / 380) % 2 ? 1 : 0.35;
  set(parts.led, "opacity", extruding ? blink : kind === "idle" ? 0.35 : 1);
}

// Filament colours fill the layers in bands from the bottom up, in filament order.
export function layerColor(colors: string[], layer: number, layers: number): string {
  const index = Math.min(colors.length - 1, Math.floor((layer * colors.length) / layers));
  const color = colors[index];
  if (color === undefined) {
    throw new Error("A print loop needs at least one layer colour");
  }
  return color;
}

function Printer({ config }: { config: Config }) {
  const frameHeight = config.bedY + 1;
  return (
    <>
      <rect
        className="pp-loop-frame"
        x={rail.left - 4}
        y={6}
        width={8}
        height={frameHeight}
        rx={4}
      />
      <rect
        className="pp-loop-frame"
        x={rail.right - 4}
        y={6}
        width={8}
        height={frameHeight}
        rx={4}
      />
      <rect
        className="pp-loop-frame"
        x={rail.left - 4}
        y={4}
        width={rail.right - rail.left + 8}
        height={7}
        rx={3.5}
      />
      <g data-part="gantry">
        <rect
          className="pp-loop-rail"
          x={rail.left}
          y={-24}
          width={rail.right - rail.left}
          height={5}
          rx={2.5}
        />
      </g>
      <rect
        className="pp-loop-bed"
        x={bed.left}
        y={config.bedY}
        width={bed.right - bed.left}
        height={bed.height}
        rx={bed.height / 2}
      />
    </>
  );
}

function Head({ bare, tipColor }: { bare: boolean; tipColor: string }) {
  if (bare) {
    return (
      <g data-part="head">
        <circle className="pp-loop-tip-bare" data-part="tip" r={1.25} opacity={0} />
      </g>
    );
  }
  return (
    <g data-part="head">
      <path className="pp-loop-tube" d="M-3 -31C-3 -42 -12 -46 -20 -52" />
      <rect className="pp-loop-carriage" x={-15} y={-31} width={30} height={20} rx={6} />
      <circle className="pp-loop-led" data-part="led" cx={8.5} cy={-21} r={1.9} />
      <rect className="pp-loop-heater" x={-6} y={-11} width={12} height={5} rx={1.5} />
      <path className="pp-loop-nozzle" d="M-4.5 -6H4.5L1.6 0H-1.6Z" />
      <circle data-part="glow" cy={1} r={7} opacity={0} style={{ fill: tipColor }} />
      <circle data-part="tip" cy={0.5} r={2.2} opacity={0} style={{ fill: tipColor }} />
    </g>
  );
}

const reducedMotion = "(prefers-reduced-motion: reduce)";

// Decorative only: the surrounding status text says what is happening.
export function PrintLoop({
  kind,
  colors = ["var(--pp-accent)"],
  loopKey,
  className,
}: {
  kind: Kind;
  colors?: string[];
  loopKey?: string;
  className?: string;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const config = configs[kind];

  useEffect(() => {
    const svg = svgRef.current;
    if (svg === null) {
      return;
    }
    const segments = kind === "idle" ? [] : timeline(config);
    const cycle = segments.reduce((sum, segment) => sum + segment.ms, 0);
    const parts = partsOf(svg);
    if (window.matchMedia(reducedMotion).matches) {
      // A still of the finished piece, before it bounces and slides out.
      const still = segments.slice(0, -3).reduce((sum, segment) => sum + segment.ms, 0);
      render(kind, config, segments, parts, still);
      return;
    }
    const start = startOf(loopKey);
    const draw = (now: number) =>
      render(kind, config, segments, parts, cycle > 0 ? (now - start) % cycle : now - start);
    draw(performance.now());
    return onFrame(draw);
  }, [kind, config, loopKey]);

  const layers = Array.from({ length: config.layers }, (_, layer) => ({
    layer,
    y: config.bedY - (layer + 1) * config.layerHeight,
    color: layerColor(colors, layer, config.layers),
  }));
  const [width, height] = config.viewBox;

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${width} ${height}`}
      className={cn("block h-auto overflow-visible", className)}
      aria-hidden="true"
      focusable="false"
    >
      {config.bare ? null : <Printer config={config} />}
      <g data-part="piece">
        {layers.map(({ layer, y, color }) => (
          <g key={layer}>
            <rect
              className={config.bare ? undefined : "pp-loop-layer"}
              data-part="layer"
              y={y + 0.4}
              height={config.layerHeight - 0.8}
              rx={Math.min(3, config.layerHeight / 3)}
              width={0}
              style={{ fill: color }}
            />
            {config.bare ? null : (
              <rect
                className="pp-loop-highlight"
                data-part="highlight"
                y={y + 0.9}
                height={Math.max(0.8, config.layerHeight * 0.13)}
                rx={0.6}
                width={0}
              />
            )}
          </g>
        ))}
      </g>
      {config.bare ? null : (
        <g>
          <circle className="pp-loop-spark" data-part="spark" r={0} />
          <circle className="pp-loop-spark" data-part="spark" r={0} />
          <circle className="pp-loop-spark" data-part="spark" r={0} />
        </g>
      )}
      <Head bare={config.bare} tipColor={layerColor(colors, 0, Math.max(1, config.layers))} />
    </svg>
  );
}
