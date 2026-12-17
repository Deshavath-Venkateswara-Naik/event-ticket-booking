import { useEffect, useState } from 'react';
import { serverNow } from '../../lib/serverClock.js';

const secondsUntil = (isoString) =>
  Math.max(0, Math.ceil((Date.parse(isoString) - serverNow()) / 1000));

/** Counts down to expiresAt, then calls onExpire, unless isPaused. */
export default function Countdown({ expiresAt, onExpire, isPaused = false }) {
  const [seconds, setSeconds] = useState(() => secondsUntil(expiresAt));

  useEffect(() => {
    const update = () => setSeconds(secondsUntil(expiresAt));
    update();
    const timer = setInterval(update, 250);
    return () => clearInterval(timer);
  }, [expiresAt]);

  const isOver = seconds === 0;
  useEffect(() => {
    if (isOver && !isPaused) onExpire();
    // onExpire may be a new function on every render, and must not run again for that.
  }, [isOver, isPaused]);

  const text = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  return <span role="timer" className={`countdown ${seconds <= 60 ? 'countdown-low' : ''}`}>{text}</span>;
}
