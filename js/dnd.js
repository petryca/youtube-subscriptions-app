// Reorderable list: pointer events (mouse, trackpad, touch) with keyboard fallback.
// HTML5 drag and drop is not used: it is unreliable on touch screens.
//
// Pointer: press the handle and drag; the row lifts, a 2px rule shows the drop gap,
// the page scrolls near the viewport edges. Escape cancels.
// Keyboard: focus the handle, Space or Enter picks up, arrows move, Space or Enter
// drops, Escape cancels. Every step is announced through an aria-live region.

const EDGE = 56;        // px from the viewport edge where auto-scroll starts
const THRESHOLD = 4;    // px of movement before a press becomes a drag

/**
 * @param list      container element of the items
 * @param opts.item     selector of an item (direct child of list)
 * @param opts.handle   selector of the handle inside an item (a <button>)
 * @param opts.name     item => human name for announcements
 * @param opts.onReorder (from, to) => void, indexes in the original order
 * @param opts.announce text => void
 */
export function sortable(list, { item, handle, name, onReorder, announce }) {
  const items = () => [...list.querySelectorAll(`:scope > ${item}`)];

  /* ---------- pointer ---------- */

  let drag = null;   // { el, from, startY, startPageY, lastY, pointerId, active, to, indicator, raf }

  list.addEventListener("pointerdown", e => {
    const h = e.target.closest(handle);
    if (!h || e.button !== 0 || kbd) return;
    const el = h.closest(item);
    drag = { el, from: items().indexOf(el), startY: e.clientY, startPageY: e.clientY + scrollY, lastY: e.clientY, pointerId: e.pointerId, active: false, to: null };
    h.setPointerCapture(e.pointerId);
    e.preventDefault();
  });

  list.addEventListener("pointermove", e => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    drag.lastY = e.clientY;
    if (!drag.active) {
      if (Math.abs(e.clientY - drag.startY) < THRESHOLD) return;
      startPointerDrag();
    }
    movePointerDrag();
  });

  const endPointer = commit => e => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    finishPointerDrag(commit);
  };
  list.addEventListener("pointerup", endPointer(true));
  list.addEventListener("pointercancel", endPointer(false));
  list.addEventListener("lostpointercapture", endPointer(true));

  function startPointerDrag() {
    drag.active = true;
    drag.el.classList.add("lifted");
    drag.indicator = document.createElement("div");
    drag.indicator.className = "drop-rule";
    list.append(drag.indicator);
    document.body.classList.add("dragging");
    document.addEventListener("keydown", escCancel, true);
    const tick = () => { autoScroll(); movePointerDrag(); drag.raf = requestAnimationFrame(tick); };
    drag.raf = requestAnimationFrame(tick);
  }

  function movePointerDrag() {
    if (!drag?.active) return;
    const y = drag.lastY;
    const els = items();
    const origin = drag.el.getBoundingClientRect();
    // Page coordinates, so the row stays under the pointer while the page auto-scrolls.
    drag.el.style.transform = `translateY(${y + scrollY - drag.startPageY}px)`;
    // Target gap: count the other items whose middle is above the pointer.
    let to = 0;
    for (const el of els) {
      if (el === drag.el) continue;
      const r = el.getBoundingClientRect();
      if (y > r.top + r.height / 2) to++;
    }
    drag.to = to;
    // Draw the rule at that gap.
    const others = els.filter(el => el !== drag.el);
    const listTop = list.getBoundingClientRect().top;
    const ref = others[to];
    const yRule = ref ? ref.getBoundingClientRect().top : (others.at(-1)?.getBoundingClientRect().bottom ?? origin.bottom);
    drag.indicator.style.top = `${yRule - listTop - 1}px`;
  }

  function autoScroll() {
    const y = drag.lastY;
    let dy = 0;
    if (y < EDGE) dy = -Math.ceil((EDGE - y) / 4);
    else if (y > innerHeight - EDGE) dy = Math.ceil((y - (innerHeight - EDGE)) / 4);
    if (dy) scrollBy(0, dy);
  }

  function escCancel(e) {
    if (e.key === "Escape" && drag?.active) { e.preventDefault(); e.stopPropagation(); finishPointerDrag(false); }
  }

  function finishPointerDrag(commit) {
    const d = drag;
    drag = null;
    if (!d) return;
    document.removeEventListener("keydown", escCancel, true);
    if (!d.active) return;
    cancelAnimationFrame(d.raf);
    d.indicator.remove();
    d.el.classList.remove("lifted");
    d.el.style.transform = "";
    document.body.classList.remove("dragging");
    if (commit && d.to !== null && d.to !== d.from) {
      announce(`${name(d.el)} moved to position ${d.to + 1} of ${items().length}.`);
      onReorder(d.from, d.to);
    }
  }

  /* ---------- keyboard ---------- */

  let kbd = null;   // { el, from }

  list.addEventListener("keydown", e => {
    const h = e.target.closest(handle);
    if (!h) return;
    const el = h.closest(item);
    const all = items();
    const n = all.length;

    if (!kbd && (e.key === " " || e.key === "Enter")) {
      e.preventDefault();
      kbd = { el, from: all.indexOf(el) };
      el.classList.add("lifted");
      h.setAttribute("aria-pressed", "true");
      announce(`${name(el)} picked up, position ${kbd.from + 1} of ${n}. Arrow keys move, Space drops, Escape cancels.`);
      return;
    }
    if (!kbd || kbd.el !== el) return;

    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const i = all.indexOf(el);
      const j = e.key === "ArrowUp" ? i - 1 : i + 1;
      if (j < 0 || j >= n) return;
      if (j < i) list.insertBefore(el, all[j]);
      else list.insertBefore(el, all[j].nextSibling);
      h.focus();
      el.scrollIntoView({ block: "nearest" });
      announce(`${name(el)}, position ${j + 1} of ${n}.`);
    } else if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      const to = items().indexOf(el);
      const from = kbd.from;
      endKbd(el, h);
      announce(`${name(el)} dropped at position ${to + 1} of ${n}.`);
      if (to !== from) onReorder(from, to);
    } else if (e.key === "Escape") {
      e.preventDefault();
      // Put the item back where it started.
      const rest = items().filter(x => x !== el);
      list.insertBefore(el, rest[kbd.from] || null);
      endKbd(el, h);
      h.focus();
      announce(`Reordering cancelled. ${name(el)} is back at position ${items().indexOf(el) + 1}.`);
    } else if (e.key === "Tab") {
      // Leaving the handle drops nothing: cancel like Escape.
      const rest = items().filter(x => x !== el);
      list.insertBefore(el, rest[kbd.from] || null);
      endKbd(el, h);
    }
  });

  function endKbd(el, h) {
    el.classList.remove("lifted");
    h.setAttribute("aria-pressed", "false");
    kbd = null;
  }
}
