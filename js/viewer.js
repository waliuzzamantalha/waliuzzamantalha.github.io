/* 3D STL viewer; three.js loads only on projects that have a model. */
window.showModel = function (url) {
  var box = document.getElementById("detail-model");
  if (!box) return;
  box.classList.remove("hidden");
  box.textContent = "Loading 3D model…";
  var cdn = "https://cdn.jsdelivr.net/npm/three@0.128.0/";
  function script(src) {
    return new Promise(function (ok, no) {
      var s = document.createElement("script");
      s.src = cdn + src;
      s.onload = ok;
      s.onerror = no;
      document.head.appendChild(s);
    });
  }
  function fail() { box.textContent = "The 3D model could not be loaded. Please reload in a minute."; }
  script("build/three.min.js")
    .then(function () { return script("examples/js/loaders/STLLoader.js"); })
    .then(function () { return script("examples/js/controls/OrbitControls.js"); })
    .then(function () {
      new THREE.STLLoader().load(url, function (geo) {
        try {
          geo.center();
          geo.computeBoundingSphere();
          var r = geo.boundingSphere.radius || 1;
          var scene = new THREE.Scene();
          var camera = new THREE.PerspectiveCamera(40, 1, r / 100, r * 100);
          camera.position.set(r * 1.8, r * 1.4, r * 2.2);
          scene.add(new THREE.HemisphereLight(0xffffff, 0x444455, 0.9));
          var sun = new THREE.DirectionalLight(0xffffff, 0.5);
          camera.add(sun);
          scene.add(camera);
          scene.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x8fa3b8, metalness: 0.2, roughness: 0.55 })));
          var renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
          renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
          box.textContent = "";
          box.appendChild(renderer.domElement);
          var controls = new THREE.OrbitControls(camera, renderer.domElement);
          function resize() {
            var w = box.clientWidth, h = box.clientHeight;
            renderer.setSize(w, h);
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
          }
          window.addEventListener("resize", resize);
          resize();
          (function loop() {
            requestAnimationFrame(loop);
            controls.update();
            renderer.render(scene, camera);
          })();
        } catch (err) { fail(); }
      }, undefined, fail);
    })
    .catch(fail);
};
