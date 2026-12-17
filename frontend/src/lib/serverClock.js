let offsetMs = 0;

/**
 * Compares the API's Date header with this device's clock. A device clock that
 * is minutes off would otherwise end a hold far too early or too late.
 */
export function syncServerClock(dateHeader) {
  const serverTime = Date.parse(dateHeader);
  if (Number.isNaN(serverTime)) return;
  const difference = serverTime - Date.now();
  // The header has no fractions of a second, so small differences mean nothing.
  offsetMs = Math.abs(difference) > 2000 ? difference : 0;
}

export const serverNow = () => Date.now() + offsetMs;
