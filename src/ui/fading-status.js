// A status line that fades out after a few seconds (Battle's Reset all confirmation, on both
// views). Any later write through `cancel` (Copy link) stops the fade.
const STATUS_VISIBLE_MS = 4000;
const STATUS_FADE_MS = 600;

export function createFadingStatus(status) {
  let timer = null;
  return {
    show(text) {
      clearTimeout(timer);
      status.classList.remove("fading");
      status.textContent = text;
      timer = setTimeout(() => {
        status.classList.add("fading");
        timer = setTimeout(() => {
          if (status.textContent === text) status.textContent = "";
          status.classList.remove("fading");
        }, STATUS_FADE_MS);
      }, STATUS_VISIBLE_MS);
    },
    cancel() {
      clearTimeout(timer);
      status.classList.remove("fading");
    },
  };
}
