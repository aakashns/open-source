// The production release check switches on the badge only when the listing exists.
fetch("/store.json", { cache: "no-cache" })
  .then(response => response.ok && response.json())
  .then(store => {
    if (store.id === 6852057405) {
      document.querySelector("#coming").hidden = true
      document.querySelector("#store").hidden = false
    }
  })
  .catch(() => {}) // Keep the setup link available offline.

const button = document.querySelector("#demo")
const clip = document.querySelector("audio")
const scene = document.querySelector(".scene")
const words = document.querySelector("#words")
const statusLine = document.querySelector("#status")
const timer = scene.querySelector("time")
const bars = [...scene.querySelectorAll(".wave i")]
const reduced = matchMedia("(prefers-reduced-motion: reduce)")
const levels = bars.map(() => 0)
const peaks = bars.map(bar => parseFloat(getComputedStyle(bar).height))
let frame
let activeRun
let previousTime = 0

// Generated from the spoken section of demo.mp3 at 30 Hz, using Recorder.level().
// Driving the UI from the media clock also keeps it in sync across playback stalls.
const samples = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 74, 27, 0, 0, 58, 24, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 100, 100, 100, 100, 79, 100, 100, 100, 100, 100, 97, 84, 76, 80, 97, 100, 100, 100, 89, 55, 48, 100, 98, 93, 90, 86, 61, 4, 0, 0, 0, 97, 100, 100, 100, 73, 71, 78, 92, 100, 100, 16, 90, 100, 100, 100, 90, 55, 0, 64, 48, 100, 100, 100, 100, 98, 100, 97, 97, 98, 89, 86, 76, 75, 76, 51, 90, 96, 97, 88, 35, 0, 0, 0, 0, 0, 0, 0, 70, 54, 1, 0, 50, 51]

function phase(name, message) {
  if (scene.dataset.phase === name) return
  scene.dataset.phase = name
  statusLine.textContent = message
}

function draw() {
  const t = clip.currentTime
  if (t < 0.34) phase("start", "Tap Fn to start recording")
  else if (t < 0.48) phase("down", "Fn pressed")
  else if (t < 3.49) phase("record", "Recording the example…")
  else if (t < 3.63) phase("stop", "Tap Fn again to paste and press Return")
  else phase("process", "Transcribing and submitting…")

  if (t >= 0.48 && t < 3.63) {
    timer.textContent = "0:0" + Math.floor(t - 0.48)
    if (!reduced.matches) {
      const level = (samples[Math.floor(t * 30)] || 0) / 100
      const elapsed = (t - previousTime) * 30
      bars.forEach((bar, i) => {
        const response = (level > levels[i] ? 0.32 : 0.15) * (i % 2 ? 0.65 : 1)
        levels[i] += (level - levels[i]) * (1 - (1 - response) ** elapsed)
        bar.style.height = (3 + (peaks[i] - 3) * levels[i]) + "px"
      })
    }
  }
  previousTime = t
  frame = requestAnimationFrame(draw)
}

function finish(message) {
  activeRun = null
  cancelAnimationFrame(frame)
  clip.pause()
  words.hidden = false
  button.lastChild.textContent = " Replay demo"
  button.firstElementChild.textContent = "▶"
  phase("pasted", message)
}

clip.addEventListener("error", () => {
  if (activeRun) finish("Audio unavailable · Try playing the demo again")
})
clip.addEventListener("ended", () => finish("Pasted and pressed Return · “I’ll bring coffee and a couple of croissants.”"))
button.hidden = false
button.addEventListener("click", async () => {
  if (activeRun) {
    finish("Demo stopped · Play again anytime")
    return
  }
  const run = Symbol()
  activeRun = run
  button.lastChild.textContent = " Stop demo"
  button.firstElementChild.textContent = "■"
  words.hidden = true
  levels.fill(0)
  bars.forEach(bar => bar.style.removeProperty("height"))
  previousTime = clip.currentTime = 0
  phase("start", "Tap Fn to start recording")
  if (scene.getBoundingClientRect().bottom > innerHeight - 40) {
    scene.scrollIntoView({ block: "center", behavior: reduced.matches ? "instant" : "smooth" })
  }
  try {
    await clip.play()
    if (activeRun === run) draw()
  } catch {
    if (activeRun === run) finish("Audio unavailable · Try playing the demo again")
  }
})
