/* Publishes admin content to GitHub: images become files, text goes to js/published.js, all in one commit. */
(function () {
  var REPO = "waliuzzamantalha/waliuzzamantalha.github.io";

  function publish(data, token, progress) {
    var base = "https://api.github.com/repos/" + REPO;

    function api(path, method, body) {
      return fetch(base + path, {
        method: method || "GET",
        cache: "no-store",
        headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json" },
        body: body ? JSON.stringify(body) : undefined,
      }).then(function (res) {
        if (res.ok) return res.json();
        var hint =
          res.status === 401 ? "The token is wrong or expired." :
          res.status === 403 || res.status === 404 ? "The token needs Contents: Read and write on this repository." :
          "Please try Publish again.";
        throw new Error("GitHub error " + res.status + ". " + hint);
      });
    }

    var content = JSON.parse(JSON.stringify(data));
    content.publishedAt = Date.now();
    var holders = [];
    (function walk(o) {
      Object.keys(o).forEach(function (k) {
        var v = o[k];
        if (typeof v === "string") {
          if (/^data:image\/[a-z+.-]+;base64,/i.test(v)) holders.push([o, k, v]);
        } else if (v && typeof v === "object") walk(v);
      });
    })(content);

    function fileName(url) {
      return crypto.subtle.digest("SHA-256", new TextEncoder().encode(url)).then(function (buf) {
        var hex = Array.from(new Uint8Array(buf).slice(0, 10), function (b) {
          return b.toString(16).padStart(2, "0");
        }).join("");
        var type = url.slice(11, url.indexOf(";")).toLowerCase();
        var ext = type === "jpeg" ? "jpg" : type === "svg+xml" ? "svg" : type;
        return "assets/uploads/" + hex + "." + ext;
      });
    }

    function blob(text, encoding) {
      return api("/git/blobs", "POST", { content: text, encoding: encoding });
    }

    var map = {};
    var tree = [];
    var branch, parent;

    function addFile(path, sha) {
      tree.push({ path: path, mode: "100644", type: "blob", sha: sha });
    }

    return api("")
      .then(function (repo) {
        branch = repo.default_branch;
        return api("/git/ref/heads/" + branch);
      })
      .then(function (ref) {
        parent = ref.object.sha;
        var chain = Promise.resolve();
        holders.forEach(function (h, i) {
          chain = chain.then(function () {
            var url = h[2];
            if (map[url]) {
              h[0][h[1]] = map[url];
              return;
            }
            progress("Uploading image " + (i + 1) + " of " + holders.length + "…");
            return fileName(url).then(function (path) {
              return blob(url.slice(url.indexOf(",") + 1), "base64").then(function (b) {
                addFile(path, b.sha);
                map[url] = path;
                h[0][h[1]] = path;
              });
            });
          });
        });
        return chain;
      })
      .then(function () {
        progress("Saving content…");
        return blob("window.PUBLISHED_CONTENT = " + JSON.stringify(content) + ";\n", "utf-8");
      })
      .then(function (b) {
        addFile("js/published.js", b.sha);
        return api("/git/commits/" + parent);
      })
      .then(function (commit) {
        return api("/git/trees", "POST", { base_tree: commit.tree.sha, tree: tree });
      })
      .then(function (t) {
        return api("/git/commits", "POST", { message: "Publish portfolio content", tree: t.sha, parents: [parent] });
      })
      .then(function (c) {
        return api("/git/refs/heads/" + branch, "PATCH", { sha: c.sha });
      })
      .then(function () {
        return { map: map, publishedAt: content.publishedAt };
      });
  }

  window.PortfolioPublish = publish;
})();
