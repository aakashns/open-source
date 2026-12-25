const demo = document.getElementById("demo")
const words = document.getElementById("words")
const statusLine = document.getElementById("status")
const scene = document.querySelector(".scene")
demo.hidden = false

demo.addEventListener("click", () => {
  demo.disabled = true
  words.hidden = true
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
