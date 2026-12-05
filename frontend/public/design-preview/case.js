const records = [
  {
    id: 'E1', time: '09:42', source: 'Release log', title: 'Version 2.8.1 deployed',
    summary: 'The Customer Portal API rollout completed in production.',
    detail: 'The release record confirms the version and completion time. It contains no evidence about which change affected authentication.',
  },
  {
    id: 'E2', time: '09:46', source: 'API gateway', title: 'Unauthorized responses increased',
    summary: 'The first elevated minute appeared four minutes after the rollout.',
    detail: 'HTTP 401 responses reached 8.4% of requests in the 09:46–09:51 UTC window. The previous comparison window was 0.7%. The aggregate does not identify affected clients.',
  },
  {
    id: 'E3', time: '09:51', source: 'Alert history', title: 'Identity team notified',
    summary: 'The gateway alert opened an investigation for the Identity team.',
    detail: 'The alert fired after five minutes above the threshold. Delivery was recorded. The evidence contains no correction or post-fix verification.',
  },
]

const answers = {
  cause: {
    text: 'The 401 rate rose four minutes after version 2.8.1 went live. That establishes timing. The evidence here does not establish a cause. Compare the authentication settings for both releases and check which clients received 401s.',
    refs: ['E1', 'E2'],
  },
  impact: {
    text: 'The gateway recorded an 8.4% unauthorized response rate, compared with 0.7% in the previous window. The sample does not include a count of unique users or failed sessions.',
    refs: ['E2'],
  },
  verification: {
    text: 'This case is still open. The latest recorded action is a notification to the Identity team. To verify recovery, record the remediation, repeat a known-good sign-in and compare a fresh gateway window with the baseline.',
    refs: ['E2', 'E3'],
  },
  scope: {
    text: 'This preview can answer questions about the release, the 401 rate and recovery using the three records in this case. Try “What changed?” or “Has HavoSec fixed it?”',
    refs: [],
  },
}

function findAnswer(question) {
  if (/solv|fix|verif|recover|next step|remediat|closed/i.test(question)) return answers.verification
  if (/caus|why|chang|deploy|version|release|when|happen/i.test(question)) return answers.cause
  if (/impact|affect|user|rate|401|many|how bad|scope/i.test(question)) return answers.impact
  return answers.scope
}

function transcript(target, messages) {
  target.replaceChildren()
  for (const message of messages) {
    const article = document.createElement('article')
    const sender = document.createElement('small')
    sender.textContent = message.from
    const body = document.createElement('p')
    body.textContent = message.text
    article.append(sender, body)
    for (const id of message.refs || []) {
      const source = records.find(record => record.id === id)
      const link = document.createElement('button')
      link.type = 'button'
      link.className = 'text-button'
      link.dataset.source = id
      link.textContent = id + ' · ' + source.source
      article.append(link)
    }
    target.append(article)
  }
  target.scrollTop = target.scrollHeight
}

export function renderCase(root, state, go) {
  const current = state.previewInvestigation ||= {
    tab: 'timeline',
    source: null,
    reviewRequested: false,
    messages: [{
      from: 'HavoSec',
      text: 'The latest release and the rise in 401 responses are close in time. The cause remains unconfirmed.',
      refs: ['E1', 'E2'],
    }],
  }
  root.innerHTML = `
    <header class="masthead">
      <div><p class="eyebrow">Defense / Investigation</p>
        <h1>Elevated 401 responses</h1>
        <p class="subtitle">Customer Portal API <span aria-hidden="true">·</span> Production <span aria-hidden="true">·</span> Identity team</p>
      </div>
      <button class="secondary" data-back>Back to assets</button>
    </header>
    <div class="case-grid">
      <section class="case-main" aria-label="Incident records">
        <div class="panel-heading"><div>
          <p class="section-label">Case record</p><h2>Investigation history</h2>
        </div><span class="badge warning">Investigating</span></div>
        <div class="filters" aria-label="Case views">
          <button data-tab="timeline">Timeline</button>
          <button data-tab="evidence">Evidence (3)</button>
        </div>
        <div data-records></div>
        <div class="status-line">
          <h3>Recovery verification</h3>
          <p data-verification-status aria-live="polite"></p>
          <button class="secondary" data-request>Request verification</button>
        </div>
      </section>
      <aside class="assistant-pane" aria-label="Investigation assistant">
        <div class="panel-heading"><div>
          <p class="eyebrow">Case assistant</p><h2>Ask HavoSec</h2>
        </div></div>
        <p class="muted">Sample answers grounded in this case’s three evidence records.</p>
        <div class="chat-log" role="log" aria-label="Case conversation" tabindex="0"></div>
        <div class="filters" aria-label="Suggested questions">
          <button data-question="What changed?">What changed?</button>
          <button data-question="Has HavoSec fixed it?">Has HavoSec fixed it?</button>
        </div>
        <form class="chat-input">
          <input type="text" aria-label="Question about this case" maxlength="500" placeholder="Ask about this case…" required>
          <button class="primary" type="submit">Ask</button>
        </form>
      </aside>
    </div>`

  const log = root.querySelector('.chat-log')
  const input = root.querySelector('.chat-input input')
  const recordPanel = root.querySelector('[data-records]')
  function showRecords() {
    for (const button of root.querySelectorAll('[data-tab]')) {
      button.setAttribute('aria-pressed', String(button.dataset.tab === current.tab))
    }
    if (current.tab === 'evidence') {
      recordPanel.innerHTML = '<ul class="evidence-list">' + records.map(record =>
        `<li><details id="case-${record.id}" ${current.source === record.id ? 'open' : ''}>
          <summary><strong>${record.id} · ${record.source}</strong> <span class="muted">${record.time} UTC</span></summary>
          <p>${record.detail}</p></details></li>`
      ).join('') + '</ul>'
    } else {
      recordPanel.innerHTML = '<ol class="timeline">' + records.map(record =>
        `<li><time>${record.time} UTC</time><div><h3>${record.title}</h3><p>${record.summary}</p>
          <button class="text-button" data-source="${record.id}">${record.id} · ${record.source}</button></div></li>`
      ).join('') + '</ol>'
    }
  }
  function showVerification() {
    root.querySelector('[data-verification-status]').textContent = current.reviewRequested
      ? 'Verification requested in this preview. A fresh sign-in check and a post-fix gateway window are still needed.'
      : 'Awaiting evidence of a fix and a fresh check of the gateway response rate.'
    root.querySelector('[data-request]').hidden = current.reviewRequested
  }
  function ask(question) {
    if (!question.trim()) return
    current.messages.push({ from: 'You', text: question.trim() }, { from: 'HavoSec', ...findAnswer(question) })
    transcript(log, current.messages)
    input.value = ''
    input.focus()
  }
  showRecords()
  showVerification()
  transcript(log, current.messages)
  const container = root.querySelector('.case-grid')
  container.onclick = event => {
    const button = event.target.closest('button')
    if (!button) return
    if (button.dataset.source) {
      current.tab = 'evidence'
      current.source = button.dataset.source
      showRecords()
      root.querySelector('#case-' + current.source + ' summary').focus()
    } else if (button.dataset.tab) {
      current.tab = button.dataset.tab
      showRecords()
    } else if (button.dataset.question) {
      ask(button.dataset.question)
    } else if (button.hasAttribute('data-request')) {
      current.reviewRequested = true
      showVerification()
    }
  }
  root.querySelector('[data-back]').onclick = () => go('overview')
  root.querySelector('.chat-input').onsubmit = event => {
    event.preventDefault()
    ask(input.value)
  }
}
