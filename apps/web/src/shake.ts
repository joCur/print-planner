const shakeKeyframes: Keyframe[] = [
  { transform: "translateX(0)" },
  { transform: "translateX(-6px)", offset: 0.2 },
  { transform: "translateX(5px)", offset: 0.4 },
  { transform: "translateX(-3px)", offset: 0.6 },
  { transform: "translateX(2px)", offset: 0.8 },
  { transform: "translateX(0)" },
];

// Shakes a field that was refused, unless the user asked for reduced motion.
export function shake(element: HTMLElement): void {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    return;
  }
  element.animate(shakeKeyframes, { duration: 360, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
}
