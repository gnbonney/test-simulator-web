import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

async function api(path, options = {}) {
  const response = await fetch(`/api${path}`, {
    ...options,
    headers: options.body ? { 'Content-Type': 'application/json' } : {},
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || 'Something went wrong. Please try again.');
  }
  return response.status === 204 ? null : response.json();
}

function App() {
  const [user, setUser] = useState(null);
  const [exam, setExam] = useState(null);
  const [owned, setOwned] = useState(false);
  const [attempts, setAttempts] = useState([]);
  const [attempt, setAttempt] = useState(null);
  const [review, setReview] = useState(null);
  const [authMode, setAuthMode] = useState('login');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const loadAttempts = useCallback(async () => {
    const list = await api('/exams/ccar-f/attempts');
    setAttempts(list);
    return list;
  }, []);

  const loadAccount = useCallback(async () => {
    const access = await api('/access');
    const hasAccess = access.exams.includes('ccar-f');
    setOwned(hasAccess);
    if (hasAccess) await loadAttempts();
  }, [loadAttempts]);

  useEffect(() => {
    api('/exams').then(data => setExam(data[0])).catch(err => setError(err.message));
    api('/me').then(async data => { setUser(data); await loadAccount(); }).catch(() => {});
  }, [loadAccount]);

  async function authenticate(event) {
    event.preventDefault();
    setBusy(true); setError('');
    const form = new FormData(event.currentTarget);
    try {
      const data = await api(`/${authMode}`, { method: 'POST', body: { email: form.get('email'), password: form.get('password') } });
      setUser(data);
      await loadAccount();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function logout() {
    try {
      await api('/logout', { method: 'POST' });
      setUser(null); setOwned(false); setAttempts([]); setAttempt(null); setReview(null);
    } catch (err) { setError(err.message); }
  }

  async function checkout() {
    setBusy(true); setError('');
    try {
      const data = await api('/exams/ccar-f/checkout', { method: 'POST' });
      window.location.assign(data.url);
    } catch (err) { setError(err.message); setBusy(false); }
  }

  async function start() {
    setBusy(true); setError('');
    try {
      const data = await api('/exams/ccar-f/attempts', { method: 'POST' });
      setReview(null); setAttempt(data);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function finish(data) {
    setAttempt(null); setReview(data); setError('');
    try { await loadAttempts(); } catch (err) { setError(err.message); }
  }

  return <>
    <header className="topbar"><div className="shell nav">
      <a className="brand" href="/" aria-label="Examwise home"><span className="brand-mark">✳</span> examwise<span className="brand-dot">.</span></a>
      <span className="nav-label">YOUR CERTIFICATION PRACTICE SPACE</span>
      {user && <button className="text-button" onClick={logout}>Sign out <span>↗</span></button>}
    </div></header>
    <main className="shell">
      {error && <div className="notice error" role="alert">{error}<button onClick={() => setError('')} aria-label="Dismiss">×</button></div>}
      {attempt ? <Simulator attempt={attempt} onFinish={finish} onError={setError} /> :
       review ? <Results attempt={review} onBack={() => setReview(null)} onStart={start} /> :
       <>
        <section className="hero">
          <div className="hero-copy"><span className="eyebrow"><span className="pulse" /> PRACTICE WITH PURPOSE</span>
            <h1>Confidence comes<br />from <em>practice.</em></h1>
            <p>Prepare for certification with focused practice, a realistic timed environment, and insights that show you where to grow.</p>
            <div className="hero-stats"><div><strong>01</strong><span>EXAM AVAILABLE</span></div><div><strong>∞</strong><span>RETAKES INCLUDED</span></div><div><strong>5</strong><span>TOPIC DOMAINS</span></div></div>
          </div>
          <div className="hero-art" aria-hidden="true"><div className="art-orbit orbit-one"></div><div className="art-orbit orbit-two"></div><div className="art-card"><span>YOUR NEXT MILESTONE</span><div className="art-icon">✳</div><strong>Ready for<br />what’s next.</strong><div className="art-line"></div><small>BUILD YOUR CONFIDENCE ↗</small></div><div className="art-badge">✦</div></div>
        </section>
        <section className="content-grid">
          <div>
            <div className="section-heading"><div><span className="eyebrow dark">THE EXAM LIBRARY</span><h2>Find your focus.</h2></div><span className="section-count">01 EXAM</span></div>
            {exam && <article className="exam-card">
              <div className="exam-card-top"><div className="exam-symbol">✳</div><span className="tag">ARCHITECTURE</span><span className="card-arrow">↗</span></div>
              <div className="exam-body"><span className="exam-code">{exam.code} / FOUNDATIONS</span><h3>{exam.title}</h3><p>{exam.description}</p>
                <div className="exam-meta"><span>◷ &nbsp;{exam.durationMinutes} minutes</span><span>☷ &nbsp;{exam.questionCount} questions</span><span>↻ &nbsp;Unlimited attempts</span></div>
              </div>
              <div className="exam-footer"><div><strong>{owned ? 'Access unlocked' : 'One-time purchase'}</strong><small>{owned ? 'Practice whenever you’re ready' : 'Price shown securely at checkout'}</small></div>
                {user ? <button className="primary" disabled={busy} onClick={owned ? start : checkout}>{owned ? (attempts.some(a => !a.submittedAt) ? 'Resume practice' : 'Start practice') : 'Get access'} <span>→</span></button> : <a className="primary" href="#account">Sign in to continue <span>→</span></a>}
              </div>
            </article>}
            <p className="disclaimer">Independent practice material. Not affiliated with or endorsed by Anthropic. This shorter practice set uses percentage scores, not the official scaled score.</p>
            {owned && <History attempts={attempts} onReview={setReview} />}
          </div>
          <aside>
            {!user ? <div className="account-card" id="account">
              <span className="eyebrow dark">YOUR ACCOUNT</span><h2>{authMode === 'login' ? 'Welcome back.' : 'Let’s get started.'}</h2><p>{authMode === 'login' ? 'Sign in to pick up where you left off.' : 'Create an account to save your progress.'}</p>
              <form onSubmit={authenticate}><label>Email address<input name="email" type="email" autoComplete="email" placeholder="you@example.com" required /></label><label>Password<input name="password" type="password" autoComplete={authMode === 'login' ? 'current-password' : 'new-password'} placeholder={authMode === 'register' ? 'At least 12 characters' : 'Your password'} minLength={authMode === 'register' ? 12 : undefined} maxLength="128" required /></label>
                <button className="primary full" disabled={busy}>{authMode === 'login' ? 'Sign in' : 'Create account'} <span>→</span></button>
              </form>
              <div className="account-switch">{authMode === 'login' ? 'New around here?' : 'Already have an account?'} <button onClick={() => { setAuthMode(authMode === 'login' ? 'register' : 'login'); setError(''); }}>{authMode === 'login' ? 'Create account' : 'Sign in'}</button></div>
            </div> : <div className="account-card"><span className="eyebrow dark">YOUR WORKSPACE</span><h2>Good to see you.</h2><p>Signed in as <strong>{user.email}</strong></p><div className="workspace-line" /><p>Your practice history and purchased exams stay right here.</p>{new URLSearchParams(location.search).get('checkout') === 'success' && !owned && <div className="notice">Payment received? Access appears after Stripe confirms it. <button onClick={() => loadAccount().catch(err => setError(err.message))}>Refresh access</button></div>}</div>}
            <div className="sidebar-note"><span>✦</span><div><strong>A little progress, every day.</strong><p>Review your topic breakdown after every attempt to make your study time count.</p></div></div>
          </aside>
        </section>
       </>}
    </main>
    <footer className="shell footer"><span>✳ &nbsp; examwise.</span><span>MADE FOR THE WORK IN PROGRESS.</span><span>INDEPENDENT PRACTICE, REAL PROGRESS.</span></footer>
  </>;
}

function History({ attempts, onReview }) {
  const completed = attempts.filter(a => a.submittedAt);
  return <section className="history"><div className="section-heading"><div><span className="eyebrow dark">YOUR PROGRESS</span><h2>Every attempt counts.</h2></div><span className="section-count">{completed.length} COMPLETED</span></div>
    {completed.length ? <div className="history-list">{completed.map((a, i) => <button className="history-row" key={a.id} onClick={() => onReview(a)}><span className="history-number">{String(completed.length - i).padStart(2, '0')}</span><span><strong>Practice attempt</strong><small>{new Date(a.submittedAt).toLocaleString()}</small></span><b>{a.result.percent}%</b><span>↗</span></button>)}</div> : <div className="empty-state">Your completed attempts and topic insights will appear here.</div>}
  </section>;
}

function Simulator({ attempt, onFinish, onError }) {
  const [answers, setAnswers] = useState(attempt.answers);
  const [index, setIndex] = useState(0);
  const [remaining, setRemaining] = useState(() => Math.max(0, Math.ceil((new Date(attempt.deadline) - Date.now()) / 1000)));
  const [away, setAway] = useState(false);
  const [saving, setSaving] = useState(false);
  const answersRef = useRef(answers);
  const queue = useRef(Promise.resolve());
  const finished = useRef(false);
  const expiredRequested = useRef(false);

  function save(nextAnswers, submit = false) {
    setSaving(true);
    const work = queue.current.catch(() => {}).then(async () => {
      const data = await api(`/exams/ccar-f/attempts/${attempt.id}`, { method: 'POST', body: { answers: nextAnswers, submit } });
      if (data.submittedAt && !finished.current) { finished.current = true; onFinish(data); }
    });
    queue.current = work;
    work.catch(err => onError(`Could not save your answers: ${err.message}`)).finally(() => setSaving(false));
    return work;
  }
  const saveRef = useRef(save);
  saveRef.current = save;

  useEffect(() => {
    const tick = () => {
      const seconds = Math.max(0, Math.ceil((new Date(attempt.deadline) - Date.now()) / 1000));
      setRemaining(seconds);
      if (!seconds && !expiredRequested.current) {
        expiredRequested.current = true;
        saveRef.current(answersRef.current, true).catch(() => { expiredRequested.current = false; });
      }
    };
    const timer = setInterval(tick, 1000);
    tick();
    const visibility = () => { if (document.hidden) setAway(true); };
    document.addEventListener('visibilitychange', visibility);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', visibility); };
  }, [attempt.deadline]);

  function select(value) {
    const next = { ...answersRef.current, [attempt.questions[index].id]: value };
    answersRef.current = next;
    setAnswers(next);
    save(next);
  }

  const question = attempt.questions[index];
  const count = Object.keys(answers).length;
  const clock = `${String(Math.floor(remaining / 3600)).padStart(2, '0')}:${String(Math.floor(remaining % 3600 / 60)).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`;
  return <section className="simulator">
    <div className="sim-top"><div><span className="eyebrow dark">PRACTICE SESSION / CCAR-F</span><h2>Stay focused. You’ve got this.</h2><p>Simulated proctoring only: no live proctor, monitoring, or official exam rules are enforced.</p></div><div className="timer"><span>TIME REMAINING</span><strong>{clock}</strong></div></div>
    {away && <div className="notice">You left the practice window. For a realistic experience, minimize distractions. This is not recorded or enforced.<button onClick={() => setAway(false)}>Dismiss</button></div>}
    <div className="sim-layout"><div className="question-card"><div className="question-head"><span>QUESTION {String(index + 1).padStart(2, '0')} / {String(attempt.questions.length).padStart(2, '0')}</span><span>{question.topic}</span></div><h3>{question.prompt}</h3><p className="select-hint">SELECT ONE ANSWER</p>
      <div className="options">{question.options.map((option, i) => <label className={`option ${answers[question.id] === i ? 'selected' : ''}`} key={i}><input type="radio" name={question.id} checked={answers[question.id] === i} onChange={() => select(i)} /><span className="option-letter">{String.fromCharCode(65 + i)}</span><span>{option}</span></label>)}</div>
      <div className="question-actions"><button className="secondary" disabled={index === 0} onClick={() => setIndex(index - 1)}>← Previous</button><button className="primary" disabled={index === attempt.questions.length - 1} onClick={() => setIndex(index + 1)}>Next question →</button></div>
    </div><aside className="navigator"><span className="eyebrow dark">YOUR PROGRESS</span><h3>{count} <small>/ {attempt.questions.length} answered</small></h3><div className="progress-track"><div style={{ width: `${count / attempt.questions.length * 100}%` }} /></div><div className="question-grid">{attempt.questions.map((q, i) => <button key={q.id} className={`${i === index ? 'current' : ''} ${Object.hasOwn(answers, q.id) ? 'answered' : ''}`} onClick={() => setIndex(i)} aria-label={`Question ${i + 1}${Object.hasOwn(answers, q.id) ? ', answered' : ''}`}>{i + 1}</button>)}</div><p>{saving ? 'Saving answers…' : 'Answers save as you go.'}</p><button className="primary full" onClick={() => { if (window.confirm(`Submit your attempt? ${attempt.questions.length - count} question(s) unanswered.`)) save(answersRef.current, true); }}>Submit attempt →</button></aside></div>
  </section>;
}

function Results({ attempt, onBack, onStart }) {
  const result = attempt.result;
  const topics = Object.entries(result.topics).sort((a, b) => a[1].correct / a[1].total - b[1].correct / b[1].total);
  return <section className="results"><button className="back-button" onClick={onBack}>← Back to dashboard</button><div className="results-header"><div><span className="eyebrow dark">PRACTICE COMPLETE</span><h2>Progress, not perfection.</h2><p>Every attempt is a step forward. Here’s where to focus next.</p></div><div className="score-circle"><strong>{result.percent}%</strong><span>{result.correct} / {result.total} CORRECT</span></div></div>
    <div className="results-grid"><div className="result-panel"><span className="eyebrow dark">STUDY INSIGHTS</span><h3>Your topic breakdown</h3><p>Start with your lowest-scoring topics. Scores are based on this practice set, not the official exam.</p>{topics.map(([topic, score]) => <div className="topic" key={topic}><div><strong>{topic}</strong><span>{score.correct}/{score.total} correct</span></div><div className="progress-track"><div style={{ width: `${score.correct / score.total * 100}%` }} /></div></div>)}<button className="primary" onClick={onStart}>Practice again →</button></div>
      <div className="result-panel"><span className="eyebrow dark">ANSWER REVIEW</span><h3>Learn from every question.</h3>{result.review.map((q, i) => <details className="review-item" key={q.id}><summary><span className={q.correct ? 'correct' : 'incorrect'}>{q.correct ? '✓' : '×'}</span><strong>{i + 1}. {q.prompt}</strong></summary><div><p>Your answer: {q.selected === null ? 'Not answered' : q.options[q.selected]}</p><p>Correct answer: {q.options[q.answer]}</p><p>{q.explanation}</p></div></details>)}</div></div>
  </section>;
}

createRoot(document.getElementById('root')).render(<App />);
