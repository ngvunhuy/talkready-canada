// Presentation only: a calm "offline" chip in the header. The app works the same offline.
const chip = document.getElementById("net");
const sync = () => { if (chip) chip.hidden = navigator.onLine !== false; };
window.addEventListener("online", sync);
window.addEventListener("offline", sync);
sync();
