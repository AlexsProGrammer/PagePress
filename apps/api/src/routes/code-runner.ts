// The frame in which the builder runs the code of a Code Block on "Run". It has its own, opaque
// origin (sandbox), so the code cannot reach the admin, its API or its cookies. It only does
// something when the page that frames it sends code

import type { FastifyInstance } from 'fastify';

/** Sent instead of the admin's policy, which does not allow inline scripts */
export const CODE_RUNNER_POLICY = [
  'sandbox allow-scripts',
  "default-src 'none'",
  "script-src 'unsafe-inline' https:",
  "style-src 'unsafe-inline' https:",
  'img-src https: data:',
  'font-src https: data:',
  'media-src https: data:',
  'connect-src https:',
  "frame-ancestors 'self'",
].join('; ');

const PAGE = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Code result</title></head>
<body>
<script>
(function () {
  function log(level, args) {
    var text = Array.prototype.map.call(args, function (value) {
      try { return typeof value === 'string' ? value : JSON.stringify(value); } catch (e) { return String(value); }
    }).join(' ');
    parent.postMessage({ type: 'pp-runner-log', level: level, text: text }, '*');
  }
  ['log', 'info', 'warn', 'error'].forEach(function (level) {
    console[level] = function () { log(level, arguments); };
  });
  window.addEventListener('error', function (e) { log('error', [e.message]); });
  window.addEventListener('message', function (e) {
    if (e.source !== parent || !e.data || e.data.type !== 'pp-run') return;
    var style = document.createElement('style');
    style.textContent = e.data.css;
    document.head.appendChild(style);
    var root = document.createElement('div');
    root.innerHTML = e.data.html;
    document.body.appendChild(root);
    var script = document.createElement('script');
    script.textContent = e.data.javascript;
    document.body.appendChild(script);
  });
  parent.postMessage({ type: 'pp-runner-ready' }, '*');
})();
</script>
</body>
</html>
`;

export async function codeRunnerRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.get('/code-runner', async (_request, reply) => reply
    .header('Content-Security-Policy', CODE_RUNNER_POLICY)
    .type('text/html; charset=utf-8')
    .send(PAGE));
}
