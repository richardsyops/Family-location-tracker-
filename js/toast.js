const region = document.getElementById('toast-region');
const queue = [];
let active = [];
let sequence = 0;
function render() {
  if (!region) return;
  region.replaceChildren();
  active.forEach((item) => {
    const node = document.createElement('div');
    node.className = 'toast-item toast-' + item.type;
    node.textContent = item.message;
    node.setAttribute('role', item.type === 'alert' ? 'alert' : 'status');
    region.appendChild(node);
  });
}
function drain() {
  while (active.length < 4 && queue.length) {
    const item = queue.shift();
    active.push(item);
    window.setTimeout(() => {
      active = active.filter((entry) => entry.id !== item.id);
      render();
      drain();
    }, item.duration);
  }
  render();
}
export function showToast(message, options = {}) {
  if (!region || !message) return;
  queue.push({ id: ++sequence, message: String(message), type: options.type || 'info', duration: options.duration || 4500 });
  drain();
}
window.addEventListener('family-tracker:toast', (event) => showToast(event.detail?.message, event.detail || {}));
