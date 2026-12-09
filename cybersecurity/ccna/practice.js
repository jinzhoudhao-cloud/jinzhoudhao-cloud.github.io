const storageKey = 'jinzhou-ccna-exam-progress-v1';
const $ = selector => document.querySelector(selector);
const stage = $('#stage');
const map = $('#map');
const groupControl = $('#group');
const mistakes = $('#mistakes');
const palettes = [
  ['#fff4ed', '#f0dacb', '#a96743'], ['#eff6ff', '#d5e3f7', '#4771a1'],
  ['#f3f0ff', '#e0d8f7', '#7658a1'], ['#edf8f3', '#d3eadf', '#467c6c'],
  ['#fff5f4', '#f1dad8', '#a94d52'], ['#fff9e9', '#eee2bf', '#816a38'],
];
const words = {
  'default gateway': '默认网关', 'link-local': '链路本地', 'subnet mask': '子网掩码',
  subnet: '子网', 'routing table': '路由表', prefix: '前缀', 'data link layer': '数据链路层',
  'transport layer': '传输层', 'network layer': '网络层', 'application layer': '应用层',
  encapsulation: '封装', frame: '帧', packet: '数据包', forwarding: '转发',
  broadcast: '广播', multicast: '多播', unicast: '单播', 'link layer': '链路层',
  endpoint: '终端', throughput: '吞吐量', attenuation: '衰减', latency: '延迟',
  'flow control': '流量控制', 'sequence number': '序列号', 'access control': '访问控制',
  authentication: '身份验证', 'redundancy': '冗余', 'malware': '恶意软件',
};

const groups = await fetch('questions.json').then(response => {
  if (!response.ok) throw Error('Question bank unavailable.');
  return response.json();
}).catch(() => null);

if (!groups) {
  stage.textContent = 'Could not load the questions. Please refresh to retry.';
} else {
  initialize(groups);
}

