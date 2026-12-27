(function () {
  var key = window.POSTHOG_KEY;
  var host = window.POSTHOG_HOST;
  var isDevelopment = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname);

  // Eventos de funil: window.phTrack(nome, props). Ficam em fila até o PostHog carregar (só carrega com consentimento).
  var queue = [];
  window.phTrack = function (name, props) {
    props = props || {};
    if (window.posthog && window.posthog.capture) window.posthog.capture(name, props);
    else if (queue.length < 100) queue.push([name, props]);
  };
  // Cliques em elementos com data-ph="nome" (botões Buy ticket), com data-ph-src="onde"
  document.addEventListener("click", function (e) {
    var el = e.target.closest && e.target.closest("[data-ph]");
    if (!el) return;
    window.phTrack(el.getAttribute("data-ph"), { src: el.getAttribute("data-ph-src") || undefined, page: location.pathname, lang: document.documentElement.lang || undefined });
  });

  if (!key || !host) {
    if (isDevelopment) {
      var variable = !key ? "POSTHOG_KEY" : "POSTHOG_HOST";
      console.error(variable + " variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once " + variable + " is configured");
    }
    return;
  }

  var consent = null;
  try { consent = localStorage.getItem("cookie-consent"); } catch (e) {}
  if (consent !== "accepted") {
    document.addEventListener("cookie-consent", function (e) { if (e.detail === "accepted") load(); });
    return;
  }
  load();

  function load() {
  import("https://esm.sh/posthog-js")
    .then(function (module) {
      var posthog = module.default;
      posthog.init(key, {
        api_host: host,
        capture_pageview: "history_change"
      });
      window.posthog = posthog;
      queue.splice(0).forEach(function (q) { posthog.capture(q[0], q[1]); });
    })
    .catch(function (error) {
      if (isDevelopment) console.error("PostHog failed to initialize", error);
    });
  }
})();
