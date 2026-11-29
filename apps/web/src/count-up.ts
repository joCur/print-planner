import { animate, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";

// Totals count to their new value instead of jumping; the first value shows at once.
export function useCountUp(value: number): number {
  const reduceMotion = useReducedMotion();
  const [shown, setShown] = useState(value);
  const current = useRef(value);

  useEffect(() => {
    if (reduceMotion) {
      current.current = value;
      setShown(value);
      return;
    }
    const controls = animate(current.current, value, {
      duration: 0.62,
      ease: [0.33, 1, 0.68, 1],
      onUpdate: (latest) => {
        current.current = latest;
        setShown(latest);
      },
    });
    return () => controls.stop();
  }, [value, reduceMotion]);

  return Math.round(shown);
}
