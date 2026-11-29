// Small moments that show where a job went: a ghost of its cover flies to the area it moved to,
// and a finished print gets a burst of confetti in its filament colours.

export type Area = "ideas" | "queue" | "printed";

const reducedMotion = "(prefers-reduced-motion: reduce)";

function motionAllowed(): boolean {
  return !window.matchMedia(reducedMotion).matches;
}

// The sidebar on desktop and the tab bar on phones both mark their items; only one is visible.
function navIcon(area: Area): Element | undefined {
  return [...document.querySelectorAll(`[data-nav-area="${area}"] svg`)].find(
    (icon) => icon.getClientRects().length > 0,
  );
}

function center(rect: DOMRect): { x: number; y: number } {
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

// The flying ghost and the confetti live on the body, so they outlive the card they started from.
function layer(styles: Partial<CSSStyleDeclaration>): HTMLElement {
  const element = document.createElement("div");
  Object.assign(element.style, {
    position: "fixed",
    zIndex: "70",
    pointerEvents: "none",
    ...styles,
  });
  element.setAttribute("aria-hidden", "true");
  document.body.append(element);
  return element;
}

export function flyToArea(source: Element | null, area: Area, color: string) {
  const target = navIcon(area);
  if (source === null || target === undefined || !motionAllowed()) {
    return;
  }
  const from = source.getBoundingClientRect();
  const size = Math.min(52, from.width, from.height);
  const start = center(from);
  const end = center(target.getBoundingClientRect());
  const ghost = layer({
    left: `${start.x - size / 2}px`,
    top: `${start.y - size / 2}px`,
    width: `${size}px`,
    height: `${size}px`,
    borderRadius: "12px",
    boxShadow: "0 10px 24px rgb(0 0 0 / 0.35)",
    background: `linear-gradient(150deg, color-mix(in srgb, ${color}, #fff 18%), color-mix(in srgb, ${color}, #000 22%))`,
  });
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  ghost.animate(
    [
      { transform: "translate(0, 0) scale(1)", opacity: 1 },
      {
        // Halfway it rises above the straight line, so the ghost travels on an arc.
        transform: `translate(${dx * 0.45}px, ${dy * 0.45 - 70}px) scale(0.7) rotate(-10deg)`,
        opacity: 1,
        offset: 0.45,
      },
      { transform: `translate(${dx}px, ${dy}px) scale(0.18) rotate(8deg)`, opacity: 0.4 },
    ],
    { duration: 680, easing: "cubic-bezier(0.45, 0, 0.25, 1)" },
  ).onfinish = () => ghost.remove();
}

const confettiCount = 12;

export function burstFrom(source: Element | null, colors: string[]) {
  if (source === null || colors.length === 0 || !motionAllowed()) {
    return;
  }
  const origin = center(source.getBoundingClientRect());
  for (let index = 0; index < confettiCount; index++) {
    const angle = (index / confettiCount) * Math.PI * 2 + Math.random() * 0.4;
    const distance = 34 + Math.random() * 30;
    const color = colors[index % colors.length];
    if (color === undefined) {
      throw new Error("Confetti needs at least one colour");
    }
    const piece = layer({
      left: `${origin.x - 4}px`,
      top: `${origin.y - 4}px`,
      width: "8px",
      height: "8px",
      borderRadius: "2px",
      boxShadow: "0 0 0 1px rgb(255 255 255 / 0.15)",
      background: color,
    });
    const x = Math.cos(angle) * distance;
    const y = Math.sin(angle) * distance;
    piece.animate(
      [
        { transform: "translate(0, 0) scale(0.4) rotate(0deg)", opacity: 1 },
        {
          transform: `translate(${x}px, ${y - 10}px) scale(1) rotate(${180 + index * 30}deg)`,
          opacity: 1,
          offset: 0.6,
        },
        {
          transform: `translate(${x * 1.15}px, ${y + 14}px) scale(0.6) rotate(${260 + index * 30}deg)`,
          opacity: 0,
        },
      ],
      { duration: 720 + Math.random() * 200, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
    ).onfinish = () => piece.remove();
  }
}

// A project shows in its filament colours; without filaments it takes the accent.
export function projectColors(filaments: { color: string }[]): string[] {
  return filaments.length > 0 ? filaments.map((filament) => filament.color) : ["var(--pp-accent)"];
}

export function projectColor(filaments: { color: string }[]): string {
  return filaments[0]?.color ?? "var(--pp-accent)";
}

// The cover inside a card or row, where the flying ghost starts.
export function coverIn(container: Element | null): Element | null {
  return container?.querySelector("[data-cover]") ?? null;
}
