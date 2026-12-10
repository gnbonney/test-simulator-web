import { readFileSync } from 'node:fs';

export const exam = JSON.parse(readFileSync(new URL('../exams/ccar-f.json', import.meta.url), 'utf8'));

export function publicExam(exam) {
  const { questions, ...details } = exam;
  return { ...details, questionCount: questions.length };
}

export function publicQuestions(questions) {
  return questions.map(({ id, topic, prompt, options }) => ({ id, topic, prompt, options }));
}

export function validAnswers(questions, answers) {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return false;
  return Object.entries(answers).every(([id, answer]) => {
    const question = questions.find(q => q.id === id);
    return question && Number.isInteger(answer) && answer >= 0 && answer < question.options.length;
  });
}

export function scoreAttempt(questions, answers) {
  const topics = {};
  const review = questions.map(q => {
    const selected = Object.hasOwn(answers, q.id) ? answers[q.id] : null;
    const correct = selected === q.answer;
    topics[q.topic] ??= { correct: 0, total: 0 };
    topics[q.topic].total++;
    if (correct) topics[q.topic].correct++;
    return { ...q, selected, correct };
  });
  const correct = review.filter(q => q.correct).length;
  return { correct, total: questions.length, percent: Math.round(correct * 100 / questions.length), topics, review };
}
