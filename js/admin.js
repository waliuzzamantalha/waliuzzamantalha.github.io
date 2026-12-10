(function () {
  "use strict";

  var store = window.PortfolioStore;
  if (!store) return;

  var data = store.load();
  var editingIndex = -1;

  var loginForm = document.getElementById("login-form");
  var recoverForm = document.getElementById("recover-form");
  var resetForm = document.getElementById("reset-form");
  var loginWrap = document.querySelector(".admin-login");
  var adminView = document.getElementById("admin-view");
  var resetCode = "";
  var loginInFlight = false;
  var recoverInFlight = false;
  var resetInFlight = false;

  function status(key, message, ok) {
    var el = document.querySelector('[data-status="' + key + '"]');
    if (!el) return;
    el.textContent = message || "";
    el.className = "admin-status " + (ok ? "ok" : message ? "err" : "");
    if (message && el.scrollIntoView) el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  function isSignedIn() {
    return !!(window.AdminAuth && window.AdminAuth.getUser());
  }

  var STORAGE_LIMIT_CHARS = 5242880;
  var TARGET_CHARS = 150000;
  var MAX_SIDE = 1280;

  function usageChars() {
    var n = 0;
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        n += k.length + (localStorage.getItem(k) || "").length;
      }
    } catch (err) {}
    return n;
  }

  function mb(n) {
    return (n / 1048576).toFixed(1);
  }

  function updateStorageMeter() {
    var el = document.getElementById("storage-meter");
    if (!el) return;
    el.textContent = "Saved content: " + mb(JSON.stringify(data).length) + " MB. There is no 5 MB limit.";
    el.className = "admin-note";
  }

  /* The full draft lives in IndexedDB, which holds far more than localStorage. */
  function draftStore(mode, run) {
    return new Promise(function (resolve, reject) {
      var open = indexedDB.open("portfolio-admin", 1);
      open.onupgradeneeded = function () {
        open.result.createObjectStore("draft");
      };
      open.onerror = function () {
        reject(open.error);
      };
      open.onsuccess = function () {
        var tx = open.result.transaction("draft", mode);
        var req = run(tx.objectStore("draft"));
        tx.oncomplete = function () {
          open.result.close();
          resolve(req.result);
        };
        tx.onabort = tx.onerror = function () {
          open.result.close();
          reject(tx.error);
        };
      };
    });
  }

  var draftReady = draftStore("readonly", function (os) {
    return os.get("data");
  })
    .then(function (draft) {
      if (
        draft &&
        (draft.savedAt || 0) > (data.savedAt || 0) &&
        (draft.publishedAt || 0) >= (data.publishedAt || 0)
      ) {
        data = draft;
      }
    })
    .catch(function () {});

  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();

  function persist() {
    if (!isSignedIn()) return false;
    data.savedAt = Date.now();
    var small = true;
    try {
      store.save(data);
    } catch (err) {
      small = false;
    }
    draftStore("readwrite", function (os) {
      return os.put(data, "data");
    })
      .then(function () {
        /* Too big for localStorage: drop the old copy so it cannot be mistaken for the latest. */
        if (!small) localStorage.removeItem("talha-portfolio-content-v1");
      })
      .catch(function () {
        if (!small) status("settings", "Could not save in this browser. Publish now, before closing this page.", false);
      });
    updateStorageMeter();
    return true;
  }

  function commit(statusKey) {
    if (persist()) return true;
    status(
      statusKey,
      "Could not save: browser storage is full (" +
        mb(usageChars()) +
        " MB used of about 5 MB). Open Settings and press \"Shrink stored images\", or use smaller images, then try again.",
      false
    );
    return false;
  }

  function setBusy(btn, loading, idleLabel, busyLabel) {
    if (!btn) return;
    btn.disabled = !!loading;
    btn.classList.toggle("is-loading", !!loading);
    if (loading) {
      btn.innerHTML = '<span class="admin-spinner" aria-hidden="true"></span>' + busyLabel;
    } else {
      btn.textContent = idleLabel;
    }
  }

  function showAuthPanel(name) {
    if (loginWrap) loginWrap.classList.remove("hidden");
    if (adminView) adminView.classList.add("hidden");
    if (loginForm) loginForm.classList.toggle("hidden", name !== "login");
    if (recoverForm) recoverForm.classList.toggle("hidden", name !== "recover");
    if (resetForm) resetForm.classList.toggle("hidden", name !== "reset");
  }

  function passwordIssue(pw) {
    if (!pw || pw.length < 8) return "Use at least 8 characters.";
    if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return "Include letters and numbers.";
    return "";
  }

  function compressImage(img) {
    var scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
    var w = Math.max(1, Math.round(img.width * scale));
    var h = Math.max(1, Math.round(img.height * scale));
    var q = 0.82;
    var out = "";
    for (var tries = 0; tries < 10; tries++) {
      var canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      var ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      out = canvas.toDataURL("image/jpeg", q);
      if (out.length <= TARGET_CHARS) break;
      if (q > 0.55) {
        q -= 0.07;
      } else {
        w = Math.round(w * 0.85);
        h = Math.round(h * 0.85);
      }
    }
    return out;
  }

  function shrinkDataUrl(url) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        resolve(compressImage(img));
      };
      img.onerror = function () {
        resolve(url);
      };
      img.src = url;
    });
  }

  function readFileAsImage(file) {
    return new Promise(function (resolve, reject) {
      if (!file) return resolve("");
      var reader = new FileReader();
      reader.onload = function () {
        var raw = String(reader.result || "");
        shrinkDataUrl(raw).then(resolve);
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function showAdmin() {
    draftReady.then(openAdmin);
  }

  function openAdmin() {
    updateStorageMeter();
    if (loginWrap) loginWrap.classList.add("hidden");
    adminView.classList.remove("hidden");
    fillAll();
    renderWorks();
  }

  function fillAll() {
    document.getElementById("site-logo").value = data.site.logo || "";
    document.getElementById("site-title").value = data.site.title || "";
    document.getElementById("site-name").value = data.site.personName || "";
    document.getElementById("hero-kicker").value = data.hero.kicker || "";
    document.getElementById("hero-line1").value = data.hero.titleLine1 || "";
    document.getElementById("hero-line2").value = data.hero.titleLine2 || "";
    document.getElementById("hero-sub").value = data.hero.subStatic || "";
    document.getElementById("hero-typed-phrase").value = data.hero.typedPhrase || "";
    document.getElementById("hero-before").value = data.hero.introBefore || "";
    document.getElementById("hero-after").value = data.hero.introAfter || "";

    document.getElementById("about-photo").value = data.about.photo || "";
    document.getElementById("about-photo-alt").value = data.about.photoAlt || "";
    document.getElementById("about-lead").value = data.about.lead || "";
    renderHighlights();
    updateThumb("about-photo-preview", data.about.photo);

    document.getElementById("skills-heading-input").value = data.skills.heading || "";
    document.getElementById("skills-sub-input").value = data.skills.sub || "";
    renderSkills();

    document.getElementById("contact-intro").value = data.contact.intro || "";
    document.getElementById("contact-email").value = data.contact.email || "";
    document.getElementById("contact-linkedin").value = data.contact.linkedinUrl || "";
    document.getElementById("contact-linkedin-label").value = data.contact.linkedinLabel || "";
    document.getElementById("contact-wa").value = data.contact.whatsappDigits || "";
    document.getElementById("contact-wa-display").value = data.contact.whatsappDisplay || "";
  }

  function updateThumb(id, src) {
    var img = document.getElementById(id);
    if (!img) return;
    if (src) {
      img.src = src;
      img.classList.remove("hidden");
    } else {
      img.removeAttribute("src");
      img.classList.add("hidden");
    }
  }

  function renderHighlights() {
    var root = document.getElementById("highlights-list");
    root.innerHTML = "";
    (data.about.highlights || []).forEach(function (text, i) {
      var row = document.createElement("div");
      row.className = "repeat-row";
      var input = document.createElement("input");
      input.type = "text";
      input.value = text;
      input.addEventListener("input", function () {
        data.about.highlights[i] = input.value;
      });
      var del = document.createElement("button");
      del.type = "button";
      del.className = "btn btn-danger btn-small";
      del.textContent = "Remove";
      del.addEventListener("click", function () {
        data.about.highlights.splice(i, 1);
        renderHighlights();
      });
      row.appendChild(input);
      row.appendChild(del);
      root.appendChild(row);
    });
  }

  function renderSkills() {
    var root = document.getElementById("skills-rows");
    root.innerHTML = "";
    (data.skills.items || []).forEach(function (skill, i) {
      var row = document.createElement("div");
      row.className = "skill-row";
      function field(placeholder, value, key, isTags) {
        var input = document.createElement("input");
        input.type = "text";
        input.placeholder = placeholder;
        input.value = isTags ? (skill.tags || []).join(", ") : value || "";
        input.addEventListener("input", function () {
          data.skills.items[i][key] = isTags
            ? input.value.split(",").map(function (t) { return t.trim(); }).filter(Boolean)
            : input.value;
        });
        row.appendChild(input);
      }
      field("Skill name (e.g. SOLIDWORKS)", skill.name, "name");
      field("Subtitle (e.g. ANSYS Workbench)", skill.subtitle, "subtitle");
      field("Tags, comma separated", "", "tags", true);
      field("Certificate image path (optional)", skill.certificate, "certificate");
      field("Certificate caption (optional)", skill.certificateCaption, "certificateCaption");
      var del = document.createElement("button");
      del.type = "button";
      del.className = "btn btn-danger btn-small";
      del.textContent = "Remove";
      del.addEventListener("click", function () {
        data.skills.items.splice(i, 1);
        renderSkills();
      });
      row.appendChild(del);
      root.appendChild(row);
    });
  }

  function renderWorks() {
    var root = document.getElementById("work-list");
    root.innerHTML = "";
    (data.projects || []).forEach(function (project, i) {
      var item = document.createElement("article");
      item.className = "work-item glass";
      var img = document.createElement("img");
      img.src = project.image || "";
      img.alt = "";
      var info = document.createElement("div");
      var h3 = document.createElement("h3");
      h3.textContent = project.title || "Untitled";
      var p = document.createElement("p");
      p.textContent = project.cardDesc || "";
      info.appendChild(h3);
      info.appendChild(p);
      var actions = document.createElement("div");
      actions.className = "work-item-actions";
      function btn(label, cls, fn) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "btn btn-small " + cls;
        b.textContent = label;
        b.addEventListener("click", fn);
        return b;
      }
      actions.appendChild(
        btn("Edit", "btn-primary", function () {
          openWorkEditor(i);
        })
      );
      actions.appendChild(
        btn("Up", "btn-outline", function () {
          if (i === 0) return;
          var tmp = data.projects[i - 1];
          data.projects[i - 1] = data.projects[i];
          data.projects[i] = tmp;
          var okSave = commit("works");
          renderWorks();
          if (okSave) status("works", "Order updated.", true);
        })
      );
      actions.appendChild(
        btn("Down", "btn-outline", function () {
          if (i >= data.projects.length - 1) return;
          var tmp = data.projects[i + 1];
          data.projects[i + 1] = data.projects[i];
          data.projects[i] = tmp;
          var okSave = commit("works");
          renderWorks();
          if (okSave) status("works", "Order updated.", true);
        })
      );
      actions.appendChild(
        btn("Delete", "btn-danger", function () {
          if (!confirm("Delete “" + (project.title || "this work") + "”?")) return;
          data.projects.splice(i, 1);
          var okSave = commit("works");
          renderWorks();
          if (okSave) status("works", "Work deleted.", true);
        })
      );
      item.appendChild(img);
      item.appendChild(info);
      item.appendChild(actions);
      root.appendChild(item);
    });
  }

  function emptyWork() {
    return {
      id: "",
      title: "",
      cardDesc: "",
      tools: "",
      meta: "",
      image: "",
      imageAlt: "",
      overview: "",
      features: [],
      software: "",
      galleryHeading: "Supporting imagery",
      galleryLead: "",
      gallery: [],
      liveUrl: "",
      sourceUrl: "",
    };
  }

  var modelJob = 0;

  document.getElementById("work-model-remove").addEventListener("click", function () {
    modelJob++;
    document.getElementById("work-model").value = "";
    document.getElementById("work-model-file").value = "";
    status("model", "Removed. Save the work, then Publish.", true);
  });

  document.getElementById("work-model-file").addEventListener("change", function () {
    var input = this;
    var file = input.files[0];
    if (!file || !isSignedIn()) return;
    var token = document.getElementById("github-token").value.trim();
    var problem = !token
      ? "First paste your GitHub token in Settings, then choose the file again."
      : !/\.stl$/i.test(file.name)
        ? "Choose an .stl file."
        : file.size > 25 * 1048576
          ? "This file is over 25 MB. Export the STL with a coarser resolution."
          : "";
    if (problem) {
      input.value = "";
      status("model", problem, false);
      return;
    }
    var job = ++modelJob;
    status("model", "Uploading… wait before saving.", true);
    window.PortfolioUploadModel(file, token)
      .then(function (path) {
        if (job !== modelJob) return;
        document.getElementById("work-model").value = path;
        status("model", "Uploaded. Now save the work, then Publish.", true);
      })
      .catch(function (err) {
        if (job !== modelJob) return;
        input.value = "";
        status("model", err.message || "Upload failed.", false);
      });
  });

  function showList() {
    document.getElementById("works-list-view").classList.remove("hidden");
    document.getElementById("work-editor-view").classList.add("hidden");
    editingIndex = -1;
  }

  function openWorkEditor(index) {
    editingIndex = index;
    var project = index < 0 ? emptyWork() : store.clone(data.projects[index]);
    document.getElementById("works-list-view").classList.add("hidden");
    document.getElementById("work-editor-view").classList.remove("hidden");
    document.getElementById("work-editor-title").textContent = index < 0 ? "Add work" : "Edit work";
    document.getElementById("work-id").value = project.id || "";
    document.getElementById("work-title").value = project.title || "";
    document.getElementById("work-card-desc").value = project.cardDesc || "";
    document.getElementById("work-tools").value = project.tools || "";
    document.getElementById("work-meta").value = project.meta || "";
    document.getElementById("work-image").value = project.image || "";
    document.getElementById("work-image-alt").value = project.imageAlt || "";
    document.getElementById("work-overview").value = project.overview || "";
    document.getElementById("work-features").value = (project.features || []).join("\n");
    document.getElementById("work-software").value = project.software || "";
    document.getElementById("work-live").value = project.liveUrl || "";
    document.getElementById("work-source").value = project.sourceUrl || "";
    document.getElementById("work-model").value = project.model || "";
    document.getElementById("work-model-file").value = "";
    modelJob++;
    status("model", "", true);
    document.getElementById("work-gallery-heading").value = project.galleryHeading || "";
    document.getElementById("work-gallery-lead").value = project.galleryLead || "";
    document.getElementById("work-image-file").value = "";
    updateThumb("work-image-preview", project.image);
    renderGallery(project.gallery || []);
    status("work-editor", "", true);
  }

  function renderGallery(items) {
    var root = document.getElementById("gallery-list");
    root.innerHTML = "";
    items.forEach(function (item, i) {
      var card = document.createElement("div");
      card.className = "gallery-card glass";
      card.innerHTML =
        '<div class="form-row"><label>Image path / URL</label><input class="g-src" type="text" /></div>' +
        '<div class="form-row"><label>Upload</label><input class="g-file" type="file" accept="image/*" /></div>' +
        '<img class="preview-thumb g-preview hidden" alt="" />' +
        '<div class="form-row"><label>Alt text</label><input class="g-alt" type="text" /></div>' +
        '<div class="form-row"><label>Caption</label><textarea class="g-cap" rows="2"></textarea></div>';
      var src = card.querySelector(".g-src");
      var alt = card.querySelector(".g-alt");
      var cap = card.querySelector(".g-cap");
      var file = card.querySelector(".g-file");
      var preview = card.querySelector(".g-preview");
      src.value = item.src || "";
      alt.value = item.alt || "";
      cap.value = item.caption || "";
      if (item.src) {
        preview.src = item.src;
        preview.classList.remove("hidden");
      }
      src.addEventListener("input", function () {
        items[i].src = src.value;
        if (src.value) {
          preview.src = src.value;
          preview.classList.remove("hidden");
        }
      });
      alt.addEventListener("input", function () {
        items[i].alt = alt.value;
      });
      cap.addEventListener("input", function () {
        items[i].caption = cap.value;
      });
      file.addEventListener("change", function () {
        readFileAsImage(file.files[0]).then(function (url) {
          items[i].src = url;
          src.value = url.indexOf("data:") === 0 ? "(uploaded image)" : url;
          preview.src = url;
          preview.classList.remove("hidden");
        });
      });
      var del = document.createElement("button");
      del.type = "button";
      del.className = "btn btn-danger btn-small";
      del.textContent = "Remove image";
      del.addEventListener("click", function () {
        items.splice(i, 1);
        renderGallery(items);
      });
      card.appendChild(del);
      card._item = item;
      root.appendChild(card);
    });
    root._items = items;
  }

  function collectGallery() {
    var root = document.getElementById("gallery-list");
    return (root._items || []).map(function (item) {
      return {
        src: item.src === "(uploaded image)" ? item.src : item.src,
        alt: item.alt || "",
        caption: item.caption || "",
      };
    }).filter(function (item) {
      return item.src && item.src !== "(uploaded image)";
    });
  }

  function setFormStatus(id, message, ok) {
    var el = document.getElementById(id);
    if (!el) return;
    el.textContent = message || "";
    el.className = "admin-status " + (ok ? "ok" : message ? "err" : "");
  }

  function clearResetParams() {
    if (window.history && window.history.replaceState) {
      window.history.replaceState({}, document.title, window.location.pathname + window.location.hash);
    }
  }

  function waitForAuth(done) {
    if (window.AdminAuth) {
      done(window.AdminAuth);
      return;
    }
    window.addEventListener(
      "admin-auth-ready",
      function () {
        done(window.AdminAuth);
      },
      { once: true }
    );
  }

  loginForm.addEventListener("submit", function (e) {
    e.preventDefault();
    if (loginInFlight) return;
    var email = document.getElementById("admin-email").value.trim();
    var password = document.getElementById("admin-password").value;
    var btn = document.getElementById("login-submit");
    setFormStatus("login-status", "", true);
    if (!window.AdminAuth || typeof window.AdminAuth.login !== "function") {
      setFormStatus("login-status", "Authentication failed to load. Refresh the page and try again.", false);
      return;
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setFormStatus("login-status", "Enter a valid email address.", false);
      return;
    }
    loginInFlight = true;
    setBusy(btn, true, "Enter admin", "Signing in…");
    window.AdminAuth.login(email, password)
      .then(function () {
        showAdmin();
      })
      .catch(function (err) {
        setFormStatus("login-status", (err && err.message) || "Sign-in failed. Check your email and password.", false);
      })
      .then(function () {
        loginInFlight = false;
        setBusy(btn, false, "Enter admin", "Signing in…");
      });
  });

  document.getElementById("forgot-open").addEventListener("click", function () {
    var loginEmail = document.getElementById("admin-email").value.trim();
    if (loginEmail) document.getElementById("recover-email").value = loginEmail;
    setFormStatus("recover-status", "", true);
    showAuthPanel("recover");
  });

  document.getElementById("recover-back").addEventListener("click", function () {
    showAuthPanel("login");
  });

  recoverForm.addEventListener("submit", function (e) {
    e.preventDefault();
    if (recoverInFlight) return;
    var email = document.getElementById("recover-email").value.trim();
    var btn = document.getElementById("recover-submit");
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setFormStatus("recover-status", "Enter a valid email address.", false);
      return;
    }
    recoverInFlight = true;
    setBusy(btn, true, "Send Reset Link", "Sending…");
    window.AdminAuth.sendReset(email)
      .then(function () {
        setFormStatus(
          "recover-status",
          "If that email is registered, a password reset link has been sent. Check your inbox and spam folder.",
          true
        );
      })
      .catch(function (err) {
        setFormStatus("recover-status", (err && err.message) || "Could not send the reset email.", false);
      })
      .then(function () {
        recoverInFlight = false;
        setBusy(btn, false, "Send Reset Link", "Sending…");
      });
  });

  document.getElementById("reset-back").addEventListener("click", function () {
    resetCode = "";
    clearResetParams();
    showAuthPanel("login");
  });

  resetForm.addEventListener("submit", function (e) {
    e.preventDefault();
    if (resetInFlight) return;
    var pw = document.getElementById("reset-password").value;
    var pw2 = document.getElementById("reset-password-2").value;
    var btn = document.getElementById("reset-submit");
    var issue = passwordIssue(pw);
    if (issue) {
      setFormStatus("reset-status", issue, false);
      return;
    }
    if (pw !== pw2) {
      setFormStatus("reset-status", "Passwords do not match.", false);
      return;
    }
    if (!resetCode) {
      setFormStatus("reset-status", "This reset link is invalid or has already been used. Request a new one.", false);
      return;
    }
    resetInFlight = true;
    setBusy(btn, true, "Save new password", "Saving…");
    window.AdminAuth.confirmReset(resetCode, pw)
      .then(function () {
        resetCode = "";
        clearResetParams();
        showAuthPanel("login");
        setFormStatus("login-status", "Password updated. Sign in with your new password.", true);
        document.getElementById("admin-password").value = "";
      })
      .catch(function (err) {
        setFormStatus("reset-status", (err && err.message) || "Could not update the password.", false);
      })
      .then(function () {
        resetInFlight = false;
        setBusy(btn, false, "Save new password", "Saving…");
      });
  });

  document.getElementById("logout-btn").addEventListener("click", function () {
    var auth = window.AdminAuth;
    if (!auth || typeof auth.logout !== "function") {
      location.reload();
      return;
    }
    auth.logout().then(
      function () {
        location.reload();
      },
      function () {
        location.reload();
      }
    );
  });

  document.querySelectorAll(".admin-nav button").forEach(function (btn) {
    btn.addEventListener("click", function () {
      document.querySelectorAll(".admin-nav button").forEach(function (b) {
        b.classList.toggle("is-active", b === btn);
      });
      var id = btn.getAttribute("data-panel");
      document.querySelectorAll(".admin-panel").forEach(function (panel) {
        panel.classList.toggle("is-active", panel.id === "panel-" + id);
      });
    });
  });

  document.getElementById("form-hero").addEventListener("submit", function (e) {
    e.preventDefault();
    data.site.logo = document.getElementById("site-logo").value.trim();
    data.site.title = document.getElementById("site-title").value.trim();
    data.site.personName = document.getElementById("site-name").value.trim();
    data.hero.kicker = document.getElementById("hero-kicker").value.trim();
    data.hero.titleLine1 = document.getElementById("hero-line1").value.trim();
    data.hero.titleLine2 = document.getElementById("hero-line2").value.trim();
    data.hero.subStatic = document.getElementById("hero-sub").value.trim();
    data.hero.typedPhrase = document.getElementById("hero-typed-phrase").value.trim();
    data.hero.introBefore = document.getElementById("hero-before").value.trim();
    data.hero.introAfter = document.getElementById("hero-after").value.trim();
    if (commit("hero")) status("hero", "Saved. Refresh the public site to see it.", true);
  });

  document.getElementById("add-highlight").addEventListener("click", function () {
    data.about.highlights = data.about.highlights || [];
    data.about.highlights.push("");
    renderHighlights();
  });

  document.getElementById("about-photo-file").addEventListener("change", function (e) {
    var file = e.target.files[0];
    readFileAsImage(file).then(function (url) {
      data.about.photo = url;
      document.getElementById("about-photo").value = url.indexOf("data:") === 0 ? "(uploaded image)" : url;
      updateThumb("about-photo-preview", url);
    });
  });

  document.getElementById("form-about").addEventListener("submit", function (e) {
    e.preventDefault();
    var photoVal = document.getElementById("about-photo").value.trim();
    if (photoVal && photoVal !== "(uploaded image)") data.about.photo = photoVal;
    data.about.photoAlt = document.getElementById("about-photo-alt").value.trim();
    data.about.lead = document.getElementById("about-lead").value.trim();
    if (commit("about")) status("about", "Saved.", true);
  });

  document.getElementById("add-skill").addEventListener("click", function () {
    data.skills.items = data.skills.items || [];
    data.skills.items.push({ name: "", subtitle: "", tags: [], certificate: "", certificateCaption: "" });
    renderSkills();
  });

  document.getElementById("form-skills").addEventListener("submit", function (e) {
    e.preventDefault();
    data.skills.heading = document.getElementById("skills-heading-input").value.trim();
    data.skills.sub = document.getElementById("skills-sub-input").value.trim();
    if (commit("skills")) status("skills", "Saved.", true);
  });

  document.getElementById("add-work").addEventListener("click", function () {
    openWorkEditor(-1);
  });
  document.getElementById("work-back").addEventListener("click", showList);

  document.getElementById("work-image-file").addEventListener("change", function (e) {
    readFileAsImage(e.target.files[0]).then(function (url) {
      document.getElementById("work-image").value = url.indexOf("data:") === 0 ? "(uploaded image)" : url;
      document.getElementById("work-image").dataset.upload = url;
      updateThumb("work-image-preview", url);
    });
  });

  document.getElementById("add-gallery").addEventListener("click", function () {
    var root = document.getElementById("gallery-list");
    var items = root._items || [];
    items.push({ src: "", alt: "", caption: "" });
    renderGallery(items);
  });

  document.getElementById("form-work").addEventListener("submit", function (e) {
    e.preventDefault();
    try {
    var title = document.getElementById("work-title").value.trim();
    if (!title) {
      status("work-editor", "Title is required.", false);
      return;
    }
    var imageField = document.getElementById("work-image");
    var image = imageField.dataset.upload || imageField.value.trim();
    if (image === "(uploaded image)") image = imageField.dataset.upload || "";
    var existing = editingIndex >= 0 ? data.projects[editingIndex] : null;
    var others = data.projects.filter(function (_, i) {
      return i !== editingIndex;
    });
    var id = (existing && existing.id) || store.uniqueId(title, others);
    var project = {
      id: id,
      title: title,
      cardDesc: document.getElementById("work-card-desc").value.trim(),
      tools: document.getElementById("work-tools").value.trim(),
      meta: document.getElementById("work-meta").value.trim(),
      image: image,
      imageAlt: document.getElementById("work-image-alt").value.trim(),
      overview: document.getElementById("work-overview").value.trim(),
      features: document
        .getElementById("work-features")
        .value.split("\n")
        .map(function (line) {
          return line.trim();
        })
        .filter(Boolean),
      software: document.getElementById("work-software").value.trim(),
      galleryHeading: document.getElementById("work-gallery-heading").value.trim(),
      galleryLead: document.getElementById("work-gallery-lead").value.trim(),
      gallery: collectGallery(),
      liveUrl: document.getElementById("work-live").value.trim(),
      sourceUrl: document.getElementById("work-source").value.trim(),
      model: document.getElementById("work-model").value,
    };
    var prevProjects = data.projects.slice();
    if (editingIndex < 0) data.projects.unshift(project);
    else data.projects[editingIndex] = project;
    if (!commit("work-editor")) {
      data.projects = prevProjects;
      return;
    }
    delete imageField.dataset.upload;
    status("work-editor", "Work saved. It now shows on the homepage.", true);
    renderWorks();
    setTimeout(showList, 500);
    } catch (err) {
      status("work-editor", "Could not save: " + ((err && err.message) || "unknown error"), false);
    }
  });

  document.getElementById("form-contact").addEventListener("submit", function (e) {
    e.preventDefault();
    data.contact.intro = document.getElementById("contact-intro").value.trim();
    data.contact.email = document.getElementById("contact-email").value.trim();
    data.contact.linkedinUrl = document.getElementById("contact-linkedin").value.trim();
    data.contact.linkedinLabel = document.getElementById("contact-linkedin-label").value.trim();
    data.contact.whatsappDigits = document.getElementById("contact-wa").value.replace(/\D/g, "");
    data.contact.whatsappDisplay = document.getElementById("contact-wa-display").value.trim();
    if (commit("contact")) status("contact", "Saved.", true);
  });

  document.getElementById("shrink-images").addEventListener("click", function () {
    var btn = this;
    var holders = [];
    (function walk(o) {
      if (!o || typeof o !== "object") return;
      Object.keys(o).forEach(function (k) {
        var v = o[k];
        if (typeof v === "string") {
          if (v.indexOf("data:image") === 0 && v.length > TARGET_CHARS) holders.push([o, k]);
        } else {
          walk(v);
        }
      });
    })(data);
    if (!holders.length) {
      status("settings", "Stored images are already small.", true);
      return;
    }
    btn.disabled = true;
    status("settings", "Shrinking " + holders.length + " images…", true);
    var before = JSON.stringify(data).length;
    var chain = Promise.resolve();
    holders.forEach(function (h) {
      chain = chain.then(function () {
        return shrinkDataUrl(h[0][h[1]]).then(function (u) {
          if (u.length < h[0][h[1]].length) h[0][h[1]] = u;
        });
      });
    });
    chain
      .then(function () {
        btn.disabled = false;
        if (commit("settings")) {
          status(
            "settings",
            "Shrunk " + holders.length + " images: " + mb(before) + " MB → " + mb(JSON.stringify(data).length) + " MB.",
            true
          );
          renderWorks();
        }
      })
      .catch(function () {
        btn.disabled = false;
        status("settings", "Could not shrink the images.", false);
      });
  });

  document.getElementById("publish-site").addEventListener("click", function () {
    if (!isSignedIn()) return;
    var btn = this;
    var token = document.getElementById("github-token").value.trim();
    if (!token) {
      status("publish", "Paste your GitHub token first.", false);
      return;
    }
    setBusy(btn, true, "Publish to website", "Publishing…");
    window.PortfolioPublish(data, token, function (msg) {
      status("publish", msg, true);
    })
      .then(function (result) {
        (function walk(o) {
          Object.keys(o).forEach(function (k) {
            var v = o[k];
            if (typeof v === "string") {
              if (result.map[v]) o[k] = result.map[v];
            } else if (v && typeof v === "object") walk(v);
          });
        })(data);
        data.publishedAt = result.publishedAt;
        if (commit("publish")) {
          fillAll();
          renderWorks();
          status("publish", "Published. The website updates in 1–2 minutes; images may look missing until then.", true);
        }
      })
      .catch(function (err) {
        status("publish", err.message || "Could not publish.", false);
      })
      .then(function () {
        setBusy(btn, false, "Publish to website", "Publishing…");
      });
  });

  document.getElementById("export-json").addEventListener("click", function () {
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "portfolio-content.json";
    a.click();
    URL.revokeObjectURL(a.href);
    status("settings", "Backup downloaded.", true);
  });

  document.getElementById("import-json-btn").addEventListener("click", function () {
    document.getElementById("import-json").click();
  });

  document.getElementById("import-json").addEventListener("change", function (e) {
    var file = e.target.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var parsed = JSON.parse(String(reader.result || ""));
        if (!parsed || !Array.isArray(parsed.projects)) throw new Error("Invalid file");
        var beforeImport = data;
        data = parsed;
        if (!commit("settings")) {
          data = beforeImport;
          return;
        }
        fillAll();
        renderWorks();
        status("settings", "Imported. Content updated.", true);
      } catch (err) {
        status("settings", "Could not import that file.", false);
      }
    };
    reader.readAsText(file);
  });

  document.getElementById("form-password").addEventListener("submit", function (e) {
    e.preventDefault();
    if (!isSignedIn()) return;
    var a = document.getElementById("new-password").value;
    var b = document.getElementById("new-password-2").value;
    var issue = passwordIssue(a);
    if (issue) {
      status("settings", issue, false);
      return;
    }
    if (a !== b) {
      status("settings", "Passwords do not match.", false);
      return;
    }
    window.AdminAuth.changePassword(a)
      .then(function () {
        document.getElementById("form-password").reset();
        status("settings", "Password updated for your Firebase admin account.", true);
      })
      .catch(function (err) {
        status("settings", (err && err.message) || "Could not change the password.", false);
      });
  });

  document.getElementById("reset-content").addEventListener("click", function () {
    if (!isSignedIn()) return;
    if (!confirm("Reset all content to the original portfolio? This cannot be undone unless you exported a backup.")) {
      return;
    }
    data = store.reset();
    draftStore("readwrite", function (os) {
      return os.delete("data");
    });
    fillAll();
    renderWorks();
    showList();
    status("settings", "Content reset to original.", true);
  });

  waitForAuth(function (auth) {
    if (!auth || !auth.isConfigured()) {
      showAuthPanel("login");
      setFormStatus(
        "login-status",
        "Authentication is not configured yet. Add your Firebase values in js/firebase-config.js.",
        false
      );
      return;
    }
    if (auth.initError) {
      showAuthPanel("login");
      setFormStatus(
        "login-status",
        "Firebase failed to start. Check js/firebase-config.js and the browser console.",
        false
      );
      return;
    }

    var params = new URLSearchParams(window.location.search);
    if (params.get("mode") === "resetPassword" && params.get("oobCode")) {
      resetCode = params.get("oobCode");
      showAuthPanel("reset");
      setBusy(document.getElementById("reset-submit"), true, "Save new password", "Checking link…");
      auth
        .verifyReset(resetCode)
        .then(function () {
          setFormStatus("reset-status", "Link verified. Choose a new password.", true);
        })
        .catch(function (err) {
          resetCode = "";
          showAuthPanel("login");
          setFormStatus("login-status", (err && err.message) || "This reset link is invalid or has expired.", false);
          clearResetParams();
        })
        .then(function () {
          setBusy(document.getElementById("reset-submit"), false, "Save new password", "Checking link…");
        });
      return;
    }

    auth.onUser(function (user) {
      if (user) {
        showAdmin();
        return;
      }
      if (resetCode) return;
      if (recoverForm && !recoverForm.classList.contains("hidden")) return;
      if (resetForm && !resetForm.classList.contains("hidden")) return;
      showAuthPanel("login");
    });
  });
})();
