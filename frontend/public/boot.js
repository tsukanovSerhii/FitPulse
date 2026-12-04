// Start screen with a loading percentage until the app takes over (LoadingIndicator in the app).
// A file, not an inline script, so the Content-Security-Policy can forbid inline scripts entirely.
;(function () {
  var screen = document.getElementById('boot')
  var root = document.getElementById('root')
  if (!screen) return
  // A prerendered page already shows its content
  if (!root || root.firstElementChild) {
    screen.remove()
    return
  }

  var meter = screen.querySelector('[role="progressbar"]')
  var num = screen.querySelector('[data-boot-num]')
  var bar = screen.querySelector('[data-boot-bar]')
  var note = screen.querySelector('[data-boot-note]')
  var retry = screen.querySelector('[data-boot-retry]')
  var startedAt = performance.now()
  var shown = 0
  var goal = 0
  var attached = false
  var finished = false
  var failed = false
  var revealed = false

  function noteFor(percent) {
    if (percent < 35) return 'Завантажуємо застосунок'
    if (percent < 85) return 'Готуємо сторінку'
    return 'Майже готово'
  }

  function frame(now) {
    if (failed) return
    // Ready before the screen showed: nothing to count up, the page appears straight away
    if (finished && !revealed) return close()
    // Creeps forward on its own: up to the share of the scripts before the app reports, a little past it after
    var creep = Math.min(attached ? 90 : 35, 90 * (1 - Math.exp(-(now - startedAt) / 4000)))
    var target = finished ? 100 : Math.min(97, Math.max(goal, creep))
    shown += (target - shown) * (finished ? 0.5 : 0.08)
    if (finished && shown > 99.5) shown = 100
    var percent = Math.round(shown)
    num.textContent = percent
    bar.style.transform = 'scaleX(' + shown / 100 + ')'
    meter.setAttribute('aria-valuenow', percent)
    var text = noteFor(percent)
    if (note.textContent !== text) note.textContent = text
    if (shown < 100) requestAnimationFrame(frame)
    else close()
  }

  function close() {
    delete window.__fitpulseBoot
    screen.classList.add('boot-out')
    setTimeout(function () {
      screen.remove()
    }, 250)
  }

  // Nothing will take over: say so instead of a screen stuck at some percent
  function fail() {
    if (attached || failed) return
    failed = true
    reveal()
    screen.classList.add('boot-failed')
    note.textContent = 'Не вдалося завантажити застосунок. Перевірте з’єднання або вимкніть блокувальник реклами для цього сайту'
    retry.hidden = false
    retry.focus()
  }

  retry.addEventListener('click', function () {
    location.reload()
  })
  // Load errors do not bubble, but they reach the window on the way down
  window.addEventListener(
    'error',
    function (event) {
      var el = event.target
      if (el && (el.tagName === 'SCRIPT' || (el.tagName === 'LINK' && /stylesheet|modulepreload/.test(el.rel)))) fail()
    },
    true,
  )
  setTimeout(fail, 30000)

  window.__fitpulseBoot = {
    progress: function (percent) {
      attached = true
      goal = Math.max(goal, percent)
    },
    done: function () {
      attached = true
      finished = true
    },
  }

  // Only a wait long enough to notice gets the percentage; the background is there from the first frame
  function reveal() {
    revealed = true
    screen.classList.add('boot-on')
  }
  setTimeout(function () {
    if (!finished) reveal()
  }, 300)

  screen.hidden = false
  requestAnimationFrame(frame)
})()
