/**
 * A small burst of crumbs from an element: the companion just ate. Pure DOM and the Web Animations API,
 * so it costs nothing when idle, and it does nothing under reduced motion.
 */
export function burst(from: HTMLElement, color: string, count = 6) {
  if (document.documentElement.classList.contains('reduce-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const r = from.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  for (let i = 0; i < count; i++) {
    const dot = document.createElement('i');
    const size = 3 + Math.random() * 2;
    Object.assign(dot.style, {
      position: 'fixed', left: `${cx - size / 2}px`, top: `${cy - size / 2}px`, width: `${size}px`, height: `${size}px`,
      borderRadius: i % 3 ? '50%' : '1px', background: color, pointerEvents: 'none', zIndex: '50',
    });
    document.body.appendChild(dot);
    const a = (i / count) * Math.PI * 2 + Math.random() * 0.6, d = 10 + Math.random() * 10;
    dot.animate(
      [
        { transform: 'translate(0, 0) scale(1)', opacity: 1 },
        { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d - 6}px) scale(0.4)`, opacity: 0 },
      ],
      { duration: 400, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    ).onfinish = () => dot.remove();
  }
}
