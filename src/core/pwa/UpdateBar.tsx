import { useEffect, useState } from 'react';
import { applyUpdate, onUpdateWaiting } from './register';

/** "New version ready · Reload". Never reloads by itself. */
export function UpdateBar() {
  const [waiting, setWaiting] = useState(false);
  useEffect(() => onUpdateWaiting(setWaiting), []);
  if (!waiting) return null;
  return (
    <div className="update" role="status">
      <span>New version ready</span>
      <button type="button" className="link" onClick={applyUpdate}>
        Reload
      </button>
    </div>
  );
}
