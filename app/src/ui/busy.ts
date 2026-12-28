/** Props of a button that starts something slow. `disabled` would take the keyboard focus off it halfway. */
export const whileBusy = (busy: boolean, act: () => void) => ({
  "aria-disabled": busy || undefined,
  onClick: () => {
    if (!busy) act();
  },
});
