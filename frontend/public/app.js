// Placeholder page logic. Kept in its own file because the gateway's
// Content-Security-Policy blocks inline scripts (script-src 'self').
// API values are inserted as text, never as HTML, so an event title
// cannot inject markup or scripts (XSS).
const list = document.getElementById('events');
const served = document.getElementById('served');

function show(items) {
  list.replaceChildren(...items.map((e) => {
    const li = document.createElement('li');
    const title = document.createElement('strong');
    title.textContent = e.title;
    li.append(title, ` · ${e.date} · ${e.venue} · ${e.seats_left} seats left`);
    return li;
  }));
}

fetch('/api/events')
  .then((r) => {
    served.textContent = 'Served by replica: ' + (r.headers.get('X-Served-By') || '?');
    return r.json();
  })
  .then(show)
  .catch(() => {
    const li = document.createElement('li');
    li.textContent = 'API not reachable';
    list.replaceChildren(li);
  });
