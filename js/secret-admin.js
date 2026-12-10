/* Hidden admin entry: double-click, or long-press, the footer copyright line. */
(function () {
  var el = document.querySelector(".footer-copy");
  if (!el) return;
  el.style.userSelect = el.style.webkitUserSelect = "none";
  el.style.webkitTouchCallout = "none";
  var timer, x, y;
  function open() { window.location.href = "admin.html"; }
  function cancel() { clearTimeout(timer); }
  el.addEventListener("dblclick", open);
  el.addEventListener("contextmenu", function (e) { e.preventDefault(); });
  el.addEventListener("pointerdown", function (e) {
    cancel();
    x = e.clientX;
    y = e.clientY;
    timer = setTimeout(open, 800);
  });
  el.addEventListener("pointermove", function (e) {
    if (Math.abs(e.clientX - x) > 10 || Math.abs(e.clientY - y) > 10) cancel();
  });
  ["pointerup", "pointercancel", "pointerleave"].forEach(function (n) {
    el.addEventListener(n, cancel);
  });
})();
