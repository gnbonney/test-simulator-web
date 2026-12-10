import test from 'node:test';
import assert from 'node:assert/strict';
import { exam, publicExam, publicQuestions, scoreAttempt, validAnswers } from '../server/exam.js';

test('question bank has unique, valid questions across the five domains', () => {
  assert.equal(new Set(exam.questions.map(q => q.id)).size, exam.questions.length);
  assert.equal(new Set(exam.questions.map(q => q.topic)).size, 5);
  for (const q of exam.questions) {
    assert.ok(q.prompt && q.explanation && q.options.length >= 2);
    assert.ok(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length);
  }
});

test('public exam and questions do not disclose answers', () => {
  assert.equal(publicExam(exam).questions, undefined);
  for (const q of publicQuestions(exam.questions)) {
    assert.equal(q.answer, undefined);
    assert.equal(q.explanation, undefined);
  }
});

test('answers are constrained to known questions and option indices', () => {
  const [q] = exam.questions;
  assert.equal(validAnswers(exam.questions, { [q.id]: 0 }), true);
  assert.equal(validAnswers(exam.questions, {}), true);
  assert.equal(validAnswers(exam.questions, { unknown: 0 }), false);
  assert.equal(validAnswers(exam.questions, { [q.id]: -1 }), false);
  assert.equal(validAnswers(exam.questions, { [q.id]: q.options.length }), false);
  assert.equal(validAnswers(exam.questions, { [q.id]: '0' }), false);
  assert.equal(validAnswers(exam.questions, []), false);
});

test('scoring counts unanswered questions and produces topic insights', () => {
  const [first, second] = exam.questions;
  const score = scoreAttempt(exam.questions, { [first.id]: first.answer, [second.id]: (second.answer + 1) % second.options.length });
  assert.equal(score.correct, 1);
  assert.equal(score.total, exam.questions.length);
  assert.equal(score.percent, Math.round(100 / exam.questions.length));
  assert.deepEqual(score.topics[first.topic], { correct: 1, total: 3 });
  assert.equal(score.review[2].selected, null);
  assert.equal(score.review[2].correct, false);
  assert.equal(score.review[0].explanation, first.explanation);
});
