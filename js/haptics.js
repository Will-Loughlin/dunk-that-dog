// Buzz the phone. Android browsers have navigator.vibrate. iPhones don't, but on iOS 18 and
// later, flicking a hidden switch control gives a small haptic tap, so a "rumble" there is a
// quick run of taps. Anything else just stays quiet.

const canVibrate = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
const isIOS = typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

let label = null;
let lastTap = 0;

function tapIOS() {
  const now = performance.now();
  if (now - lastTap < 45) return; // taps closer than this blur into one anyway
  lastTap = now;
  try {
    if (!label) {
      label = document.createElement('label');
      label.setAttribute('aria-hidden', 'true');
      label.style.display = 'none';
      const sw = document.createElement('input');
      sw.type = 'checkbox';
      sw.setAttribute('switch', '');
      sw.tabIndex = -1;
      label.appendChild(sw);
      document.body.appendChild(label);
    }
    label.click();
  } catch { /* no haptics here */ }
}

// pattern: ms, or [on, off, on, ...] like navigator.vibrate
export function buzz(pattern) {
  if (canVibrate) { try { navigator.vibrate(pattern); } catch { /* blocked */ } return; }
  if (!isIOS) return;
  const p = Array.isArray(pattern) ? pattern : [pattern];
  let at = 0;
  for (let i = 0; i < p.length; i += 2) {
    // one tap per pulse, plus extra taps through a long pulse so it feels like a rumble
    const on = p[i] || 0;
    for (let k = 0; k < Math.max(1, Math.round(on / 60)); k++) setTimeout(tapIOS, at + k * 60);
    at += on + (p[i + 1] || 0);
  }
}