function el(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function button(label, action, className) {
  const item = el('button', label, className);
  item.type = 'button';
  item.addEventListener('click', action);
  return item;
}

function shuffled(items) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function changedOrder(items, previous) {
  const out = shuffled(items);
  if (out.length > 1 && out.every((value, index) => value === previous?.[index])) {
    out.push(out.shift());
  }
  return out;
}

function addImages(parent, paths = [], label = 'Question exhibit') {
  for (const [index, path] of paths.entries()) {
    const image = el('img', undefined, 'exhibit');
    image.src = path;
    image.alt = `${label} ${index + 1}`;
    parent.append(image);
  }
}

function initialize(bank) {
  const questions = new Map(bank.flat().map(q => [q.number, q]));
  const fresh = () => ({group: 0, attempt: null, results: {}, pending: [], last: {}});
  let state = fresh();
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved && bank[saved.group] && saved.results && saved.last && Array.isArray(saved.pending)) {
      state = saved;
    }
  } catch {
    // Corrupt or unavailable storage starts a new session.
  }
  let reviewIndex = null;
  let mistakeResult = null;

  function save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      $('.storage-note').textContent = 'Browser storage is unavailable. This session cannot be restored after you close the page.';
    }
  }

  function attemptEntry(number, previous) {
    const q = questions.get(number);
    if (q.pairs) {
      return {number, order: changedOrder(q.choices, previous?.order)};
    }
    const variant = ((previous?.variant ?? -1) + 1) % q.sets.length;
    return {number, variant, order: changedOrder(q.sets[variant].map((_, i) => i), previous?.order)};
  }

  function start(practiceOnly = false) {
    const native = practiceOnly ? [] : bank[state.group].map(q => q.number);
    const prior = state.last[state.group];
    const newOrder = changedOrder(native, prior?.native);
    const review = [...new Set(state.pending)].filter(n => questions.has(n) && !native.includes(n));
    const queue = [...newOrder, ...shuffled(review)].map(number => attemptEntry(number, prior?.layout[number]));
    if (!queue.length) return;
    state.attempt = {native: native.length, queue, responses: {}, draft: {}, position: 0, practiceOnly};
    mistakeResult = null;
    if (!practiceOnly) {
      state.last[state.group] = {native: newOrder, layout: Object.fromEntries(queue.map(entry => [entry.number, entry]))};
    }
    reviewIndex = null;
    save();
    render(true);
  }

  function correct(q, entry, response) {
    if (q.pairs) return q.pairs.every(([, answer], index) => response[index] === answer);
    const keys = q.sets[entry.variant].map((option, index) => option.correct ? index : -1).filter(i => i >= 0);
    return response.length === keys.length && keys.every(index => response.includes(index));
  }

  function go(position) {
    state.attempt.position = position;
    save();
    render(true);
  }

  function submit(answer) {
    const a = state.attempt;
    const {queue, position} = a;
    const entry = queue[position];
    const q = questions.get(entry.number);
    const right = correct(q, entry, answer);
    a.responses[entry.number] = {answer, right};
    delete a.draft[entry.number];
    state.pending = state.pending.filter(n => n !== entry.number);
    if (!right) state.pending.push(entry.number);
    const next = queue.findIndex((e, i) => i > position && !a.responses[e.number]);
    const missing = queue.findIndex(e => !a.responses[e.number]);
    if (missing < 0) {
      const outcome = {queue, responses: a.responses, native: a.native, practiceOnly: a.practiceOnly};
      if (a.practiceOnly) mistakeResult = outcome;
      else state.results[state.group] = outcome;
      state.attempt = null;
      reviewIndex = null;
      save();
      render(true);
    } else {
      go(next < 0 ? missing : next);
    }
  }

  function termsFor(question, entry) {
    const options = entryTexts(question, entry);
    const corpus = [question.stem, ...options].join(' ').toLowerCase();
    const matches = Object.entries(words).filter(([term]) => new RegExp(`\\b${term}\\b`).test(corpus));
    if (!matches.length) return null;
    const glossary = el('details');
    glossary.append(el('summary', '中文术语 · Chinese glossary'));
    const list = el('dl');
    for (const [term, meaning] of matches) list.append(el('dt', term), el('dd', meaning));
    glossary.append(list);
    return glossary;
  }

  function entryTexts(question, entry) {
    if (question.pairs) return [...question.pairs.map(([prompt]) => prompt), ...entry.order];
    return entry.order.map(index => question.sets[entry.variant][index].text);
  }

  function addTranslation(parent, question, entry) {
    const panel = el('div', undefined, 'translation');
    panel.hidden = true;
    const glossary = termsFor(question, entry);
    if (glossary) {
      glossary.open = true;
      panel.append(glossary);
    } else {
      panel.append(el('p', '本题没有收录的术语。'));
    }
    const control = button('Chinese glossary', () => {
      panel.hidden = !panel.hidden;
      control.textContent = panel.hidden ? 'Chinese glossary' : 'Hide glossary';
      control.setAttribute('aria-expanded', String(!panel.hidden));
    }, 'translate');
    control.setAttribute('aria-expanded', 'false');
    parent.append(control);
    return panel;
  }

  function renderQuestion() {
    const a = state.attempt;
    const entry = a.queue[a.position];
    const q = questions.get(entry.number);
    const existing = a.draft[q.number] ?? a.responses[q.number]?.answer ?? [];
    const draft = [...existing];
    const top = el('div', undefined, 'question-top');
    const totals = Object.values(a.responses);
    const right = totals.filter(answer => answer.right).length;
    const tools = el('div', undefined, 'question-tools');
    tools.append(el('b', `Correct: ${right}`, 'correct'), el('b', `Incorrect: ${totals.length - right}`, 'incorrect'));
    const translation = addTranslation(tools, q, entry);
    top.append(el('span', `QUESTION ${String(a.position + 1).padStart(2, '0')} / ${a.queue.length}`, 'badge'), tools);
    const progress = el('div', undefined, 'progress');
    const fill = el('i');
    fill.style.width = `${totals.length * 100 / a.queue.length}%`;
    progress.setAttribute('aria-hidden', 'true');
    progress.append(fill);
    stage.append(top, progress);
    if (a.position >= a.native) stage.append(el('p', 'Carry-over review', 'muted'));
    stage.append(el('p', `Original question ${q.number}`, 'source-number'));
    stage.append(el('h2', q.stem, 'question-stem'));
    addImages(stage, q.images);
    stage.append(translation);

    const form = el('form');
    const actions = el('div', undefined, 'quiz-actions');
    const submitButton = el('button', 'Submit answer', 'primary');
    submitButton.type = 'submit';
    function ready() {
      return q.pairs ? q.pairs.every((_, index) => Boolean(draft[index])) : draft.length === q.count;
    }
    function changed() {
      a.draft[q.number] = [...draft];
      submitButton.disabled = !ready();
      save();
    }
    if (q.pairs) {
      form.append(el('p', 'Choose a match for each item. If available, use “Unused” for an item that does not match.'));
      q.pairs.forEach(([prompt], index) => {
        const label = el('label', undefined, 'pair-row');
        const select = el('select');
        select.append(el('option', 'Select a match…'));
        select.options[0].value = '';
        for (const choice of entry.order) {
          const option = el('option', choice);
          option.value = choice;
          select.append(option);
        }
        select.value = draft[index] || '';
        select.addEventListener('change', () => {
          draft[index] = select.value;
          changed();
        });
        label.append(el('span', prompt), select);
        form.append(label);
      });
    } else {
      if (q.count > 1) form.append(el('p', `Select ${q.count} answers.`));
      for (const [position, index] of entry.order.entries()) {
        const option = q.sets[entry.variant][index];
        const label = el('label', undefined, 'quiz-option');
        const [tint, edge, tone] = palettes[(q.number + position) % palettes.length];
        label.style.setProperty('--tint', tint);
        label.style.setProperty('--edge', edge);
        label.style.setProperty('--tone', tone);
        const input = el('input');
        input.type = q.count === 1 ? 'radio' : 'checkbox';
        input.name = 'selection';
        input.checked = draft.includes(index);
        input.addEventListener('change', () => {
          if (q.count === 1) {
            submit([index]);
            return;
          }
          if (input.checked) draft.push(index);
          else draft.splice(draft.indexOf(index), 1);
          changed();
        });
        const letter = el('span', String.fromCharCode(65 + position), 'letter');
        letter.setAttribute('aria-hidden', 'true');
        const body = el('span', option.text, 'option-text');
        addImages(body, option.images, 'Answer option image');
        label.append(input, letter, body);
        form.append(label);
      }
    }
    submitButton.disabled = !ready();
    const previous = button('Previous question', () => go(a.position - 1));
    previous.disabled = a.position === 0;
    actions.append(previous);
    if (q.pairs || q.count > 1) actions.append(submitButton);
    actions.append(el('span', `${totals.length} / ${a.queue.length} answered`, 'muted'));
    if (a.position < a.queue.length - 1) actions.append(button('Next question', () => go(a.position + 1)));
    form.append(actions);
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (ready()) submit([...draft]);
    });
    stage.append(form);
    a.queue.forEach((item, index) => {
      const jump = button(String(index + 1), () => go(index), 'dot');
      jump.setAttribute('aria-label', `Go to question ${index + 1}, original number ${item.number}`);
      if (index === a.position) jump.setAttribute('aria-current', 'step');
      jump.dataset.answered = Boolean(a.responses[item.number]);
      map.append(jump);
    });
  }

  function renderResult(result) {
    if (reviewIndex !== null) {
      const entry = result.queue[reviewIndex];
      const q = questions.get(entry.number);
      const response = result.responses[entry.number];
      stage.append(el('p', `Original question ${q.number} · ${response.right ? 'Correct' : 'Incorrect'}`,
        response.right ? 'correct' : 'incorrect'), el('h2', q.stem, 'question-stem'));
      addImages(stage, q.images);
      if (q.pairs) {
        q.pairs.forEach(([prompt, key], index) => {
          stage.append(el('p', `${prompt} → ${key}${response.answer[index] === key ? '' : ` (you: ${response.answer[index]})`}`));
        });
      } else {
        for (const index of entry.order) {
          const option = q.sets[entry.variant][index];
          const chosen = response.answer.includes(index);
          const line = el('p', `${option.text}${option.correct ? ' · Correct answer' : ''}${chosen ? ' · Your answer' : ''}`,
            option.correct ? 'correct' : chosen ? 'incorrect' : '');
          addImages(line, option.images, 'Answer option image');
          stage.append(line);
        }
      }
      if (q.explanation) stage.append(el('p', q.explanation, 'answer-key'));
      const actions = el('div', undefined, 'quiz-actions');
      actions.append(button('Back to results', () => showReview(null), 'primary'));
      if (reviewIndex > 0) actions.append(button('Previous question', () => showReview(reviewIndex - 1)));
      if (reviewIndex < result.queue.length - 1) actions.append(button('Next question', () => showReview(reviewIndex + 1)));
      stage.append(actions);
      return;
    }

    const scored = result.practiceOnly ? result.queue : result.queue.slice(0, result.native);
    const score = scored.filter(({number}) => result.responses[number].right).length;
    stage.append(el('h2', `Results · ${score} / ${scored.length}`));
    if (!result.practiceOnly && result.queue.length > scored.length) {
      const carry = result.queue.slice(result.native);
      const carryScore = carry.filter(({number}) => result.responses[number].right).length;
      stage.append(el('p', `Carry-over review: ${carryScore} / ${carry.length}`));
    }
    const items = el('div', undefined, 'summary-list');
    result.queue.forEach(({number}, index) => {
      items.append(button(`Q${number} · ${result.responses[number].right ? 'Correct' : 'Review'}`, () => showReview(index)));
    });
    const actions = el('div', undefined, 'quiz-actions');
    if (!result.practiceOnly && state.group < bank.length - 1) actions.append(button('Start next group', () => {
      state.group++;
      start();
    }, 'primary'));
    if (result.practiceOnly) actions.append(button('Back to group', () => {
      mistakeResult = null;
      render(true);
    }));
    else actions.append(button('Retry this group', () => start()));
    stage.append(items, actions);
  }

  function showReview(index) {
    reviewIndex = index;
    render(true);
  }

  function render(focus = false) {
    groupControl.value = String(state.group);
    $('#unit-title').textContent = `Unit ${state.group + 1}`;
    $('#subtitle').textContent = state.attempt
      ? 'Choose an option to save your answer. Use the question map to go to any question.'
      : 'Choose a unit from the unit list.';
    for (const [index, tab] of unitButtons.entries()) {
      if (state.group === index) tab.setAttribute('aria-current', 'step');
      else tab.removeAttribute('aria-current');
    }
    mistakes.hidden = !state.pending.length || Boolean(state.attempt);
    $('#carry').textContent = String(state.pending.length);
    map.replaceChildren();
    stage.replaceChildren();
    if (state.attempt) renderQuestion();
    else if (mistakeResult || state.results[state.group]) renderResult(mistakeResult || state.results[state.group]);
    else stage.append(el('h2', 'Start this unit'),
      el('p', `${bank[state.group].length} new questions. Earlier mistakes follow at the end of the unit.`),
      button('Start unit', () => start(), 'primary'));
    if (focus) stage.focus({preventScroll: true});
  }

  function switchUnit(next) {
    if (next === state.group) return;
    if (state.attempt && !window.confirm('Leave this attempt? Mistakes already submitted stay in the review queue.')) {
      groupControl.value = String(state.group);
      return;
    }
    state.group = next;
    state.attempt = null;
    reviewIndex = null;
    mistakeResult = null;
    save();
    render(true);
  }
  const unitButtons = bank.map((group, index) => {
    const option = el('option', `Unit ${index + 1} · ${group.length} questions`);
    option.value = index;
    groupControl.append(option);
    const unit = button(undefined, () => switchUnit(index), 'unit');
    unit.append(el('span', String(index + 1).padStart(2, '0'), 'num'));
    const label = el('span');
    label.append(el('strong', `Unit ${index + 1}`), el('small', `${group.length} questions`));
    unit.append(label);
    $('#units').append(unit);
    return unit;
  });
  groupControl.addEventListener('change', () => switchUnit(Number(groupControl.value)));
  $('#reset').addEventListener('click', () => {
    if (!window.confirm('Reset CCNA progress and mistakes?')) return;
    state = fresh();
    reviewIndex = null;
    mistakeResult = null;
    save();
    render(true);
  });
  mistakes.addEventListener('click', () => start(true));
  render();
}
