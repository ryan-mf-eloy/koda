import { ipcRenderer } from 'electron';

/** The channels of `src/main/computer/surface.ts`. */
const TEXT = 'koda:sign-text';
const DRAWN = 'koda:sign-drawn';
const OVER = 'koda:sign-over';
const STOP = 'koda:sign-stop';

interface Words {
  title: string;
  action: string;
  stop: string;
  hint: string;
}

/** The sign of computer use (L23 §5.7). Its page has no script and gets no function. */
const text = document.createElement('p');
const hint = document.createElement('span');
const button = document.createElement('button');
text.id = 'text';
text.setAttribute('role', 'status');
hint.id = 'hint';
button.type = 'button';
button.dataset['main'] = '';
// Any click stops, also one that a program made: stopping harms nobody.
button.addEventListener('click', () => {
  button.disabled = true;
  ipcRenderer.send(STOP);
});

let over = false;
window.addEventListener('mousemove', ({ clientX, clientY }) => {
  const box = button.getBoundingClientRect();
  const now =
    clientX >= box.left && clientX <= box.right && clientY >= box.top && clientY <= box.bottom;
  if (now === over) return;
  over = now;
  ipcRenderer.send(OVER, over);
});
document.addEventListener('mouseleave', () => {
  if (!over) return;
  over = false;
  ipcRenderer.send(OVER, false);
});

ipcRenderer.on(TEXT, (_event, words: Words) => {
  text.textContent = words.action ? `${words.title} · ${words.action}` : words.title;
  text.title = text.textContent;
  hint.textContent = words.hint;
  button.textContent = words.stop;
  if (!text.isConnected) document.body.append(text, hint, button);
  ipcRenderer.send(DRAWN);
});
