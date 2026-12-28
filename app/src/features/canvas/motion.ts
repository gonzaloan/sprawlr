/** The person asked their system for less motion: the camera then goes straight there. */
export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
