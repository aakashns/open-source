const demo = document.getElementById("demo")
const words = document.getElementById("words")
const statusLine = document.getElementById("status")
const scene = document.querySelector(".scene")
demo.hidden = false

demo.addEventListener("click", () => {
  demo.disabled = true
  words.hidden = true
  const timer = scene.querySelector("time")
  timer.textContent = "0:00"
  setTimeout(() => { timer.textContent = "0:01" }, 1000)
  setTimeout(() => { timer.textContent = "0:02" }, 2000)
  scene.classList.add("playing")
  statusLine.textContent = "Listening to an example…"
  setTimeout(() => {
    scene.classList.remove("playing")
    statusLine.textContent = "Transcribing…"
  }, 2200)
  setTimeout(() => {
    words.hidden = false
    statusLine.textContent = "Pasted at the cursor · Replay the demo anytime"
    demo.disabled = false
  }, 2850)
})
