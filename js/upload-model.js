/* Uploads one STL straight to GitHub, so it never touches browser storage. */
window.PortfolioUploadModel = function (file, token) {
  var base = "https://api.github.com/repos/waliuzzamantalha/waliuzzamantalha.github.io";
  function api(path, method, body) {
    return fetch(base + path, {
      method: method || "GET",
      cache: "no-store",
      headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json" },
      body: body ? JSON.stringify(body) : undefined,
    }).then(function (res) {
      if (res.ok) return res.json();
      throw new Error("GitHub error " + res.status + ". Check the token and try again.");
    });
  }
  return new Promise(function (resolve, reject) {
    var reader = new FileReader();
    reader.onload = function () { resolve(String(reader.result).split(",")[1]); };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  }).then(function (content) {
    var path = "assets/models/" + Date.now() + ".stl";
    return api("/contents/" + path, "PUT", { message: "Add 3D model", content: content }).then(function () {
      return path;
    });
  });
};
